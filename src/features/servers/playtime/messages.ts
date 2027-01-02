import { type From, mayAsk, message, nothing } from "../../../core/messages";
import { userId } from "../../../core/store";

export type Name = { n: string; rp: number };
export type Erase = { uid: number; login?: number | null };
export type Erased = "deleted" | "changed" | "unchecked";
const ownViews: From = (s) => mayAsk("extension", s) || mayAsk("frame", s);

export const windowKey = (token: string): string => `rx.playtime.window.${token}`;
export const allowWindow = /* @__PURE__ */ message<{ token: string }, boolean>("rx-playtime-window", { from: "roblox", limit: [5, 1_000], input: (v) => {
  const token = (v as { token?: unknown } | null)?.token;
  return typeof token === "string" && /^[0-9a-f]{32}$/.test(token) ? { token } : null;
} });
export const record = /* @__PURE__ */ message<{ on: boolean }, void>("rx-playtime-record", { from: ownViews, limit: [5, 1_000], input: (v) => {
  const on = (v as { on?: unknown } | null)?.on;
  return typeof on === "boolean" ? { on } : null;
} });
export const whoIsSignedIn = /* @__PURE__ */ message<void, number | null>("rx-playtime-who", { from: ownViews, limit: [5, 1_000], input: nothing });
export const erase = /* @__PURE__ */ message<Erase, Erased>("rx-playtime-delete", { from: ownViews, limit: [5, 1_000], input: (v) => {
  const { uid, login } = (v ?? {}) as Partial<Erase>, isId = (id: unknown) => typeof id === "number" && userId(id) !== null;
  return !isId(uid) || !(login === undefined || login === null || isId(login)) ? null : { uid: uid!, ...(login === undefined ? {} : { login }) };
} });
const isName = (v: unknown): v is Name => {
  const { n, rp } = (v ?? {}) as Partial<Name>;
  return typeof n === "string" && n.length > 0 && n.length <= 100 && typeof rp === "number" && Number.isSafeInteger(rp) && rp >= 0;
};
export const keepNames = /* @__PURE__ */ message<Record<string, Name>, void>("rx-playtime-names", { from: ownViews, limit: [5, 1_000], input: (v) => {
  const all = v && typeof v === "object" ? Object.entries(v) : [];
  return all.length > 0 && all.length <= 50 && all.every(([id, name]) => /^\d{1,15}$/.test(id) && isName(name)) ? Object.fromEntries(all.map(([id, { n, rp }]) => [id, { n, rp }])) : null;
} });
