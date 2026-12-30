// Before anything is drawn. One small file for both, because every page loads it.
// 1. The streamer masks of the last page, from localStorage. Then one look at what is stored: streamer mode may be off by now, and it may have been
//    switched on or changed with no page open (streamer/keep.ts). Can't read it? The masks stay.
// 2. The theme pack. The page file comes later, after the settings; page.feature.ts takes the element over from here.
import type { Early } from "../../core";

export const early: Early = { pages: "*" };

const MASKS = "rx.streamer.css", SETTINGS = "roxtra.settings", PACK = "roxtra.themeCss";
const put = (id: string, css: string | null | undefined): Element | undefined => {
  if (!css || document.getElementById(id)) return;
  const el = document.createElement("style");
  document.documentElement.append(el);
  el.id = id; el.textContent = css;
  return el;
};
export function run(): void {
  // Even a warm cache can predate the trade headings. Cover both until the current sheet takes over.
  const guard = put("rx-trade-guard", ".trades-react .paired-name,.trades-react .trades-header-nowrap + .text-label{visibility:hidden!important}");
  let el: Element | undefined;
  try { el = put("roxtra-streamer", localStorage.getItem(MASKS)); } catch { /* storage is blocked */ }
  chrome.storage.local.get([SETTINGS, PACK, MASKS]).then((got) => {
    const s = got[SETTINGS] as Record<string, unknown> | undefined, masks = got[MASKS] as string | undefined;
    put("roxtra-pack", (got[PACK] as { css?: string } | undefined)?.css);
    if (!guard?.isConnected) return; // the live feature already owns the sheet
    const preset = s?.["streamer.preset"] ?? "off";
    if (preset === "off" || preset === "recording" || (preset === "custom" && s?.["streamer.p.trades"] === false) || masks?.includes(".paired-name")) guard.remove();
    if (preset === "off") { if (el) { el.remove(); localStorage.removeItem(MASKS); } }
    else if (el) el.textContent = masks ?? el.textContent; else put("roxtra-streamer", masks);
  }).catch(() => {});
}
