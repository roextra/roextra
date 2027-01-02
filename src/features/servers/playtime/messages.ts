import { mayAsk, message } from "../../../core/messages";

export const windowKey = (token: string): string => `rx.playtime.window.${token}`;
export const allowWindow = /* @__PURE__ */ message<{ token: string }, boolean>("rx-playtime-window", { from: "roblox", limit: [5, 1_000], input: (v) => {
  const token = (v as { token?: unknown } | null)?.token;
  return typeof token === "string" && /^[0-9a-f]{32}$/.test(token) ? { token } : null;
} });
export const record = /* @__PURE__ */ message<{ on: boolean }, void>("rx-playtime-record", { from: (s) => mayAsk("extension", s) || mayAsk("frame", s), limit: [5, 1_000], input: (v) => {
  const on = (v as { on?: unknown } | null)?.on;
  return typeof on === "boolean" ? { on } : null;
} });
