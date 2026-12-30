// The grid feature never starts if stacking is already off or no cards appear.
import type { Feature, Start } from "../../../core";
export const feature: Feature = { on: "always", pages: ["avatar"], when: "now" };

export const start: Start = (ctx) => {
  const say = (detail: string) => document.dispatchEvent(new CustomEvent("rx-gm-5c1e83-x", { detail }));
  const sync = () => say(ctx.get("avatar.gridMulti") ? "ready" : "off");
  sync();
  ctx.watch(["avatar.gridMulti"], sync);
  ctx.undo(() => say("off"));
};
