// A friend's picture that Roblox could not give for a moment. It sends a white stand-in then, and its page asks again only for "Pending", so the
// stand-in stayed until you loaded the page again. The core's thumb asks until the real one is there.
import type { Feature, Start } from "../../../core";
import { thumb } from "../../../core/lookups";

const GONE = ".avatar-card-image [src*=Unavailable]";
export const feature: Feature = { on: "always", pages: ["home", "friends", "profile"], when: { near: GONE } };

export const start: Start = (ctx) => {
  ctx.each<HTMLImageElement>(GONE, (img) => {
    const id = Number(/\/users\/(\d+)\/profile/.exec(img.closest("a")?.getAttribute("href") ?? "")?.[1]);
    if (id) void thumb(ctx, "users/avatar-headshot", id).then((src) => { if (src && img.matches(GONE)) img.src = src; }, () => {});
  }, { attrs: ["src"] });
};
