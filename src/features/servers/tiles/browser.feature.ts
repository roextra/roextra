// "Play in Browser" on a game tile, beside the lock: Roblox's web client. Asks Roblox nothing before the press.
import type { Feature, Start } from "../../../core";
import { viewer } from "../../../core/net";
import { tooltip } from "../../../ui/float.shared";
import { iWeb } from "../../../ui/icons";
import { TILE, tileButtons } from "../../catalog-buying/public";
import { playInBrowser } from "../../games/public";

export const feature: Feature = { on: { all: ["discover.tileButtons", { id: "hide.playInBrowser", not: true }] }, pages: ["home", "charts", "communities", "profile", "inventory", "game"], when: { hover: TILE } };

export const start: Start = async (ctx) => {
  if (!viewer()) return;
  const t = await tileButtons();
  if (ctx.signal.aborted) return;
  const el = t.tileBtn("browser", "Play in Browser", iWeb, async (_, card) => {
    const { placeId } = await t.placeOf(ctx, card);
    if (!placeId) throw new Error("Which game is not known");
    await playInBrowser(ctx, placeId, {});
  });
  el.classList.add("rx-tb-end");
  tooltip(el, "Play in Browser");
  t.tilePart(ctx, { row: "bottom", order: 8, corner: true, el });
};
