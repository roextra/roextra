import type { Feature, Start } from "../../core";

export const feature: Feature = { on: "groups.storeTabs", pages: ["communities"], when: { appears: ".group-store" } };
export const start: Start = async (ctx) => {
  const community = ctx.page.id;
  if (community) (await import("./store-tabs")).storeTabs(ctx, community);
};
