// "Play in Browser" for one server: the icon beside its Join.
import type { Ctx } from "../../../core";
import { viewer } from "../../../core/net";
import { iconButton } from "../../../ui";
import { iWeb } from "../../../ui/icons";
import { playInBrowser } from "../../games/public";

/** Null: signed out, or hidden by the setting that hides the big button too. */
export const webButton = (ctx: Ctx, placeId: number, into: Parameters<typeof playInBrowser>[2]): HTMLElement | null => {
  if (viewer() === null || ctx.get("hide.playInBrowser")) return null;
  const { el } = iconButton({ icon: iWeb, label: "Play in Browser", size: "s", onPress: () => playInBrowser(ctx, placeId, into) });
  el.classList.add("rx-web");
  return el;
};
