import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeChrome, load } from "../kit.mjs";

const stub = {
  core: `export const nodes = [], h = (tag, opts, ...kids) => {
    const el = { ...opts, kids, append(...a) { this.kids.push(...a); }, replaceChildren(...a) { this.kids = a; },
      querySelector() { return this; }, checkVisibility: () => true };
    nodes.push(el); return el;
  };`,
  "core/net": "export const sleep = async () => {};",
  "features/trades-money/net": "export class ApiError extends Error {}; export const isAbort = () => false, statusOf = () => 500;",
  "features/trades-money/public": "export const devexRate = async () => null;",
  "features/trades-money/chart.shared": "export const chart = () => ({ el: {}, set() {} });",
  "features/trades-money/money/csv": `export * from "./features/trades-money/money/csv.ts";
    export let file; export const download = (name, text) => file = { name, text };`,
  ui: `import { h } from "./core"; export const mount = box => ({box}), mask = e => e, tip = e => e, enter = () => {},
    button = o => { const el = h("button",o); return {el, set: x => Object.assign(el,x)}; };`,
  "ui/flow.shared": `import { h } from "./core"; export const skeleton = () => "", failed = String, emptyState = o => o.title,
    swap = (el,x) => el.replaceChildren(x), tabs = o => ({el:h("tabs",o,o.panel(o.value))}), segments = o => ({el:h("segments",o),set(){}}),
    rollingNumber = () => { const el = h("total", {total:0}); return {el,set: x => el.total = x.value}; };`,
  "ui/float.shared": 'export { button as select } from "./ui";',
};
const tick = () => new Promise(resolve => setImmediate(resolve));
const sale = { created: new Date(Date.now() - 1000).toISOString(), transactionType: "Sale", currency: { type: "Robux", amount: 10 }, details: { id: 42, name: "Hat", type: "Asset" } };
async function show(page) {
  fakeChrome();
  const m = await load("", { stub, code: `export { h, nodes } from "./core"; export { file } from "./features/trades-money/money/csv";
    export { drawRevenue } from "./features/trades-money/transactions/revenueView"; export { settingsReady } from "./core/settings/store";` });
  await m.settingsReady();
  m.drawRevenue({}, m.h("div"), { page, types: [["Sale","Sales"],["GroupPayout","Payouts"]], currency: "USD", label: "you",
    available: async () => null, summary: async () => ({ lines: [], pending: 15 }) }, new AbortController().signal);
  await tick();
  const by = name => m.nodes.find(el => name.test(el.label));
  return { m, by, total: () => m.nodes.find(el => "total" in el).total, status: () => m.nodes.find(el => el.role === "status").kids.join(" ") };
}

for (const id of [null, 42]) for (const cursors of [["a"], ["a", "b"]]) test(`revenue replay id=${id} cursors=${cursors}`, async () => {
  let i = 0, restart = false;
  const { m, by, total, status } = await show(async (_, cursor, signal, fresh) => {
    if (restart) { assert.equal(fresh, true); assert.equal(cursor, ""); return { data: [sale, sale] }; }
    return { data: [{ ...sale, id }], nextPageCursor: cursors[i++ % cursors.length] };
  });
  assert.equal(total(), 10);
  assert.match(status(), /partial/i);
  assert.doesNotMatch(status(), /everything/i);
  by(/Download CSV.*Sales/).onPress();
  assert.match(m.file.name, /30.*partial/);
  assert.equal(m.file.text.split("\r\n").slice(1,-1).reduce((sum, row) => sum + Number(row.split(",")[1]), 0), 10);
  restart = true;
  await by(/^Restart/).onPress();
  assert.equal(total(), 20);
  assert.match(status(), /everything/);
  by(/^Details$/).panel("cats");
  await tick();
  by(/Download CSV.*[Cc]ategories.*Month/).onPress();
  assert.match(m.file.text, /Pending.*?,15/);
  assert.ok(m.nodes.some(x => x.kids.includes("No settled categories.")));
});

test("a cycle with distinct rows counts them all, then stops at the repeated token", async () => {
  let i = 0;
  const { total, status } = await show(async () => ({ data: [{ ...sale, id: ++i }], nextPageCursor: i % 2 ? "a" : "b" }));
  assert.equal(i, 3);
  assert.equal(total(), 30);
  assert.match(status(), /partial/i);
});

test("one unreadable record neither blocks older pages nor the comparison", async () => {
  const asked = [];
  const { by, status, m } = await show(async (_, cursor) => {
    const n = Number(cursor || 0) + 1;
    asked.push(n);
    if (n === 32) throw new Error("down");
    const row = (id, days) => ({ ...sale, id, created: new Date(Date.now() - 1000 - days * 86400000).toISOString() });
    return { data: n === 2 ? [row(2, 0), { ...row(99, 0), currency: null }] : n === 31 ? [row(31, 45), row(98, 61)] : [row(n, 0)], nextPageCursor: String(n) };
  });
  assert.equal(asked.length, 30);
  await by(/^Load more$/).onPress();
  assert.equal(asked.at(-1), 31);
  assert.match(status(), /partial.*could not be read/i);
  assert.ok(m.nodes.some(el => /in the 30 days before \(partial\)/.test(el.textContent)));
  await by(/^Range$/).onChange("7");
  assert.equal(asked.length, 31, "a shorter range reads nothing again");
  await by(/^Load more$/).onPress();
  assert.ok(by(/^Try again$/));
  await by(/^Try again$/).onPress();
  assert.deepEqual(asked.slice(31), [32, 32]);
});

test("a late response cannot append after changing kind", async () => {
  const late = Promise.withResolvers();
  const { total, by } = await show(type => type === "Sale" ? late.promise : Promise.resolve({ data: [sale,sale] }));
  by(/^Kind$/).onChange("GroupPayout");
  late.resolve({ data: [sale] });
  await tick();
  assert.equal(total(), 20);
});

test("unreadable rows make a partial sale total without losing valid rows", async () => {
  const { total, status, m, by } = await show(async () => ({ data: [sale, {}, { ...sale, created: "invalid" }] }));
  assert.equal(total(), 10);
  assert.match(status(), /partial.*read/i);
  assert.doesNotMatch(status(), /everything/i);
  by(/Download CSV.*Sales/).onPress();
  assert.match(m.file.name, /partial/);
});

test("totals, chart CSV and item CSV agree on the exact range boundaries", async t => {
  const now = Date.UTC(2026, 11, 28, 12), from = now - 30 * 86400000;
  t.mock.method(Date, "now", () => now);
  const { total, by, m } = await show(async () => ({
    data: [from - 1, from, now, now + 1].map(at => ({ ...sale, created: new Date(at).toISOString() })),
  }));
  assert.equal(total(), 20);
  by(/Download CSV.*Sales/).onPress();
  assert.equal(m.file.text.split("\r\n").slice(1, -1).reduce((sum, row) => sum + Number(row.split(",")[1]), 0), 20);
  by(/Download CSV.*Best sellers/).onPress();
  assert.match(m.file.text, /42,Hat,Item,2,20,1/);
});

test("duplicates and foreign currency are intentional exclusions", async () => {
  const item = { ...sale, id: 1, isPending: true };
  const { total, status, m, by } = await show(async () => ({ data: [item, item, { ...sale, currency: { type: "USD", amount: 4.99 } }] }));
  assert.equal(total(), 10);
  assert.match(status(), /everything/i);
  const words = m.nodes.flatMap(el => el.kids).filter(v => typeof v === "string").join(" ");
  assert.match(words, /10 still pending/);
  assert.match(words, /default/i);
  by(/Download CSV.*Sales/).onPress();
  assert.match(m.file.text, /,10,10,1\r/);
});

test("Spending refuses a repeated page before updating totals or CSV, then restarts fresh", async () => {
  fakeChrome();
  const m = await load("", { code: `export { openSpending } from "./features/trades-money/transactions/spendingView";
    export { nodes } from "./core"; export { file } from "./features/trades-money/money/csv"; export { settingsReady } from "./core/settings/store";`,
    stub: { ...stub,
      "features/trades-money/net": "export const whoIs = async () => 10, isAbort = () => false, sorry = String;",
      "features/trades-money/transactions/pendingView": "export const pendingView = () => {};",
      "features/trades-money/transactions/api": `const row = ${JSON.stringify({ ...sale,transactionType:"Purchase" })};
        export const myServers = () => {}, totals = () => {}, records = async (_, id, type, cursor, retry, fresh) =>
          fresh && !cursor ? { data: [row, row], next: null } : { data: [row], next: "a" };`,
      "ui/window.shared": "export const openDialog = () => ({});",
      "ui/forms.shared": 'export { button as searchField, button as textField } from "./ui";',
      "ui/list.shared": "export const table = () => ({ items() {}, el: {} });",
      "ui/flow.shared": stub["ui/flow.shared"] + "export const noMatch = () => {};",
    } });
  await m.settingsReady();
  m.openSpending({ signal: new AbortController().signal });
  await tick();
  const by = label => m.nodes.find(x => x.label === label);
  await by("Load more").onPress();
  assert.equal(m.nodes.find(el => "total" in el).total, 10);
  by("Download CSV").onPress();
  assert.match(m.file.name, /partial/);
  assert.equal(m.file.text.trim().split("\r\n").length, 2);
  by("Restart").onPress();
  await tick();
  assert.equal(m.nodes.find(el => "total" in el).total, 20);
});

test("community dashboard latest transactions preserve signed foreign amounts", async () => {
  fakeChrome();
  const m = await load("", { code: `export { money } from "./features/communities/dashboard-money"; export { settingsReady } from "./core/settings/store"; export { nodes } from "./core";`,
    stub: { ...stub,
      "features/trades-money/public": `export * from "./features/trades-money/transactions/parse"; export * from "./features/trades-money/transactions/records";
        export * from "./features/trades-money/money/fiat"; export const devexRate = async () => null;`,
      "features/communities/public": "export const parseRevenue = () => ({});",
      "features/communities/dashboard-games": "export const tile = () => ({});",
      "features/communities/api": `const row = ${JSON.stringify({ ...sale, currency: { type:"USD", amount:4.99 } })};
        export const groupRevenue = async () => ({ pending: 10, lines: [], total: 0 }), funds = async () => null,
          groupTransactions = async () => ({raw:{data:[row,{ ...row, transactionType:"GroupPayout" }]}}),
          myTotals = () => {}, isAbort = () => false, sorry = String;`,
    } });
  await m.settingsReady();
  await m.money({ owner: { type: "group", id: 1 }, life: new AbortController() });
  await tick();
  assert.deepEqual(m.nodes.filter(el => ["in", "out"].includes(el.class)).map(el => el.kids[0]), ["+4.99 USD", "-4.99 USD"]);
});
