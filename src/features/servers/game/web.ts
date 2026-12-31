// "Play in Browser" for one server: the icon beside its Join.
import type { Ctx } from "../../../core";
import { viewer } from "../../../core/net";
import { iconButton } from "../../../ui";
import { iWeb } from "../../../ui/icons";
import { playInBrowser } from "../../games/public";
import { PLAY_BOX } from "./buttons";

/** For the rows on a game page: gone while the setting is on or the game can't be played, also from rows already drawn. The rows inherit `--rx-web` through their shadow root. */
export function webRows(ctx: Ctx): void {
  const css = ctx.style(""), draw = () => css(`${ctx.get("hide.playInBrowser") ? "" : `html:has(${PLAY_BOX}>.game-play-button-unplayable) `}#game-instances{--rx-web:none}`);
  ctx.watch(["hide.playInBrowser"], draw); draw();
}
/** Null: signed out. */
export const webButton = (ctx: Ctx, placeId: number, into: Parameters<typeof playInBrowser>[2]): HTMLElement | null => {
  if (viewer() === null) return null;
  const { el } = iconButton({ icon: iWeb, label: "Play in Browser", size: "s", onPress: () => playInBrowser(ctx, placeId, into) });
  el.classList.add("rx-web"); el.style.display = "var(--rx-web,inline-flex)";
  return el;
};
