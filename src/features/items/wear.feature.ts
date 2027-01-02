import { h, type Feature, type Start } from "../../core";
import { wearControl } from "../avatar/public";
import { viewer } from "../../core/net";
import { asker } from "./ask";
import { detailsOf, whenBought } from "./data";
import { DETAILS_ROW, itemOf } from "./page.shared";
import type { ItemDetails } from "./parse.shared";
import { mount } from "../../ui";
import { iHanger } from "../../ui/icons";
import { CSS, fact } from "./bits";
import { itemRow, showRow } from "./card.shared";

export const feature: Feature = { on: { all: ["items.extras", "items.wear"] }, pages: ["item"], when: { near: DETAILS_ROW } };
export const start: Start = async (ctx) => {
  const item = itemOf(ctx), ask = asker(ctx);
  if (!item || !viewer()) return;
  const control = h("div");
  let there = false, host: HTMLElement | null = null;
  const labelledRow = (): HTMLElement => {
    const row = itemRow(ctx, "wear");
    row.append(control);
    mount(row, { signal: ctx.signal, css: CSS }).box.append(fact(iHanger, "Your avatar", h("slot")));
    return row;
  };
  const look = async (d: ItemDetails): Promise<void> => {
    if (there || !d.owned || !d.assetType || ctx.signal.aborted) return;
    there = true;
    host ??= labelledRow();
    showRow(host, false);
    try { showRow(host, await wearControl(ctx, control, { id: item.id, name: d.name ?? `Item ${item.id}`, assetTypeId: d.assetType })); } catch (e) { there = false; throw e; }
  };
  await look(await detailsOf(ask, item));
  whenBought(ctx, ask, item, look);
};
