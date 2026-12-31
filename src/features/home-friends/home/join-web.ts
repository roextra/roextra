// The press on "Join in Browser" (browser.feature.ts), loaded with it.
import type { Ctx } from "../../../core";
import { playInBrowser } from "../../games/public";
import { presencesNow } from "../data/api.shared";

export async function joinFriend(ctx: Ctx, user: number): Promise<void> {
  const p = user ? (await presencesNow(ctx, [user])).get(user) : undefined;
  if (p?.kind !== "ingame" || !p.placeId || !p.gameId) throw new Error("Roblox doesn't say which server your friend is in");
  await playInBrowser(ctx, p.placeId, { gameInstanceId: p.gameId });
}
