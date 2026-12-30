// The worker's side of api/turn.ts: whose turn it is to change an avatar.
import { answer, type WorkerModule } from "../../core/worker";
import { idle } from "./editor/worker";
import { editors, holdTurn, isTurnId, takeTurn, TURN_PORT } from "./messages";
import { isObj } from "./editor/open";

type Sender = chrome.runtime.MessageSender;
type Lease = { id: string; owner: string; expiresAt: number };

const WAIT = 10_000, LEASE = 90_000, MAX = 20, KEY = "rx.avatar.turns";
const turns = new Map<string, { uid: number; mine: boolean; end(): void; stay(): void }>();
const fallback = new Map<number, Lease>();
const waiters = new Map<number, Set<() => void>>();
const ownerOf = (s: Sender) => `${s.tab?.id} ${s.frameId}`;
const sessionArea = () => globalThis.chrome?.storage?.session ?? null;
let storeQ: Promise<unknown> = Promise.resolve();

function trim(map: Map<number, Lease>, now: number): void {
  for (const [k, l] of map) if (l.expiresAt <= now) map.delete(k);
  while (map.size > MAX) {
    let old = 0, at = Infinity;
    for (const [k, l] of map) if (l.expiresAt < at) { old = k; at = l.expiresAt; }
    if (!old) break;
    map.delete(old);
  }
}
function withStore<T>(run: (map: Map<number, Lease>, now: number, touch: () => void) => T): Promise<T> {
  const task = storeQ.then(async () => {
    const now = Date.now(), area = sessionArea(), map = new Map<number, Lease>();
    let pruned = false, dirty = false;
    if (area) {
      const got = (await area.get(KEY))[KEY];
      if (isObj(got)) {
        for (const [k, v] of Object.entries(got)) {
          const u = +k;
          if (Number.isSafeInteger(u) && u > 0 && isObj(v) && isTurnId(v.id) && typeof v.owner === "string" && typeof v.expiresAt === "number" && v.expiresAt > now) map.set(u, v as Lease);
          else pruned = true;
        }
      }
    } else {
      for (const [k, l] of fallback) map.set(k, l);
      trim(map, now);
    }
    const out = run(map, now, () => { dirty = true; });
    if (dirty || pruned) {
      trim(map, now);
      if (area) await (map.size ? area.set({ [KEY]: Object.fromEntries(map) }) : area.remove(KEY));
      else { fallback.clear(); for (const [k, l] of map) fallback.set(k, l); }
    }
    return out;
  });
  storeQ = task.catch(() => {});
  return task;
}

const wake = (uid: number): void => {
  const set = waiters.get(uid);
  waiters.delete(uid);
  set?.forEach((f) => f());
};
const pause = (uid: number, ms: number, sig: AbortSignal) => new Promise<void>((done) => {
  if (sig.aborted) return done();
  let set = waiters.get(uid);
  if (!set) waiters.set(uid, set = new Set());
  const f = () => { clearTimeout(t); set!.delete(f); if (!set!.size) waiters.delete(uid); sig.removeEventListener("abort", f); done(); };
  const t = setTimeout(f, ms);
  set.add(f);
  sig.addEventListener("abort", f, { once: true });
});
const dropLease = (uid: number, owner: string, id: string) => withStore((map, _n, touch) => {
  const c = map.get(uid);
  if (c && c.owner === owner && c.id === id) { map.delete(uid); touch(); }
});

/** Checks whether `from` currently holds the active turn lease for `uid`. Fails closed on storage error. */
export const ownsTurn = (from: Sender, uid: number, turnId?: string): Promise<boolean> =>
  withStore((map) => { const c = map.get(uid); return turnId !== undefined ? !!c && c.id === turnId && c.owner === ownerOf(from) : !c; }).catch(() => false);

export const turnWorker: WorkerModule = {
  busy: async () => turns.size > 0 || await withStore((map) => map.size > 0).catch(() => true),
  ports: { [TURN_PORT]: { from: editors, open() {} } },
  on: [
    answer(takeTurn, ({ uid, id }, from) => new Promise<boolean>((tell) => {
      const owner = ownerOf(from), key = `${owner} ${id}`, wait = new AbortController();
      if (turns.has(key)) return tell(false);
      let over = () => {};
      const ended = new Promise<void>((ok) => { over = ok; });
      const end = () => { clearTimeout(timer); turns.delete(key); wait.abort(); over(); tell(false); };
      let timer = setTimeout(end, WAIT);
      const rec = { uid, mine: false, end, stay: () => { if (rec.mine) { clearTimeout(timer); timer = setTimeout(end, LEASE); } } };
      turns.set(key, rec);
      navigator.locks.request(`roxtra-avatar@${uid}`, { signal: wait.signal }, async () => {
        let held = false;
        while (!wait.signal.aborted) {
          const got = await withStore((map, now, touch) => {
            const c = map.get(uid);
            if (c && (c.owner !== owner || c.id !== id)) return c.expiresAt;
            map.set(uid, { id, owner, expiresAt: now + LEASE });
            touch();
            return 0;
          });
          if (!got) { held = true; break; }
          await pause(uid, Math.min(Math.max(1, got - Date.now()), 250), wait.signal);
        }
        if (!held) return;
        if (wait.signal.aborted) { await dropLease(uid, owner, id).catch(() => {}); wake(uid); return; }
        rec.mine = true; rec.stay(); tell(true);
        try { await ended; await idle(); } finally { await dropLease(uid, owner, id).catch(() => {}); wake(uid); }
      }).catch(() => end());
    })),
    answer(holdTurn, async ({ id, on }, from) => {
      const owner = ownerOf(from), t = turns.get(`${owner} ${id}`);
      if (on) {
        if (t && !t.mine) return false;
        const ok = await withStore((map, now, touch) => {
          for (const [u, l] of map) if ((!t || u === t.uid) && l.owner === owner && l.id === id) { l.expiresAt = now + LEASE; touch(); return true; }
          return false;
        }).catch(() => false);
        if (t) { if (ok) t.stay(); else t.end(); }
        return ok;
      }
      if (t) { t.end(); return true; }
      await idle();
      const uid = await withStore((map, _n, touch) => {
        for (const [u, l] of map) if (l.owner === owner && l.id === id) { map.delete(u); touch(); return u; }
        return 0;
      }).catch(() => 0);
      if (uid) wake(uid);
      return !!uid;
    }),
  ],
};
