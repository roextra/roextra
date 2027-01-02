// What a search and "Your changes" show, what a row says when it can't be used and whose clip stands beside it.
// Breaks if: a found child loses its parent, an edit makes its own row vanish, a blocked row points nowhere or a setting shows no clip or a wrong one.
import assert from "node:assert/strict";
import { test } from "node:test";
import { load } from "../kit.mjs";
const P = await load("features/settings-ui/view/pick.ts"), { build } = await load("features/settings-ui/words.ts");
const data = build(["peek.enabled.webm", "peek.outfits.webm"]), opts = data.settings, map = new Map(opts.map((o) => [o.id, o])), DEFAULTS = Object.fromEntries(opts.map((o) => [o.id, o.default]));
const pick = (o) => P.pick({ q: null, opts, map, cur: DEFAULTS, more: data.more, busy: () => false, ...o });

test("search: a found child brings its parents along, marked as context", () => {
  const kid = opts.find((o) => o.parent && map.get(o.parent)?.parent), got = pick({ q: kid.title });
  assert.ok(got.show.has(kid.id));
  for (let p = kid.parent; p; p = map.get(p)?.parent) assert.ok(got.show.has(p) || got.context.has(p), p);
  assert.equal([...got.context].filter((id) => got.show.has(id)).length, 0);
  assert.equal(pick({ q: "zzzzqqq" }).show.size, 0);
});
test("search: the line under a found setting has the word that found it", () => {
  const o = map.get("theme.font"), c = o.choices.at(-1).label;
  assert.equal(P.foundText(o, o.title, ""), o.short); assert.ok(P.foundText(o, c, "").includes(c));
  assert.equal(P.foundText(o, "blueberry", "One sentence. A blueberry is here. Another one."), "A blueberry is here.");
});
test("Your changes: only what differs, and a row that is being edited stays", () => {
  assert.equal(pick({}).show.size, 0);
  assert.deepEqual([...pick({ cur: { ...DEFAULTS, "peek.delay": 700 } }).show], ["peek.delay"]);
  assert.deepEqual([...pick({ busy: (id) => id === "peek.delay" }).show], ["peek.delay"]);
});
test("a setting that can't be used says what to choose or turn on", () => {
  const kid = opts.find((o) => o.parent && map.get(o.parent).type === "toggle" && !map.get(o.parent).parent && !o.requires && o.parentValue == null), off = { ...DEFAULTS, [kid.parent]: false };
  assert.deepEqual(P.blocked(kid, off, map), { off: true, why: { text: `Turn on ${map.get(kid.parent).title}`, to: kid.parent } }); assert.deepEqual(P.blocked(kid, { ...off, [kid.parent]: true }, map), { off: false });
  const far = opts.find((o) => o.requires);
  assert.deepEqual(P.blocked(far, { ...DEFAULTS, [far.parent]: true, [far.requires]: false }, map), { off: true, why: { text: `Turn on ${map.get(far.requires).title}`, to: far.requires } });
  assert.match(P.blocked(map.get("streamer.p.robux"), DEFAULTS, map).why.text, /^Choose Custom in /);
  assert.match(P.blocked(map.get("look.accent"), DEFAULTS, map).why.text, /^Choose another option in /, "many choices do not fit one line");
});
test("a setting shows its own clip, else the one of what it hangs on, else none", async () => {
  globalThis.document ??= { querySelector: () => null, addEventListener() {} };
  const { clipOf } = await load("features/settings-ui/view/stage.ts");
  assert.deepEqual(["peek.enabled", "peek.outfits", "peek.delay", "theme.font"].map((id) => clipOf(map.get(id), map)), ["peek.enabled", "peek.outfits", "peek.enabled", ""]); assert.equal(clipOf(undefined, map), "");
});
