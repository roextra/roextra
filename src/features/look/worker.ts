// The background part, loaded when settings were saved or the browser started: the rule for plain avatar pictures, and the masks for the next page.
import { answer, update, type WorkerModule } from "../../core/worker";
import { normalizeLayout, type LayoutCfg } from "./layout/model";
import { LAYOUT, ORDER, PLUS, replaceLayout, SETTINGS, withoutPlus } from "./layout/plus";

export const worker: WorkerModule = {
  // Older versions could hide this row twice. Move only the old hide, leaving order, links and duplicate rows intact.
  started: () => update([LAYOUT, SETTINGS], (have) => {
    const old = have[LAYOUT] as LayoutCfg | undefined;
    if (old?.v !== 1 || !Array.isArray(old.sidebar?.hidden)) return null;
    const sidebar = withoutPlus(old.sidebar);
    if (sidebar.hidden.length === old.sidebar.hidden.length) return null;
    return { [LAYOUT]: { ...old, sidebar }, [SETTINGS]: { ...have[SETTINGS] as object, [PLUS]: true } };
  }),
  on: [answer(replaceLayout, async ({ before, next, plus, order }) => !!await update([LAYOUT, SETTINGS], (have) => {
    const saved = { ...have[SETTINGS] as Record<string, unknown> };
    if (JSON.stringify(normalizeLayout(have[LAYOUT])) !== JSON.stringify(before)) return null;
    if (plus && (saved[PLUS] === true) !== plus.was) return null;
    if (order && (saved[ORDER] !== false) !== order.was) return null;
    if (plus) { saved[PLUS] = plus.to; next.sidebar = withoutPlus(next.sidebar); }
    if (order) saved[ORDER] = order.to;
    return { [LAYOUT]: next, [SETTINGS]: saved };
  }))],
  settings: (s) => Promise.all([import("./pictures").then((m) => m.follow(s)), import("./streamer/keep").then((m) => m.keepMasks(s))]),
};
