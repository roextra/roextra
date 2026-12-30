// The reader of 3D files: the same model as the TypeScript gave that Rust took the place of (./old/obj.ts), in slices, and it stops when asked and at its time limit. And a model's files when one of them gets lost.
// Breaks if: Rust reads a number, a name or a corner in another way, sums normals in another order, or freezes the page.
import assert from "node:assert/strict";
import test from "node:test";
import { load } from "../kit.mjs";
const m = await load(null, { code: `export * from "./features/avatar/viewer/obj.shared"; export * from "./features/avatar/viewer/scene";` }), old = await load(null, { code: `export * from "../test/avatar/old/obj";` });
const bytes = (text) => new TextEncoder().encode(text), on = () => new AbortController().signal;

const grid = (n) => {
  const out = ["g Handle1", "usemtl a"];
  for (let y = 0; y <= n; y++) for (let x = 0; x <= n; x++) out.push(`v ${x} ${y} ${(Math.sin(x) * Math.cos(y)).toFixed(5)}`);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = y * (n + 1) + x + 1; if (y === n / 2 && x === 0) out.push("g Handle2"); out.push(`f ${i} ${i + 1} ${i + n + 2} ${i + n + 1}`); }
  return out.join("\r\n");
};
/** A file of every kind of line there is: with normals or without, colours to 1 or to 255, faces of up to 7 corners counted from the front or from the back, and lines that are wrong. */
function odd(seed) {
  const r = () => { seed = Math.imul(seed ^ seed >>> 15, 0x2c1b3c6d) + 0x9e3779b9 | 0; const x = Math.imul(seed ^ seed >>> 12, 0x297a2d39); return ((x ^ x >>> 15) >>> 0) / 2 ** 32; }, whole = (n) => Math.floor(r() * n), of = (l) => l[whole(l.length)];
  const num = () => of([() => (r() * 4 - 2).toFixed(1), () => (r() * 4 - 2).toFixed(5), () => `${whole(3)}`, () => (r() * 200).toPrecision(6), () => (r() - 0.5).toExponential(4), () => of(["", "-0", ".5", "5.", "1e-7", "+1", "x", "1.2.3", "1e", "123456789012345"])])(), gap = () => of([" ", " ", "  ", "\t"]), many = 40 + whole(400), full = of([1, 255]), nors = r() < 0.6, out = [of(["", "\ufeff", "# made up"])]; let v = 0, t = 0, n = 0;
  const ref = (most) => of([() => 1 + whole(most), () => 1 + whole(most), () => 1 + whole(most), () => -1 - whole(most), () => of([0, most + 3, -most - 3, "", "x", "2x", "99999999999999"])])();
  for (let i = 0; i < many; i++) out.push(of([
    () => { v++; return ["v", num(), num(), num(), ...of([[], [], [1, 1, 1, 1], [r(), r(), r()].map((c) => (c * full).toFixed(3)), ["1", "x", "1"], [1]])].join(gap()); }, () => { v++; return `v ${whole(3)} ${whole(3)} ${whole(3)}`; }, () => { t++; return ["vt", num(), ...of([[], [num()], [num(), num()]])].join(gap()); }, () => { if (!nors) return ""; n++; return `vn ${num()} ${num()} ${num()}`; },
    ...Array(4).fill(() => ["f", ...Array.from({ length: of([3, 3, 4, 7, 2]) }, () => of([`${ref(v)}`, `${ref(v)}/${ref(t)}`, `${ref(v)}//${ref(n)}`, `${ref(v)}/${ref(t)}/${ref(n)}`]))].join(gap())), () => `usemtl ${of(["skin", "hat  two", "Größe", ""])}`, () => `${of(["g", "o"])} ${of(["Head1", "Handle1", "Player 1", ""])}`, () => of(["", "#v 1 2 3", "s 1", "vp 1 2", "v", "f", "  v 1 2 3  "]),
  ])());
  return bytes(out.join(of(["\n", "\r\n"])) + of(["", "\n"]));
}
test("the same model as before, whatever the file", async () => {
  let tris = 0, batches = 0; const plain = (x) => { for (const b of x.batches) b.data.forEach((v, i) => { if (v !== v) b.data[i] = 1e30; }); return x; }; // a number that is none has many forms in its bits
  const same = async (b, name) => { for (const groups of [false, true]) { const x = plain(await m.parseObj(b, groups, on())), y = plain(old.parseObj(new TextDecoder().decode(b), undefined, groups)); assert.deepEqual(x, y, `${name}, ${groups}`); tris += x.tris; batches += x.batches.length; } };
  for (let seed = 1; seed <= 300; seed++) { const b = odd(seed); await same(b, `file ${seed}`); for (let i = seed * 7 % 13; i < b.length; i += 53) b[i] = [32, 10, 47, 45, 49, 46][(i + seed) % 6]; await same(b, `spoiled file ${seed}`); }
  assert.ok(tris > 50_000 && batches > 1500, `${tris} triangles in ${batches} batches`); await same(bytes(grid(60)), "a grid without normals"); await same(bytes(""), "nothing");
  const fan = ["v 0 0 0"]; for (let i = 0; i <= 200; i++) fan.push(`v ${[Math.cos(i / 40), Math.sin(i / 40), 0.3 * Math.sin(i)].map((n) => n.toFixed(5)).join(" ")}`); for (let i = 2; i <= 201; i++) fan.push(`f 1 ${i} ${i + 1}`); await same(bytes(fan.join("\n")), "one point of 200 triangles");
});
test("a number of many digits is the one JavaScript reads", async () => { // breaks if it is rounded twice: halfway between two 32-bit numbers the wrong one comes out, 1e-7 off
  let seed = 1; const r = () => (seed = seed * 48271 % 0x7fffffff) / 0x7fffffff, half = (v) => { const a = Float32Array.of(v), n = new Uint32Array(a.buffer); n[0]++; return (Math.fround(v) + a[0]) / 2; };
  const texts = Array.from({ length: 6000 }, (_, i) => [() => `${half(r() * 9 + 0.01)}`, () => (r() * 9).toFixed(15 + i % 4), () => `${r() * 900}`, () => `-${half(r())}`, () => `${half(r() * 90)}000`][i % 5]()); texts[0] = "1.0000002980232239";
  const { batches: [{ data }] } = await m.parseObj(bytes([...Array.from({ length: 2000 }, (_, i) => `v ${texts.slice(i * 3, i * 3 + 3).join(" ")}`), ...Array.from({ length: 666 }, (_, i) => `f ${i * 3 + 1} ${i * 3 + 2} ${i * 3 + 3}`)].join("\n")), false, on());
  for (let i = 0; i < data.length / 8; i++) for (let k = 0; k < 3; k++) assert.equal(data[i * 8 + k], Math.fround(Number(texts[i * 3 + k])), texts[i * 3 + k]);
  assert.ok(data.length === 666 * 24);
});
test("stops with the signal and at its time limit", async () => {
  const file = bytes(grid(500)), stop = new AbortController();
  const p = m.parseObj(file, false, stop.signal);
  stop.abort();
  await assert.rejects(p, { kind: "error", message: "cancelled" });
  await assert.rejects(m.parseObj(file, false, on(), 1), { message: "mesh too large" });
});
test("the page gets a turn", async () => {
  let turns = 0; const t = setInterval(() => turns++, 1);
  await m.parseObj(bytes(grid(500)), false, on());
  clearInterval(t);
  assert.ok(turns > 3, `${turns} turns`);
});
test("a long name that many groups share is kept once, and holds the page up no longer than any other", async () => { // breaks if a name is copied for each group: 1 GB and 7 seconds in one piece
  const file = bytes(["v 0 0 0", "v 1 0 0", "v 0 1 0", `usemtl ${"m".repeat(200_000)}`, ...Array.from({ length: 6000 }, (_, i) => `g g${i}`), "f 1 2 3"].join("\n"));
  const from = performance.now(), { batches } = await m.parseObj(file, true, on()), ms = performance.now() - from; assert.ok(ms < 500, `${ms} ms`);
  assert.deepEqual(batches.map((b) => [b.material.length, b.group, b.count]), [[200_000, "g5999", 3]]);
});
test("a picture that gets lost is asked for once more; when it is still missing, the next view asks again", async (t) => { // breaks if clothes stay plain until the page is loaded again
  const files = { mani: `{"obj":"object","mtl":"matlib"}`, object: "v 0 0 0\nv 1 0 0\nv 1 1 0\nusemtl a\nf 1 2 3", matlib: "newmtl a\nmap_Kd coat", coat: "png" }, real = globalThis.fetch, asked = []; let bad = 1;
  t.after(() => { globalThis.fetch = real; delete globalThis.createImageBitmap; }); globalThis.createImageBitmap = async () => ({});
  globalThis.fetch = async (u) => { const n = new URL(u).pathname.slice(1); asked.push(n); if (n === "coat" && bad-- > 0) { if (bad) throw new TypeError("lost"); return new Response("", { status: 503 }); } return new Response(files[n]); };
  const open = () => { const scenes = m.makeScenes({ signal: new AbortController().signal }, () => assert.fail("nothing to build")); return async () => (await scenes("mani", false).scene).images.size; };
  assert.equal(await open()(), 1); assert.equal(asked.filter((n) => n === "coat").length, 2);
  bad = 2; const view = open(); assert.equal(await view(), 0, "drawn plain"); assert.equal(await view(), 1, "the next view"); const n = asked.length; assert.equal(await view(), 1); assert.equal(asked.length, n, "whole: shared, nothing is asked");
});
