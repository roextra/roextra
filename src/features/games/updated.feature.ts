// Roblox's Updated stat as "12m ago", counting while the page is open.
import type { Feature, Start } from "../../core";
import { feedsOf, gameOf, MINUTE, statValues } from "./game.shared";
import { agoText, exactText } from "./logic/ago";

export const feature: Feature = { on: "games.updatedAgo", pages: ["game"], when: { appears: ".game-stat-container" } };

export const start: Start = async (ctx) => {
  const game = await gameOf(ctx);
  if (!game) return;
  const { numbers } = feedsOf(game.universeId);
  const paint = statValues(ctx, numbers, "rx-upd", (key, g) => key === "updated" && g.updated ? {
    text: agoText(g.updated, Date.now()), title: `Updated ${exactText(g.updated)}`, time: new Date(g.updated).toISOString(),
  } : null);
  numbers.follow(ctx, 5 * MINUTE, paint); // catches a new upload
  ctx.every(30_000, paint);
};
