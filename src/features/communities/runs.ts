// The two runs that change the account, without any page: leaving communities, and changing or removing members. Core's write() checks before every
// request that Roblox still says the same account is signed in, and core's bulk() never repeats one that may have worked.
import { bulk, type BulkResult } from "../../core/bulk";
import { ApiError, write, type Life } from "../../core/net";
import { memberRole, membership, memberUrl, roles } from "./api";
import type { Leaving } from "./leaving";
import { planBulk, type Action, type Member } from "./members";

export type RunOptions<T> = { readonly gap: number; onResult?(r: BulkResult<T>, done: number, total: number): void; onWait?(seconds: number): void };
/** What came back for each one that was sent, also when the run broke off. null: another run is going, nothing was sent. */
async function all<T>(life: Life, as: number, list: readonly T[], step: Parameters<typeof bulk<T>>[2], o: RunOptions<T>): Promise<BulkResult<T>[] | null> {
  const got: BulkResult<T>[] = [];
  return bulk(life, list, step, { ...o, as, onResult: (r, n, total) => { got.push(r); o.onResult?.(r, n, total); } }).catch(() => got);
}
export const leaveAll = (life: Life, me: number, who: readonly Leaving[], o: RunOptions<Leaving>): Promise<BulkResult<Leaving>[] | null> =>
  all(life, me, who, (c) => write(life, memberUrl(c.id, me), { as: me, method: "DELETE" }), o);
/** `here`: is that community still the one on screen, with a Stop button the user can see? Asked before each request; no ends the run. */
export const changeMembers = (life: Life, at: { readonly gid: number; readonly me: number; here(): boolean; stale(): void }, action: Action, list: readonly Member[], o: RunOptions<Member>): Promise<BulkResult<Member>[] | null> =>
  all(life, at.me, list, async (m) => {
    const stop = { state: "refused", why: "cancelled", status: 0, retryAfter: null } as const;
    if (!at.here()) return stop;
    const target = action.kind === "role" && action.role;
    const checks = await Promise.all([
      membership(life, at.gid, at.me, true),
      memberRole(life, at.gid, m.userId).catch((e: unknown) => { if (e instanceof ApiError && e.status === 429) throw e; return null; }), target ? roles(life, at.gid, 0) : [],
    ]).catch((e: unknown) => e instanceof ApiError && e.status === 429 ? e : [null, null, []] as const);
    if (life.signal.aborted || !at.here()) return stop;
    if (checks instanceof ApiError) return { state: "refused", why: "rate", status: 429, retryAfter: checks.retryAfter };
    const [me, current, choices] = checks;
    if (!me || !planBulk([m], me, action).ok.length ||
      (target && !choices.some((r) => r.id === target.id && r.name === target.name && r.rank === target.rank))) {
      at.stale(); return stop;
    }
    // left, has another role, or the lookup failed: only this one is skipped
    if (current?.["id"] !== m.roleId || current["rank"] !== m.rank || current["name"] !== m.role) return { state: "refused", why: "answer", status: 0, retryAfter: null };
    return write(life, memberUrl(at.gid, m.userId), target ? { as: at.me, method: "PATCH", body: { roleId: target.id } } : { as: at.me, method: "DELETE" });
  }, o);
