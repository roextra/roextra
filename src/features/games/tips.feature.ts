// The exact numbers behind Roblox's rounded stats and like bar. Nothing is read before you point at one.
import type { Ctx, Feature, Start } from "../../core";
import { feedsOf, gameOf, watchStats } from "./game.shared";
import { statTips } from "./logic/stats";

export const feature: Feature = { on: "games.statTips", pages: ["game"], when: { hover: ".game-stat, .voting-panel" } };

export const start: Start = async (ctx) => {
  const game = await gameOf(ctx);
  if (!game) return;
  const { numbers, votes } = feedsOf(game.universeId), tip = titles(ctx);
  const paint = watchStats(ctx, numbers, (rows) => {
    tip.clear();
    const n = numbers.value, t = statTips(n?.raw, votes.value?.raw);
    for (const [key, row] of rows) if (key !== "updated") tip.set(row.box, t[key]);
    tip.set(document.querySelector(".voting-panel"), t.votes);
    tip.set(document.querySelector(".voting-panel .count-left"), t.up);
    tip.set(document.querySelector(".voting-panel .count-right"), t.down);
  });
  numbers.follow(ctx, 0, paint); // also after every live read, so the tip never lags behind the number
  votes.follow(ctx, 0, paint);
};

/** Our titles, taken off again on stop. */
function titles(ctx: Ctx) {
  const mine = new Map<HTMLElement, string>();
  const clear = () => { for (const [el, old] of mine) el.title = old; mine.clear(); };
  ctx.undo(clear);
  return { clear, set(el: HTMLElement | null, text: string | null) { if (el && text) { mine.set(el, el.title); el.title = text; } } };
}
