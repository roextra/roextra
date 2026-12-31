// "Join in Browser" under Join in Roblox's own card of a friend who is in a game (Home): Roblox's web client, in the friend's server.
import { h, type Feature, type Start } from "../../../core";

/** Only where Roblox offers Join, its one blue button. */
const JOIN = ".friend-tile-dropdown .in-game-friend-card-actions>button.bg-action-emphasis";
export const feature: Feature = { on: { id: "hide.playInBrowser", not: true }, pages: ["home"], when: { appears: JOIN } };

export const start: Start = (ctx) => ctx.each(JOIN, (join) => {
  const card = join.closest(".friend-tile-dropdown")!, word = h("span", { class: "text-truncate-end text-no-wrap" }, "Join in Browser");
  // Chat's classes: Roblox's grey button in every theme
  const b = h("button", { type: "button", class: `${join.nextElementSibling?.matches("button") ? join.nextElementSibling.className : join.className} rx-join-web`, "aria-label": "Join in Browser (opens a new tab)" }, word);
  let busy = false;
  const go = async () => {
    const user = Number(/\/users\/(\d+)/.exec(card.querySelector('a[href*="/users/"]')?.getAttribute("href") ?? "")?.[1]); // read now: the card can be given to another friend
    await (await import("./join-web")).joinFriend(ctx, user);
  };
  ctx.on(b, "click", (e) => {
    e.stopPropagation();
    if (!e.isTrusted || busy) return;
    busy = true;
    void go().catch((err: unknown) => {
      word.textContent = "Can't join"; b.title = err instanceof Error ? err.message : "";
      ctx.after(4000, () => { word.textContent = "Join in Browser"; b.title = ""; });
    }).finally(() => { busy = false; });
  });
  join.after(b);
  return () => b.remove();
});
