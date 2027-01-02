import { h, type Feature, type Start } from "../../../core";
import { mount } from "../../../ui";
import { asker } from "../ask";
import { economyOf } from "../data";
import { assetFacts } from "../parse.shared";
import { assetOnPage, BUTTONS, MISSING } from "../create/parse";
import { jobButton, jobs, note } from "./buttons";

export { assetOnPage };
const TITLE = "main h1, main h2, h1";
const spot = (): Element | null => document.querySelector(BUTTONS) ?? document.querySelector(MISSING) ?? document.querySelector(TITLE);
export const feature: Feature = { on: "item.assetTools", pages: ["create"], when: "idle" };
export const start: Start = async (ctx) => {
  const id = assetOnPage(ctx.page.path);
  if (!id) return;
  const facts = await economyOf(asker(ctx), id), { typeId } = assetFacts(facts), name = String((facts as { Name?: unknown }).Name || `asset-${id}`);
  if (!typeId || !await ctx.find(`${BUTTONS},${MISSING},${TITLE}`)) return;
  const { el, say } = note(), host = h("div", { id: "rx-create-download" });
  const list = jobs(ctx, { id, name, typeId }).filter((j, i) => i === 0 || j.label === "Texture").map((j, i) => (i === 0 && j.label !== "Download" ? { ...j, label: `Download ${j.label.toLowerCase()}` } : j));
  mount(host, { signal: ctx.signal, css: `:host{display:block;margin:8px 0}.files{display:flex;flex-wrap:wrap;gap:8px}p{min-height:16px;margin-top:4px}` }).box.append(h("div", { class: "files" }, list.map((j) => jobButton(ctx, j, say)), h("slot")), el) ;
  ctx.place(host, { at: spot });
  ctx.each("#rx-offsale", (card) => { card.append(host); });
};
