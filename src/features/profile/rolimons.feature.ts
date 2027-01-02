import { h, type Feature, type Start } from "../../core";
import { many, number, robux } from "../../core/format";
import { viewer } from "../../core/net";
import { mask } from "../../ui";
import { iExternal } from "../../ui/icons";
import { COUNTS, enter, icon } from "./page.shared";

export const feature: Feature = { on: "profile.rolimons", pages: ["profile"], when: { near: COUNTS }, slot: { at: ".user-profile-header-info :has(>*>.stylistic-alts-username)", where: "last", height: 36 } };

const CSS = `[data-rx-slot='profile/rolimons']{position:relative;width:0}
[data-rx=rolimons]{position:absolute;top:6px;left:0;box-sizing:border-box;max-width:min(240px,calc(100vw - 150px));height:40px;padding:1px 10px 3px;border-radius:var(--rx-r2);background:var(--rx-surface-3);color:var(--rx-text-muted);font:400 12px/16px var(--rx-font);text-decoration:none;white-space:nowrap;transition:background-color var(--rx-dur-1) var(--rx-ease)}
[data-rx=rolimons]:hover{background:var(--rx-press)}[data-rx=rolimons]:focus-visible{outline:2px solid var(--rx-focus);outline-offset:2px}[data-rx=rolimons][hidden]{display:none}
[data-rx=rolimons]>*{display:block;overflow:hidden;text-overflow:ellipsis}[data-rx=rolimons]>b{padding-inline-end:22px;color:var(--rx-text-strong);font:700 16px/20px var(--rx-font)}[data-rx=rolimons]>svg{position:absolute;top:6px;right:8px;width:14px;height:14px}`;

export const start: Start = async (ctx) => {
  const uid = ctx.page.id, box = ctx.slot;
  if (!uid || !box) return;
  const big = h("b"), small = h("span"), card = h("a", { "data-rx": "rolimons", target: "_blank", rel: "noopener noreferrer", hidden: true }, big, icon(iExternal), small);
  box.append(card); ctx.style(CSS);
  await ctx.again(async () => {
    const { limitedsOf, rolimonsPlayer, rolimonsPlayerLink } = await import("../trades-money/public"), p = await rolimonsPlayer(uid);
    let says: [string, string];
    if (p?.value) says = [robux(p.value), `Rolimons value${p.rap ? ` · RAP ${robux(p.rap)}` : ""}`];
    else if (p) says = [robux(p.rap), "RAP, no Rolimons value"];
    else {
      const l = await limitedsOf(ctx, uid, { ask: true }), rap = l.rows.reduce((s, r) => s + (r.rap ?? 0), 0);
      if (l.rows.length && !rap) return;
      says = l.private ? ["Private", "Their Limiteds are hidden"] : l.rows.length ? [robux(rap), l.complete ? `RAP of ${many(l.rows.length, "Limited")}` : `RAP of their first ${number(l.rows.length)} Limiteds`] : ["R$ 0", "No Limiteds"];
    }
    if (ctx.signal.aborted) return;
    [big.textContent, small.textContent] = says;
    card.href = rolimonsPlayerLink(uid); card.title = "Open on Rolimons";
    if (viewer() === uid) mask(card, "robux");
    void enter(card, { from: "fade" });
  });
};
