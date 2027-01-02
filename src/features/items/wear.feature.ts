import type { Feature, Start } from "../../core";
import { wearControl } from "../avatar/public";
import { viewer } from "../../core/net";
import { asker } from "./ask";
import { detailsOf, whenBought } from "./data";
import { DETAILS_ROW, itemOf } from "./page.shared";
import type { ItemDetails } from "./parse.shared";
import { mount } from "../../ui";
import { iHanger } from "../../ui/icons";
import { CSS, fact } from "./bits";
import { itemRow } from "./card.shared";

export const feature: Feature = { on: { all: ["items.extras", "items.wear"] }, pages: ["item"], when: { near: DETAILS_ROW } };
export const start: Start = async (ctx) => {
  const item = itemOf(ctx), ask = asker(ctx);
  if (!item || !viewer()) return;
  let there = false;
  const look = async (d: ItemDetails): Promise<void> => {
    if (there || !d.owned || !d.assetType || ctx.signal.aborted) return;
    there = true;
    try {
      const control = await wearControl(ctx, { id: item.id, name: d.name ?? `Item ${item.id}`, assetTypeId: d.assetType });
      if (!control || ctx.signal.aborted) return;
      mount(itemRow(ctx, "wear"), { signal: ctx.signal, css: `${CSS}.bad{color:var(--rx-neg)}` }).box.append(fact(iHanger, "Your avatar", control.button, control.status));
    } catch (e) { there = false; throw e; }
  };
  await look(await detailsOf(ask, item));
  whenBought(ctx, ask, item, look);
};
