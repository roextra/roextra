// roxtra_group_create_role. It costs Robux, so it goes through the payment record: a try without an answer is settled by reading the roles.
import type { Job } from "../../areas";
import { type Fetch, request } from "../../worker/roblox";
import { priceGuard, priorSpend, type Spend, spend } from "../../worker/spend";
import { bad, fail, isObj, type Obj, ok, posInt, type Result, robux } from "../../worker/value";
import { visibility } from "./community";

/** How long the role list can lag. Allow a retry after a lost answer, never while Roblox says the payment is pending. */
const SETTLED_MS = 30_000;
const G = "https://groups.roblox.com/v1/groups";

/** What a new role costs right now, or null when Roblox does not say. */
export async function roleCost(f: Fetch): Promise<number | null> {
  const r = await request(`${G}/configuration/metadata`, {}, f), c = r.ok && isObj(r.data) ? r.data.roleConfiguration : null;
  return isObj(c) ? robux(c.cost) : null;
}
export function roleSpend(groupId: number, name: string, rank: number): Spend {
  // reaches back: a role paid for just now may not be in the list yet, and the same one twice is never wanted
  return { uid: 0, since: Date.now() - SETTLED_MS, kind: "role_create", target: `${groupId} ${name.trim()} rank ${rank}`, noForce: true,
    check: "Wait half a minute, then call again without expectedPrice to check the role list without spending. If Roblox called it pending, this name and rank stay blocked until the role is in that list: look at the community's roles on Roblox. Another name or rank is a new payment.", ids: { groupId, name: name.trim(), rank } };
}
/** The role with this name and rank. false: the list shows that there is none. null: the list can't tell. */
async function findRole(groupId: number, name: string, rank: number, f: Fetch): Promise<Obj | false | null> {
  const r = await request(`${G}/${groupId}/roles`, {}, f), roles: unknown[] = r.ok && isObj(r.data) && Array.isArray(r.data.roles) ? r.data.roles : [];
  const known = roles.filter((x): x is Obj & { name: string } => isObj(x) && posInt(x.id) !== null && typeof x.name === "string" && !!x.name.trim()
    && typeof x.rank === "number" && Number.isInteger(x.rank) && x.rank >= 0 && x.rank <= 255);
  return known.find((x) => x.rank === rank && x.name.trim() === name.trim()) ?? (roles.length && known.length === roles.length ? false : null);
}
export const settleRole = (groupId: number, name: string, rank: number, f: Fetch) => async (job: Job): Promise<Obj | null | false> => {
  const role = await findRole(groupId, name, rank, f);
  return role ? { role } : role === false && !job.ids?.pending && Date.now() - job.at > SETTLED_MS ? false : null;
};

export async function createRole(groupId: number, p: Obj, f: Fetch): Promise<Result> {
  const name = typeof p.name === "string" ? p.name : "", rank = typeof p.rank === "string" && p.rank.trim() ? Number(p.rank) : p.rank;
  if (!name.trim()) return bad("name is required.");
  if (typeof rank !== "number" || !Number.isInteger(rank) || rank < 1 || rank > 254) return bad("rank must be an integer between 1 and 254.");
  const s = roleSpend(groupId, name, rank), prior = await priorSpend(s, {}, settleRole(groupId, name, rank, f));
  if (prior) return prior;
  const there = await findRole(groupId, name, rank, f); // an earlier answer can get lost after the payment was closed
  if (there) return fail("role_exists", "This community already has a role with this name and rank. Nothing was spent. Use another name or rank for a new one.", { role: there });
  if (there === null) return fail("roles_unknown", "Could not read the community's roles, so this role may already exist. Nothing was spent.");
  if (p.expectedPrice === undefined) return fail("price_unknown", "Use dryRun:true to read the role price, then pass it as expectedPrice.");
  const guard = priceGuard(await roleCost(f), p.expectedPrice, "role price");
  if (guard) return guard;
  const body = { name, description: typeof p.description === "string" ? p.description : "", rank, usingGroupFunds: p.usingGroupFunds === true, isPrivate: p.hidden };
  const x = await spend({ ...s, quote: p.expectedPrice }, {}, () => request(`${G}/${groupId}/rolesets/create`, { method: "POST", body }, f));
  if (!x.ok) return x;
  return visibility(x.r.data, p.hidden) ?? ok({ role: x.r.data, ...(p.hidden === true ? { hiddenApplied: true, hiddenStatus: x.r.status } : {}) });
}
