// Two bands of the same Roblox carousel. Only CSS changes, so the Join menu, focus and pins stay on the original tiles.
import type { Feature, Start } from "../../../core";
import { whoIs } from "../../../core/net";
import { onSaved, readPins } from "../data/saved.shared";
import { LINK, linkId, LIST, ROW, TILE, wrapOf } from "./dom";
import { move } from "./row-motion.shared";

export const feature: Feature = { on: { all: ["home.pins", "home.pinnedRow"] }, pages: ["home"], when: "dom" };

const list = `${ROW} ${LIST}`;
export const start: Start = async (ctx) => {
  const me = await whoIs(ctx);
  if (!me || ctx.signal.aborted) return;
  const css = ctx.style(""), wraps = new Map<HTMLElement, number>(), drawn = new WeakSet<HTMLElement>();
  let pins: number[] | undefined, queued = false;
  const draw = () => {
    queued = false;
    if (ctx.signal.aborted || !pins) return;
    // a tile that is new to the row has no old place to glide from: the page is still filling it
    const old = [...wraps.keys()].every((w) => drawn.has(w)), parent = wraps.keys().next().value?.parentElement;
    for (const w of wraps.keys()) drawn.add(w);
    if (old && parent) move(parent, () => place(pins!)); else place(pins);
  };
  const place = (pins: readonly number[]) => {
    let count = 0;
    for (const [wrap, id] of wraps) {
      const pinned = pins.includes(id);
      wrap.toggleAttribute("data-rx-pinned", pinned);
      if (pinned) count++;
    }
    const total = wraps.keys().next().value?.parentElement?.childElementCount ?? wraps.size;
    if (!count || count === total) return css("");
    const rows = ctx.get("home.rows");
    if (rows === "wrap") return css(`${list}::before{content:"";flex:0 0 100%;height:0;order:0}`);
    // In two-row mode reserve the rest of the first row so the grid fills the lower pair column by column.
    const two = rows === "2", cols = Math.ceil((total - count) / 2);
    const lower = !two ? `${list}>:not([data-rx-pinned]){grid-row:2}`
      : cols > count ? `${list}::before{content:"";grid-row:1;grid-column:${count + 1}/${cols + 1}}` : "";
    css(`${ROW}{height:auto}
${list}:not([data-rx-line]),${ROW}[data-rx-arrows] ${LIST}[data-rx-line]{display:grid!important;grid-auto-flow:column dense!important;grid-template-rows:repeat(${two ? 3 : 2},auto)!important;grid-auto-columns:max-content!important;row-gap:14px!important;height:auto!important;max-height:none!important;reading-flow:grid-rows!important}
${ROW}[data-rx-arrows] ${LIST}[data-rx-line]{grid-auto-columns:calc(100%/var(--n,9))!important}
${list}>[data-rx-pinned]{grid-row:1}${lower}`);
  };
  const soon = () => { if (!queued) { queued = true; queueMicrotask(draw); } };
  onSaved(ctx, me, { pins(now) { pins = now; soon(); } });
  const saved = await readPins(me).catch(() => []);
  if (ctx.signal.aborted) return;
  pins ??= saved;
  ctx.watch(["home.rows"], soon);
  ctx.each(LINK, (a) => {
    const tile = a.closest(TILE), wrap = tile && wrapOf(tile), id = linkId(a);
    if (!wrap || !id) return;
    wraps.set(wrap, id); soon();
    return () => { wraps.delete(wrap); wrap.removeAttribute("data-rx-pinned"); soon(); };
  }, { attrs: ["href"] });
};
