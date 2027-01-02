import { h, type Ctx } from "../../core";
import { afterLoad, unseen } from "../../core/loaded";

const ROWS = ["market", "details", "wear", "file", "watch", "history"] as const;
export type ItemRow = (typeof ROWS)[number];

const CSS = `
:host{display:block;clear:both}
section{margin:16px 0;padding:0 16px;border-radius:var(--rx-r3,12px);background:var(--rx-surface-1);box-shadow:inset 0 0 0 1px var(--rx-line);color:var(--rx-text);font:400 14px/20px var(--rx-font)}
[hidden]{display:none!important}
div:not([hidden])~div{border-top:1px solid var(--rx-line)}`;

const FACTS = "#item-info-container-frontend>:not(.spinner)", UNDRAWN = `#item-details-container:is(:has(>item-details:empty),:has(#item-list-container-recommendations):not(:has(${FACTS})))`;
const WAIT = `${UNDRAWN} #rx-item,${UNDRAWN} :is(#sponsored-catalog-items,[id^=item-list-container-],#favorites-button)`;

const EMPTY = "data-rx-empty";
let card: HTMLElement | null = null, refresh = () => {};
function draw(): HTMLElement {
  const host = h("div", { id: "rx-item" });
  const rows = ROWS.map((name) => { const slot = h("slot", { name }); return { slot, el: h("div", { hidden: true }, slot) }; });
  const all = h("section", { "aria-label": "RoExtra", part: "card", hidden: true }, ...rows.map((r) => r.el));
  refresh = () => {
    for (const { slot, el } of rows) el.hidden = !slot.assignedElements().some((x) => !x.hasAttribute(EMPTY));
    all.hidden = rows.every((r) => r.el.hidden);
  };
  for (const { slot } of rows) slot.addEventListener("slotchange", refresh);
  host.attachShadow({ mode: "open" }).append(h("style", null, CSS), all);
  return host;
}
export function showRow(host: HTMLElement, on: boolean): void { host.toggleAttribute(EMPTY, !on); refresh(); }

export function cardPlace(): readonly [Element, InsertPosition] | null {
  const box = document.getElementById("asset-resale-data-container"), chart = document.getElementById("price-chart");
  if (!box) { const page = document.querySelector("#item-details-container, #item-container"); return page && [page, "beforeend"]; }
  if (beside) return [box, "beforebegin"];
  const list = [...box.querySelectorAll("h1,h2,h3,h4")].find((x) => /^(owned items|resellers)\b/i.test((x.textContent ?? "").trim()));
  let part: Element | undefined = list;
  while (chart && part?.parentElement && part !== box && !part.parentElement.contains(chart)) part = part.parentElement;
  return chart && part && part !== box && !part.contains(chart) ? [part, "beforebegin"] : [box, "afterend"];
}
let beside = false;
export function keepBeside(ctx: Ctx): void {
  const move = (on: boolean) => { beside = on; if (card) putCard(); };
  move(true);
  ctx.undo(() => move(false));
}

function putCard(): HTMLElement | null {
  const at = cardPlace();
  card ??= draw();
  if (!at) return card.isConnected ? card : null;
  const [el, where] = at, there = where === "beforebegin" ? el.previousElementSibling : where === "afterend" ? el.nextElementSibling : card.isConnected ? card : null;
  const someoneTypesInIt = card.isConnected && card.contains(document.activeElement);
  if (there !== card && !someoneTypesInIt) el.insertAdjacentElement(where, card);
  return card;
}

const users = new Set<Ctx>();
function tend(ctx: Ctx): void {
  unseen(ctx, WAIT, 15_000);
  const show = unseen(ctx, "#asset-resale-data-container:has(.price-chart-spinner)~#rx-item", 15_000);
  let one = false;
  const both = () => { if (one) show(); one = true; };
  void ctx.find(FACTS).then(() => ctx.after(5000, both)); afterLoad(ctx, 5000, both);
  ctx.each("#asset-resale-data-container, #price-chart, #asset-resale-data-container :is(h1,h2,h3,h4)", () => { putCard(); });
}
export function itemRow(ctx: Ctx, row: ItemRow): HTMLElement {
  const host = h("div", { slot: row });
  if (!users.size) tend(ctx);
  users.add(ctx);
  ctx.undo(() => {
    const [first] = users;
    users.delete(ctx);
    const [next] = users;
    if (!next) { card?.remove(); card = null; } else if (first === ctx) tend(next);
  });
  ctx.place(host, { at: putCard, where: "last" });
  return host;
}
