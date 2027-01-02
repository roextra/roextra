import { h, type Feature, type Start } from "../../core";
import { number } from "../../core/format";
import { viewer } from "../../core/net";
import { mask } from "../../ui";
import { COUNTS, enter } from "./page.shared";

export const feature: Feature = { on: "profile.rolimons", pages: ["profile"], when: { near: COUNTS }, slot: { at: ".user-profile-header-info :has(>*>.stylistic-alts-username)", where: "last", height: 19 } };

const CSS = `[data-rx=rolimons]{display:block;box-sizing:border-box;width:fit-content;max-width:calc(100% + 6px);height:24px;margin:2px 0 0 -6px;padding:2px 6px;border-radius:var(--rx-r1);overflow:hidden;color:var(--rx-text-muted);font:400 max(12px,.875em)/20px var(--rx-font);text-decoration:none;text-overflow:ellipsis;white-space:nowrap;transition:background-color var(--rx-dur-1) var(--rx-ease)}
[data-rx=rolimons]:hover{background:var(--rx-hover)}[data-rx=rolimons]:active{background:var(--rx-press)}[data-rx=rolimons]:focus-visible{outline:2px solid var(--rx-focus);outline-offset:0}[data-rx=rolimons][hidden]{display:none}
[data-rx=rolimons]>*{color:var(--rx-text-strong);font-weight:600}[data-rx=rolimons]>.icon{width:1.15em;height:1.15em;vertical-align:-.2em}`;

export const start: Start = async (ctx) => {
  const uid = ctx.page.id, box = ctx.slot;
  if (!uid || !box) return;
  const line = h("a", { "data-rx": "rolimons", target: "_blank", rel: "noopener noreferrer", hidden: true });
  box.append(line); ctx.style(CSS);
  await ctx.again(async () => {
    const { limitedsOf, rolimonsPlayer, rolimonsPlayerLink } = await import("../trades-money/public"), p = await rolimonsPlayer(uid);
    let amount = "", words = " RAP", source = "RAP from Rolimons. ";
    if (p?.value) [amount, words, source] = [number(p.value), p.rap ? ` · RAP ${number(p.rap)}` : "", "Value and RAP from Rolimons. "];
    else if (p) amount = number(p.rap);
    else {
      const l = await limitedsOf(ctx, uid, { ask: true }), rap = l.rows.reduce((s, r) => s + (r.rap ?? 0), 0);
      if (l.rows.length && !rap) return;
      if (rap) [amount, source] = [`${number(rap)}${l.complete ? "" : "+"}`, "RAP from Roblox. "];
      else [words, source] = [l.private ? "Limiteds are private" : "No Limiteds", ""];
    }
    if (ctx.signal.aborted) return;
    line.replaceChildren(...amount ? [h("span", { class: "icon icon-regular-robux" }), " ", h("b", {}, amount)] : [], words);
    line.href = rolimonsPlayerLink(uid); line.title = `${source}Opens Rolimons.`;
    if (viewer() === uid) mask(line, "robux");
    void enter(line, { from: "fade" });
  });
};
