// Roblox's Active, Favorites and Visits keep counting while the page is open.
import type { Feature, Start } from "../../core";
import { number } from "../../core/format";
import { feedsOf, gameOf, MINUTE, statValues } from "./game.shared";
import { statText } from "./logic/stats";

export const feature: Feature = { on: "games.liveStats", pages: ["game"], when: { appears: ".game-stat-container" } };

export const start: Start = async (ctx) => {
  const game = await gameOf(ctx);
  if (!game) return;
  const { numbers } = feedsOf(game.universeId);
  const paint = statValues(ctx, numbers, "rx-live", (key, g, text) => {
    if (key === "updated") return null;
    const n = key === "active" ? g.playing : g[key];
    return n === null ? null : { text: statText(n, text), title: `${number(n)} (live, RoExtra)` };
  });
  numbers.follow(ctx, MINUTE, paint);
};
