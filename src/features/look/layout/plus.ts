import { message } from "../../../core/messages";
import { normalizeLayout, plusKey, type LayoutCfg } from "./model";

export const PLUS = "bar.hidePlus", ORDER = "home.order", SETTINGS = "roxtra.settings", LAYOUT = "roxtra.layout";
type Change = { was: boolean; to: boolean };
export type Replace = { before: LayoutCfg; next: LayoutCfg; plus?: Change; order?: Change };

/** A reset, import or undo can change both keys. Only the worker can write settings. */
export const replaceLayout = message<Replace, boolean>("rx-replace-layout", {
  from: "roblox",
  input: (v) => {
    const p = v as Partial<Replace> | null;
    if (p?.before?.v !== 1 || p.next?.v !== 1 || (!p.plus && !p.order)) return null;
    for (const c of [p.plus, p.order]) if (c !== undefined && (typeof c?.was !== "boolean" || typeof c.to !== "boolean")) return null;
    return { plus: p.plus, order: p.order, before: normalizeLayout(p.before), next: normalizeLayout(p.next) };
  },
});

export function withoutPlus(list: LayoutCfg["sidebar"]): LayoutCfg["sidebar"] {
  return { ...list, hidden: list.hidden.filter((k) => typeof k !== "string" || plusKey(k.trim()) !== "/plus") };
}
