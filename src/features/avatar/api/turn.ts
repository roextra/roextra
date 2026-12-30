// One change to an avatar at a time, over every Roblox tab and the full editor's frame. The line is in the worker (turns.ts): roblox.com and our own
// pages don't share locks, and Roblox's scripts could sit on one of theirs. Everything a change is based on must be read inside `run`.
import { send } from "../../../core/messages";
import { holdTurn, takeTurn, TURN_PORT } from "../messages";

const BUSY = "Another change to your avatar is still running. Try again in a moment.";
const active = new Map<number, string>();
/** The turn ID currently held by this page for `uid`, if any. */
export const currentTurn = (uid: number): string | undefined => active.get(uid);

/** Rejects, and runs nothing, when somebody else is not done after ten seconds or the worker can't be asked. Passes `check()` so callers verify ownership before each write. */
export async function turn<T>(uid: number, run: (check: () => Promise<boolean>) => Promise<T>): Promise<T> {
  const id = crypto.randomUUID(), gone = () => { void send(holdTurn, { id, on: false }).catch(() => {}); };
  globalThis.addEventListener?.("pagehide", gone);
  let beat: ReturnType<typeof setInterval> | undefined, port: chrome.runtime.Port | null = null, lost = false;
  const check = async (): Promise<boolean> => {
    if (lost) return false;
    const ok = await send(holdTurn, { id, on: true }).catch(() => false);
    if (!ok) lost = true;
    return ok;
  };
  try {
    if (!await send(takeTurn, { uid, id })) throw new Error(BUSY);
    active.set(uid, id);
    try { if (typeof globalThis.chrome?.runtime?.connect === "function") port = chrome.runtime.connect({ name: TURN_PORT }); } catch { /* keepalive port optional */ }
    beat = setInterval(() => { void check(); }, 20_000); // extend lease and detect loss early
    return await run(check);
  } finally {
    clearInterval(beat);
    if (active.get(uid) === id) active.delete(uid);
    try { port?.disconnect(); } catch { /* already closed */ }
    globalThis.removeEventListener?.("pagehide", gone);
    gone();
  }
}
