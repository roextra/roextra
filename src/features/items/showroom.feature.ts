import type { Feature, Start } from "../../core";
import { thumb } from "../../core/lookups";
import { keepBeside } from "./card.shared";
import { itemOf } from "./page.shared";
import { SHOWROOM } from "./showroom";

const SHARPEST = { Asset: ["assets", "700x700"], Bundle: ["bundles/thumbnails", "420x420"] } as const;

export const feature: Feature = { on: "items.showroom", pages: ["item", "bundle"], when: "now" };
export const start: Start = async (ctx) => {
  const item = itemOf(ctx);
  if (!item) return;
  ctx.style(SHOWROOM);
  keepBeside(ctx);
  const [kind, size] = SHARPEST[item.type], sharp = await thumb(ctx, kind, item.id, size);
  if (sharp) ctx.each<HTMLImageElement>("#item-details-container .thumbnail-holder img", (img) => { img.srcset = sharp; return () => img.removeAttribute("srcset"); });
};
