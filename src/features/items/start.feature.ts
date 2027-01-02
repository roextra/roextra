import type { Feature, Start } from "../../core";
import { itemRow } from "./card.shared";

export const feature: Feature = { on: "items.extras", pages: ["item", "bundle"], when: { appears: "#item-details-container, #item-container" } };
export const start: Start = (ctx) => {
  if (!ctx.page.id) return;
  const row = itemRow(ctx, "details");
  row.style.minHeight = "112px";
};
