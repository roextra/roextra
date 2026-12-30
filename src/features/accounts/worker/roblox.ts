// The only requests of this area: who is signed in, also when that account is banned, and a picture.
import { AcctError, cleanAvatar, type Who } from "../vault/format";

const WHO = "https://users.roblox.com/v1/users/authenticated";
const NOTICE = "https://usermoderation.roblox.com/v1/not-approved";
const heads = (ids: readonly number[]) => `https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${ids.join(",")}&size=150x150&format=Png&isCircular=false`;

/** No answer is worth another try, so it never counts as an answer that names nobody. */
const noAnswer = (status: number): AcctError => status === 429 ? new AcctError("rate", "Roblox is limiting requests. Try again in a minute.") : new AcctError("net", `Roblox answered ${status}. Try again in a moment.`);
/** Whose login a banned account's is. Roblox refuses to say so where it does for everybody else, but the notice has the user id.
 *  null: it does not say. An account that is only locked until a human check has no such id. */
async function punished(): Promise<Who | null> {
  const get = async (url: string, credentials: RequestCredentials) => {
    const res = await fetch(url, { credentials, cache: "no-store", headers: { accept: "application/json" }, signal: AbortSignal.timeout(15_000) });
    if (res.status === 429 || res.status >= 500) throw noAnswer(res.status);
    return res.ok ? await res.json().catch(() => null) as Record<string, unknown> | null : null;
  };
  const id = (await get(NOTICE, "include"))?.punishedUserId;
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0) return null;
  const p = await get(`https://users.roblox.com/v1/users/${id}`, "omit"); // public, and refused with a banned login
  return p?.id === id && typeof p.name === "string" ? { userId: id, name: p.name, displayName: typeof p.displayName === "string" ? p.displayName : p.name, byNotice: true } : null;
}
export const unsure = (): AcctError => new AcctError("unsaved", "RoExtra couldn't tell which account is logged in, so nothing was changed.");
/** null: signed out, or (with "current") unknown. "protect" and "switch" throw when Roblox does not say for sure: an uncertain answer
 *  must stop us from replacing a login, never count as signed out. "moderated" is thrown when the login works but Roblox names nobody.
 *  `known`: the account whose saved and once checked login this is, if any. A login never changes its owner, so a banned one's notice is not asked then. */
export async function whoAmI(mode: "current" | "protect" | "switch" = "current", known?: () => Promise<Who | undefined>): Promise<Who | null> {
  const unknown = () => {
    if (mode === "protect") throw unsure();
    if (mode === "switch") throw new AcctError("unverified", "Roblox couldn't verify this account. Try again later.");
    return null;
  };
  const res = await fetch(WHO, { credentials: "include", cache: "no-store", headers: { accept: "application/json" }, signal: AbortSignal.timeout(15_000) });
  if (res.status === 401) return null;
  if (res.status === 403) {
    const body = await res.json().catch(() => null) as { errors?: unknown } | null;
    if (!Array.isArray(body?.errors) || !body.errors.some((e: { message?: unknown } | null) => e?.message === "User is moderated")) return unknown();
    const who = await known?.() ?? await punished();
    if (!who) throw new AcctError("moderated", "Roblox restricted this account and doesn't say whose login it is. Log in on Roblox to see its notice.");
    return { userId: who.userId, name: who.name, displayName: who.displayName, moderated: true, ...(who.byNotice ? { byNotice: true } : {}) };
  }
  if (!res.ok) throw noAnswer(res.status);
  const j = await res.json() as { id?: unknown; name?: unknown; displayName?: unknown } | null;
  if (typeof j?.id !== "number" || !Number.isSafeInteger(j.id) || j.id <= 0 || typeof j.name !== "string") return unknown();
  return { userId: j.id, name: j.name, displayName: typeof j.displayName === "string" ? j.displayName : j.name };
}
/** The browser itself gets answers from Roblox, whatever they say. Right after the connection changed its requests fail for up to 4 seconds
 *  (measured 2026-12-29), and one it had open before may still answer once: so two good ones in a row, a second apart. */
export async function steady(): Promise<void> {
  const end = Date.now() + 15_000;
  for (let good = 0; ;) {
    good = await fetch(WHO, { credentials: "include", cache: "no-store", signal: AbortSignal.timeout(3000) }).then(() => good + 1, () => 0);
    if (good === 2) return;
    if (Date.now() > end) throw new Error("no connection");
    await new Promise((r) => setTimeout(r, 1000));
  }
}
/** By user id. Without those that have none in time: a picture never holds anything up for long. */
export async function headshots(ids: readonly number[], ms: number): Promise<Map<number, string>> {
  try {
    const res = await fetch(heads(ids), { credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(ms) });
    const rows = res.ok ? (await res.json() as { data?: { targetId?: unknown; imageUrl?: unknown }[] }).data ?? [] : [];
    return new Map(rows.map((r) => [Number(r.targetId), cleanAvatar(r.imageUrl)] as const).filter(([, src]) => src));
  } catch { return new Map(); }
}
export const headshot = async (id: number): Promise<string> => (await headshots([id], 1000)).get(id) ?? "";
