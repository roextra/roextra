// What Rust does for the 3D engine, beside the TypeScript it took the place of (./old): the same input must give the same output, to the last bit where nothing else is said.
// Breaks if: a port rounds, orders or leaves out anything else than the old code did, takes a broken input for a good one, or goes on in a memory it broke.
// The shapes are made up. Real avatars were compared by hand; the pull requests say which.
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import zlib from "node:zlib";
import { wasm } from "../../build/rust.mjs";
import { loadPage } from "./frame.mjs";

const NEW = "./features/avatar/editor/engine", OLD = "../test/avatar-editor/old";
const E = await loadPage(`export * from "${NEW}/makeup"; export * from "${NEW}/paint"; export { dress } from "${NEW}/wrap"; export * from "${NEW}/rbxm"; export * from "${NEW}/clip"; export { readMesh } from "${NEW}/mesh"; export { bake } from "${NEW}/bake"; export { MOLDS } from "${NEW}/mold"; export { mold } from "${NEW}/heads"; export * from "${NEW}/draco"; export { run } from "${NEW}/rust";`), O = await loadPage(`export * from "${OLD}/makeup"; export * from "${OLD}/paint"; export { dress } from "${OLD}/wrap"; export * from "${OLD}/rbxm"; export * from "${OLD}/clip"; export { readMesh } from "${OLD}/mesh"; export { bake } from "${OLD}/bake"; export { mold } from "${OLD}/mold";`);
/** The same numbers in every run. */
const dice = (seed) => () => { seed = Math.imul(seed ^ seed >>> 15, 0x2c1b3c6d) + 0x9e3779b9 | 0; const x = Math.imul(seed ^ seed >>> 12, 0x297a2d39); return ((x ^ x >>> 15) >>> 0) / 2 ** 32; };
const ID = [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1], turned = (r) => { const a = r() * 6, c = Math.cos(a), s = Math.sin(a); return [r() / 50, r() / 50, r() / 50, c, 0, s, 0, 1 + r() / 9, 0, -s, 0, c]; };
/** A ball of `across` by `down` fields, uneven by `rough`. Its picture is laid round it once, so it has a seam. */
function ball(r, across, down, size, rough = 0) {
  const pos = [], nor = [], uv = [], idx = [];
  for (let j = 0; j <= down; j++) for (let i = 0; i <= across; i++) { const a = i / across * 2 * Math.PI, b = j / down * Math.PI, n = [Math.sin(b) * Math.cos(a), Math.cos(b), Math.sin(b) * Math.sin(a)], k = size * (1 + (i % across ? rough * (r() - 0.5) : 0)); pos.push(...n.map((v) => v * k)); nor.push(...n); uv.push(i / across, j / down); }
  for (let j = 0; j < down; j++) for (let i = 0; i < across; i++) { const a = j * (across + 1) + i, b = a + across + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  return { pos: Float32Array.from(pos), nor: Float32Array.from(nor), uv: Float32Array.from(uv), idx: Uint32Array.from(idx), tan: null, col: null, bones: [], joint: null, weight: null, facs: null };
}

test("makeup lies on a head where it did", () => {
  let near = 0, kept = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const r = dice(seed), head = ball(r, 24, 20, 0.6, 0.1), cage = ball(r, 14, 12, 0.6 + seed / 200, 0.05), at = seed % 3 ? turned(r) : ID, cageAt = seed % 4 ? at : turned(r), by = E.beside(head, at, cage, cageAt);
    assert.deepEqual(by, O.beside(head, at, cage, cageAt)); for (let i = 0; i < by.length; i += 6) if (by[i] >= 0) near++;
    const only = { ...cage, uv: cage.uv.filter((_, i) => (i >> 1) % 7 < 6) };
    for (const [o, lo, hi] of [[null, null, null], [only, null, null], [cage, [0.2, 0.1], [0.7, 0.9]], [only, [0.5], []]]) { const a = E.makeup(head, by, cage, o, lo, hi), b = O.makeup(head, by, cage, o, lo, hi); assert.deepEqual([a.uv, a.idx], [b.uv, b.idx]); kept += a.idx.length; assert.equal(a.pos, head.pos); }
  }
  assert.ok(near > 2000 && kept > 20000, `the shapes try it out: ${near} points, ${kept} corners`);
});
test("a cage with endless places holds no makeup, and one that is too large is refused", () => {
  const r = dice(5), head = ball(r, 8, 6, 0.6), cage = ball(r, 8, 6, 0.6); for (const at of [ID.with(3, Infinity), ID.with(0, NaN), ID.with(7, 1e300)]) assert.deepEqual(E.beside(head, ID, cage, at), O.beside(head, ID, cage, at), `${at}`);
  assert.throws(() => E.beside({ ...head, pos: new Float32Array(3e6) }, ID, { ...cage, idx: new Uint32Array(3e4) }, ID), /too much/);
  // 16,384 triangles across 64^3 cells would wrap a 32-bit entry count to 0
  const big = { ...cage, pos: Float32Array.of(0, 0, 0, 15.1, 15.1, 15.1, 15.1, 0, 15.1), idx: Uint32Array.from({ length: 16384 * 3 }, (_, i) => i % 3) };
  const one = { ...head, pos: Float32Array.of(0, 0, 0), nor: Float32Array.of(0, 0, 1), uv: Float32Array.of(0, 0), idx: Uint32Array.of(0, 0, 0) };
  assert.deepEqual(E.beside(one, ID, big, ID), O.beside(one, ID, big, ID));
});
test("after work that broke off in the middle the next one is right again", () => {
  const r = dice(6), head = ball(r, 8, 6, 0.6), cage = ball(r, 8, 6, 0.62), good = O.beside(head, ID, cage, ID);
  assert.throws(() => E.beside(head, ID, { ...cage, idx: Uint32Array.of(0, 1, 1e6) }, ID), WebAssembly.RuntimeError); assert.deepEqual(E.beside(head, ID, cage, ID), good);
});

test("meshes are put together as they were", () => {
  const names = new Map([["Root", 0], ["Arm", 4], ["Leg", 9]]);
  for (let seed = 1; seed <= 24; seed++) {
    const r = dice(seed), all = Array.from({ length: 1 + seed % 4 }, (_, i) => {
      const m = ball(r, 7 + i, 5 + seed % 5, 0.4 + r(), 0.2), n = m.pos.length / 3, has = (k) => (seed + i) % k > 0; m.nor.fill(0, 6, 9);
      if (has(3)) m.tan = Int8Array.from({ length: n * 4 }, (_, k) => k < 8 ? 0 : r() * 255 - 128);
      if (has(4)) Object.assign(m, { joint: Uint16Array.from({ length: n * 4 }, () => r() * 4), weight: Uint8Array.from({ length: n * 4 }, () => r() * 256), bones: has(5) ? ["Leg", "Tail", "Arm"].map((name) => ({ name, up: -1, at: ID })) : [] });
      return { mesh: m, to: turned(r).map((v, k) => k > 2 && k < 6 && seed % 2 ? -v * 1.3 : v), bone: i * 7, uv: [r(), r(), r(), r()], area: i };
    });
    assert.deepEqual(E.bake("a", all, names), O.bake("a", all, names), `${seed}`);
  }
});

test("a head that can move takes the shape of a classic one as it did", () => {
  const joined = (...all) => { let n = 0; const out = { ...all[0], pos: [], nor: [], uv: [], idx: [] }; for (const m of all) { for (const k of ["pos", "nor", "uv"]) out[k].push(...m[k]); out.idx.push(...m.idx.map((i) => i + n)); n += m.pos.length / 3; } return { ...out, pos: Float32Array.from(out.pos), nor: Float32Array.from(out.nor), uv: Float32Array.from(out.uv), idx: Uint32Array.from(out.idx) }; };
  let faces = 0, moves = 0;
  for (const [n, name] of Object.keys(E.MOLDS).entries()) {
    const r = dice(n + 1), eyes = ball(r, 8, 6, 0.1), many = n % 3 ? 4 : 51, facs = { bones: Array.from({ length: many }, (_, i) => `f${i}`), controls: ["A", "B", "C"] }; eyes.pos.forEach((v, i) => { eyes.pos[i] = v + [0.15, 0.1, -0.45 - n / 400][i % 3]; });
    const head = joined(ball(r, 20, 18, 0.55, 0.06), eyes), points = head.pos.length / 3, at = n % 4 ? [0.01, 0, -0.01, 1.05, 0, 0, 0, 0.97, 0, 0, 0, 1.02] : ID;
    facs.poses = [[0], [1], [2], [0, 2], [0, 1, 2]].map((of, i) => ({ of, by: Float32Array.from({ length: many * 6 }, (_, k) => r() < 0.7 || i === 4 && n % 2 ? 0 : (r() - 0.5) * (k % 6 < 3 ? 0.2 : 40)) }));
    // a bone without a part of the face, and one of the face the mesh doesn't have
    Object.assign(head, { facs, bones: [{ name: "Head", up: -1, at: ID }, ...Array.from({ length: many - 1 }, (_, i) => ({ name: `f${i}`, up: 0, at: [(r() - 0.5) / 2, (r() - 0.5) / 2, -0.4, ...ID.slice(3)] }))], joint: Uint16Array.from({ length: points * 4 }, () => r() * many), weight: Uint8Array.from({ length: points * 4 }, (_, i) => i % 4 > 2 ? 0 : r() * 120) });
    if (n % 2) head.tan = Int8Array.from({ length: points * 4 }, () => r() * 255 - 128); if (n % 5 === 0) head.col = Uint8Array.from({ length: points * 4 }, () => r() * 256);
    const plain = ball(r, 22, 16, 0.57), goal = ball(r, 14, 11, 0.6, 0.03), of = [head, at, plain, goal, n % 2 ? at : ID, name, (c) => ({ A: 0.8, B: 0, C: 0.3 })[c]], a = E.mold(...of), b = O.mold(...of);
    assert.deepEqual(a, b, name); faces += a.pos.length / 3; moves += a.facs.poses.filter((p) => p.by.some((v) => v)).length;
    assert.equal(E.mold({ ...head, facs: null }, ...of.slice(1)).facs, null, "one that can't move stays as it is");
  }
  assert.ok(faces > 10_000 && moves > 90, `${faces} points, ${moves} moves`);
  const m = ball(dice(1), 8, 6, 0.6), bad = { ...m, joint: new Uint16Array(m.pos.length), weight: new Uint8Array(m.pos.length), facs: { bones: [], controls: [], poses: [] }, pos: m.pos.with(4, NaN) }; assert.throws(() => E.mold(bad, ID, m, m, ID, "Roll"), /endless/);
  for (const [at, to] of [[ID.with(4, NaN), ID], [ID, ID.with(0, Infinity)], [ID.with(11, 3e38 * 9), ID]]) assert.throws(() => E.mold({ ...bad, pos: m.pos }, at, m, m, to, "Roll"), /endless/);
  const long = { ...bad, pos: m.pos.map((v, i) => i < 9 ? [-9, -9, 0, 9, 9, 0, -9, 9, 0][i] : v), idx: Uint32Array.from({ length: 6000 }, (_, i) => i % 3) }; assert.throws(() => E.mold(long, ID, m, m, ID, "Roll"), /too much/);
});

test("clothes and skin are painted as they were, but for one step of a colour", () => {
  /** Dots in small fields: see-through, half and full ones. */
  const picture = (r, w, h) => { const data = new Uint8ClampedArray(w * h * 4), alphas = Array.from({ length: 63 }, () => [0, 255, 255, Math.floor(r() * 256)][Math.floor(r() * 4)]); for (let i = 0; i < w * h; i++) data.set([r() * 256, i % 251, 200, alphas[((i % w >> 3) + (Math.floor(i / w) >> 3) * 7) % 63]], i * 4); return { w, h, data }; };
  /** Triangles anywhere in a picture, a little beyond it too; one of them has no area. */
  const flat = (r, n) => { const uv = Float32Array.from({ length: n * 6 }, () => r() * 1.2 - 0.1); uv.copyWithin(2, 0, 4); return { uv, idx: Uint32Array.from({ length: n * 3 }, (_, i) => i) }; };
  /** A crooked grid over `w` by `h` dots. */
  const cloth = (r, w, h) => { const m = ball(r, 6, 5, 1); m.uv.forEach((v, i) => { m.pos[(i >> 1) * 3 + i % 2] = (v + r() / 20) * (i % 2 ? h : w); }); return m; };
  let all = 0, off = 0;
  for (let seed = 1; seed <= 16; seed++) {
    const r = dice(seed), k = 1 + seed % 2, [w, h] = seed % 4 ? [40 + seed, 90 - seed] : [seed % 8 ? 2400 : 300, 40], shirt = picture(r, w, h), skin = picture(r, 150, 130), tee = picture(r, 128, 64), a = flat(r, 9), b = flat(r, 7);
    const c = E.canvas(100, 80, k), d = O.canvas(100, 80, k), parts = [[[0, 0, 60, 80], cloth(r, 60, 80)], [[60, 10, 40, 50], cloth(r, 45, 45)]];
    E.lay(c, shirt, parts); for (const [area, m] of parts) O.lay(d, area, m, shirt);
    for (const [area, m] of [[[0, 0, 60, 80], a], [[60, 10, 40, 50], b]]) assert.equal(E.over(c, area, m, skin), O.over(d, area, m, skin));
    E.sheet(c, [5, 6, 30, 25], tee, seed % 3 > 0); O.sheet(d, [5, 6, 30, 25], tee, seed % 3 > 0);
    const x = E.finish(), y = d.data; assert.equal(x.length, y.length); assert.ok(y.some((v, i) => i % 4 === 3 && v > 0 && v < 255));
    for (let i = 0; i < y.length; i++) { all++; const by = Math.abs(x[i] - y[i]); if (by) off++; assert.ok(by <= 1, `run ${seed}, dot ${i >> 2}: ${x[i]} for ${y[i]}`); }
  }
  assert.ok(off < all / 500, `${off} of ${all} are one step off`);
});
test("a place beyond the edge of a picture takes the dot at the edge, and one that is no number breaks nothing", () => {
  const p = { w: 6, h: 6, data: new Uint8ClampedArray(144).fill(255) }, idx = Uint32Array.of(0, 1, 2, 0, 2, 3), pos = Float32Array.of(0, 0, 0, 9, 0, 0, 9, 9, 0, 0, 9, 0);
  for (const uv of [[-5, -5, -4, -5, -4, -4, -5, -4], [4, 4, 5, 4, 5, 5, 4, 5], [0, 0, .1, 0, .1, .1, 0, .1], [1, 1, 1, .9, .9, .9, .9, 1], [NaN, 0, 1, 0, 1, 1, 0, 1], [0, 0, Infinity, 0, 1, 1, 0, 1]]) for (const k of [1, 2]) {
    const c = E.canvas(9, 9, k), m = { pos, uv: Float32Array.from(uv), idx };
    if (!uv.every(Number.isFinite)) E.sheet(c, [0, 0, 9, 9], p);
    E.lay(c, p, [[[0, 0, 9, 9], m]]); assert.equal(E.over(c, [0, 0, 9, 9], m, p), true);
    assert.ok(E.finish().every((v) => v === 255), `${uv}`);
  }
  const each = { w: 6, h: 6, data: Uint8ClampedArray.from({ length: 144 }, (_, i) => i % 4 === 3 ? 255 : i * 29 % 256) }; // every dot another colour: the wrong edge would show
  for (const [uv, dot] of [[[-5, -5, -4, -5, -4, -4, -5, -4], 0], [[4, 4, 5, 4, 5, 5, 4, 5], 35], [[4, -5, 5, -5, 5, -4, 4, -4], 5]]) for (const k of [1, 2]) {
    const c = E.canvas(9, 9, k); E.lay(c, each, [[[0, 0, 9, 9], { pos, uv: Float32Array.from(uv), idx }]]); assert.ok(E.finish().every((v, i) => v === each.data[dot * 4 + i % 4]), `${uv}, dot ${dot}`);
  }
});
test("a picture on triangles that lie on each other too often is left out", () => {
  const p = { w: 4, h: 4, data: new Uint8ClampedArray(64).fill(255) }, m = (n) => ({ pos: new Float32Array(9), uv: Float32Array.of(0, 0, 1, 0, 0, 1), idx: Uint32Array.from({ length: n * 3 }, (_, i) => i % 3) });
  for (const n of [40, 41]) { const c = E.canvas(20, 20, 1); assert.equal(E.over(c, [0, 0, 20, 20], m(n), p), n === 40); assert.equal(O.over(O.canvas(20, 20, 1), [0, 0, 20, 20], m(n), p), n === 40); assert.equal(E.finish().some(Boolean), n === 40); }
});

/** A body of five balls and clothes over some of them, all made up from `seed`. `lift`: how far a slider was moved. */
function wardrobe(seed, lift = 0) {
  const alien = (...cages) => { for (const m of cages) m.uv.forEach((v, i) => { m.uv[i] = v + 7; }); };
  const r = dice(seed), at = { UpperTorso: [0, 1, 0, 0.8], LowerTorso: [0, 0, 0, 0.7], LeftUpperArm: [-1.2, 1 + lift, 0, 0.45], RightUpperArm: [1.2, 1 + lift, 0, 0.45], Head: [0, 2.2, 0, 0.6] }, names = Object.keys(at), files = new Map(), models = new Map();
  /** Balls for some parts in one mesh. Their places in the picture lie side by side, so a cage has the same for the same part. */
  const balls = (rnd, which, across, down, size, rough = 0) => {
    const all = which.map((n) => ball(rnd, across, down, at[n][3] * size(n), rough)), m = { ...all[0], bones: [...names].reverse().map((name) => ({ name, up: -1, at: ID })), joint: [], weight: [] }; for (const k of ["pos", "nor", "uv", "idx"]) m[k] = []; let from = 0;
    all.forEach((b, i) => { const [x, y, z] = at[which[i]], own = 4 - names.indexOf(which[i]); b.pos.forEach((v, j) => m.pos.push(v + [x, y - (y > 0.5 && x ? lift : 0), z][j % 3])); m.nor.push(...b.nor); b.uv.forEach((v, j) => m.uv.push(j % 2 ? v : (v + names.indexOf(which[i])) / 5)); b.idx.forEach((v) => m.idx.push(v + from)); from += b.pos.length / 3; for (let j = 0; j < b.pos.length / 3; j++) { const w = Math.floor(rnd() * 200); m.joint.push(own, (own + 1) % 5, 0, 0); m.weight.push(255 - w, w, 0, 0); } });
    return { ...m, pos: Float32Array.from(m.pos), nor: Float32Array.from(m.nor), uv: Float32Array.from(m.uv), idx: Uint32Array.from(m.idx), joint: Uint16Array.from(m.joint), weight: Uint8Array.from(m.weight), tan: Int8Array.from({ length: m.pos.length / 3 * 4 }, () => rnd() * 254 - 127) };
  };
  const cf = (n) => [at[n][0], at[n][1], at[n][2], 1, 0, 0, 0, 1, 0, 0, 0, 1], part = (name, i) => { const s = at[name][3], u = (m) => { m.uv.forEach((v, j) => { if (!(j % 2)) m.uv[j] = (v + i) / 5; }); return m; }; files.set(100 + i, { ...ball(r, 14, 10, s, 0.05), bones: [] }); files.set(200 + i, u(ball(dice(i), 12, 9, s * 1.02))); return [name, { name, of: 0, mesh: 100 + i, fit: ID, cf: cf(name), size: [1, 1, 1], stretch: [1, 1, 1], points: new Map([[`${name}At`, ID]]), cage: { mesh: 200 + i, origin: ID } }]; };
  const parts = new Map(names.map(part)), body = { type: "R15", parts, joints: names.slice(1).map((child) => ({ child, up: "UpperTorso", c0: ID, c1: ID })), hip: 1, scale: () => [1, 1, 1] };
  /** `mine`: whether it has weights. `spoil`: breaks its cages and its mesh. */
  const item = (id, over, thick, { mine = true, auto = 0, spoil = null, holes = false } = {}) => {
    const cage = balls(dice(id), names, 12, 9, () => 1), outer = balls(dice(id), names, 12, 9, (n) => over.includes(n) ? 1 + thick : 1), mesh = balls(dice(id), over, 18, 14, () => 1 + thick * 0.9, 0.03); spoil?.(cage, outer, mesh);
    mesh.idx = mesh.idx.filter((_, i) => i % 1512 < 1101 + id * 6); if (!mine) mesh.weight.fill(0); // open at the bottom
    if (id % 2) mesh.tan = null; files.set(id * 10, mesh); files.set(id * 10 + 1, cage); files.set(id * 10 + 2, outer);
    const inst = (cls, props, up, kids = []) => { const i = { cls, name: cls, props: new Map(Object.entries(props)), kids, up }; up?.kids.push(i); return i; }, holder = inst("MeshPart", { MeshId: `rbxassetid://${id * 10}`, Size: [1.02, 1, 0.98], InitialSize: [1, 1, 1] }, null); inst("WrapLayer", { ReferenceMeshId: `rbxassetid://${id * 10 + 1}`, CageMeshId: `rbxassetid://${id * 10 + 2}`, AutoSkin: auto, Order: id }, holder); const hook = inst("Attachment", {}, holder); hook.name = `${over[0]}At`; if (holes) inst("SurfaceAppearance", { AlphaMode: 1 }, holder);
    models.set(id, [holder]); return { id, meta: null };
  };
  const worn = [item(31, ["UpperTorso", "LeftUpperArm", "RightUpperArm"], 0.1), item(32, ["LowerTorso", "UpperTorso"], 0.16, { mine: false }), item(33, ["Head"], 0.2, { auto: 2, holes: seed % 2 > 0 }), item(34, ["Head"], 0.1, { spoil: alien }), item(35, ["UpperTorso", "LeftUpperArm"], 0.3, { auto: 2 })].slice(seed % 3 ? 0 : 1, seed % 2 ? 5 : 4), lost = [];
  return { item, worn, body, lost, kit: { model: async (id) => models.get(id), mesh: async (ref) => files.get(ref), now() {} }, names: new Map(names.map((n, i) => [n, i])), miss: (id) => lost.push(id) };
}
test("layered clothes lie where they did, and hide the same", async () => {
  let hidden = 0, corners = 0;
  for (const [seed, exact] of [[1, false], [2, false], [3, false], [4, true]]) {
    const a = wardrobe(seed), b = wardrobe(seed); // each keeps what it knows of its meshes
    for (const lift of [0, 0.05, 0.1, 0]) {
      for (const w of [a, b]) { const moved = wardrobe(seed, lift); w.body.parts.forEach((p, n) => { p.cf = moved.body.parts.get(n).cf; }); }
      const x = await E.dress(a.worn, a.body, a.kit, a.names, a.miss, exact), y = await O.dress(b.worn, b.body, b.kit, b.names, b.miss, exact);
      assert.ok(y.pieces.length > 1); assert.deepEqual(x.pieces.map((p) => [p.id, p.onHead, p.geo]), y.pieces.map((p) => [p.id, p.onHead, p.geo]), `run ${seed}, ${lift}`); assert.deepEqual(x.skin, y.skin); assert.deepEqual(a.lost, b.lost); assert.ok(a.lost.includes(34));
      for (const [n, m] of y.skin) { corners += a.body.parts.size && 14 * 10 * 6; hidden += 14 * 10 * 6 - m.idx.length; }
    }
  }
  assert.ok(hidden > corners / 5 && hidden < corners, `${hidden} of ${corners} corners are hidden`);
});
test("clothes with broken cages are left out, the others stay", async () => {
  const set = (k, i, v) => (...m) => { m[k].pos[i] = v; }, spoils = [...[0, 1, 2].flatMap((k) => [NaN, Infinity, 1e30, 99].map((v) => set(k, 7, v))), (a) => a.uv.fill(NaN), (a, b) => { a.uv.fill(0); b.uv.fill(0); }, (a, b) => { b.pos.set(a.pos); }, (a, b) => { a.pos.fill(0); b.pos.fill(0); }];
  const [a, b] = [wardrobe(1), wardrobe(1)].map((w) => { w.worn = [w.worn[0], ...spoils.map((s, i) => w.item(40 + i, ["Head"], 0.1, { spoil: s }))]; return w; });
  const x = await E.dress(a.worn, a.body, a.kit, a.names, a.miss, false), y = await O.dress(b.worn, b.body, b.kit, b.names, b.miss, false);
  assert.deepEqual(a.lost, b.lost); assert.deepEqual(x.pieces.map((p) => p.geo), y.pieces.map((p) => p.geo)); assert.ok(a.lost.length > 8 && a.lost.length < spoils.length, `${a.lost}`);
});

// ── files ──
const cat = (...p) => new Uint8Array(Buffer.concat(p.flat(9).map((x) => typeof x === "string" ? Buffer.from(x) : typeof x === "number" ? Buffer.from([x]) : Buffer.from(x.buffer, x.byteOffset, x.byteLength)))), u32 = (...v) => Uint32Array.from(v), f32 = (...v) => Float32Array.from(v), word = (w) => { const b = cat(w); return [u32(b.length), b]; };
/** Numbers as the binary format has them: the first bytes of all, then the second ones; whole numbers with their sign last, floats too. */
const wide = (v) => { const out = new Uint8Array(v.length * 4); v.forEach((x, i) => { for (let k = 0; k < 4; k++) out[k * v.length + i] = x >>> 24 - 8 * k; }); return out; }, ints = (v) => wide(v.map((x) => x << 1 ^ x >> 31)), reals = (v) => wide([...new Uint32Array(f32(...v).buffer)].map((x) => x << 1 | x >>> 31)), refs = (v) => ints(v.map((x, i) => x - (v[i - 1] ?? 0)));
/** The simplest LZ4 block that also has copies, some of which run into themselves. */
function lz4(b) {
  const out = [], seen = new Map(), more = (n) => { for (n -= 15; n >= 255; n -= 255) out.push(255); out.push(n); }; let from = 0, i = 0;
  const part = (n, back = 0) => { const plain = i - from; out.push(Math.min(plain, 15) << 4 | (n ? Math.min(n - 4, 15) : 0)); if (plain > 14) more(plain); out.push(...b.subarray(from, i)); if (n) { out.push(back & 255, back >> 8); if (n > 18) more(n - 4); } };
  while (i + 4 <= b.length) { const key = b.subarray(i, i + 4).join(), at = seen.get(key); seen.set(key, i); let n = 0; if (at !== undefined && i - at < 65536) while (i + n < b.length && b[at + n] === b[i + n]) n++; if (n < 4) { i++; continue; } part(n, i - at); from = i += n; }
  i = b.length; part(0); return Uint8Array.from(out);
}
const PACK = [null, lz4, ...[-5, 3, 19].map((level) => (b) => new Uint8Array(zlib.zstdCompressSync(b, { params: { [zlib.constants.ZSTD_c_compressionLevel]: level } })))];
const file = (chunks, pack = () => null) => cat("<roblox!", new Uint8Array(24), chunks.map(([name, ...p]) => { const b = cat(p), by = pack(name), q = by && b.length ? by(b) : null; return [name, u32(q?.length ?? 0, b.length, 0), q ?? b]; }), "END\0", u32(0, 0, 0));
/** Objects of a few classes with every kind of value there is. */
function things(r) {
  const some = (n, f) => Array.from({ length: n }, (_, i) => f(i)), real = () => r() < 0.1 ? 0 : (r() - 0.5) * 10 ** Math.floor(r() * 9 - 4), whole = () => Math.floor((r() - 0.5) * 2 ** 32), text = () => ["", "Größe", "a", "\0b", "\ufeffHat", "x".repeat(r() * 40)][Math.floor(r() * 6)], shared = some(3, () => some(r() * 30, () => r() * 256)), TURN = [2, 3, 5, 6, 7, 9, 10, 12, 13, 14, 16, 17, 20, 21, 23, 24, 25, 27, 28, 30, 31, 32, 34, 35];
  const sizes = [Math.ceil(r() * 9), 0, Math.ceil(r() * 40)], total = sizes[0] + sizes[2], many = (n, k, f = reals) => some(k, () => f(some(n, real))), cframes = (n) => [some(n, () => r() < 0.5 ? TURN[Math.floor(r() * 24)] : [0, f32(...some(9, real))]), many(n, 3)];
  const kinds = { 1: (n) => some(n, () => word(text())), 2: (n) => some(n, () => r() * 3), 3: (n) => ints(some(n, whole)), 4: (n) => reals(some(n, real)), 5: (n) => Float64Array.from(some(n, real)), 6: (n) => [reals(some(n, real)), ints(some(n, whole))], 11: (n) => wide(some(n, whole)), 12: (n) => many(n, 3), 13: (n) => many(n, 2), 14: (n) => many(n, 3), 16: cframes, 18: (n) => wide(some(n, whole)), 19: (n) => refs(some(n, () => Math.floor(r() * (total + 2)) - 1)),
    21: (n) => some(n, () => { const k = Math.floor(r() * 4); return [u32(k), f32(...some(k * 3, real))]; }), 22: (n) => some(n, () => { const k = Math.floor(r() * 4); return [u32(k), f32(...some(k * 5, real))]; }), 23: (n) => f32(...some(n * 2, real)), 24: (n) => many(n, 4), 26: (n) => some(n * 3, () => r() * 256), 27: (n) => some(n * 8, () => r() * 256), 28: (n) => wide(some(n, () => r() * 4)), 30: (n) => [16, cframes(n), 2, some(n, () => r() * 2)], 34: (n) => { const from = some(n, () => Math.floor(r() * 3)); return [ints(from), u32(n), some(n, () => word(text())), u32(0)]; }, 99: () => [1, 2, 3] };
  let made = 0; const names = ["Size", "size", "TextureContent", "TextureId", "ValuesAndTimes", "Name", "Tags", "Größe"], props = sizes.flatMap((n, g) => some(9, () => { const kind = Object.keys(kinds)[Math.floor(r() * 23)]; return ["PROP", u32(g), word(names[Math.floor(r() * names.length)]), Number(kind), kinds[kind](n)]; }));
  const order = some(total, (i) => i).sort(() => r() - 0.5);
  return [["META", u32(0)], ["SSTR", u32(1, shared.length), shared.map((b) => [new Uint8Array(16), u32(b.length), b])], ...sizes.map((n, g) => ["INST", u32(g), word(["Part", "Hat", "Größe"][g]), 0, u32(n), refs(some(n, () => made++))]), ...props, ["PRNT", 0, u32(total), refs(order), refs(order.map((i) => i && r() < 0.9 ? Math.floor(r() * i) : -1))]];
}
/** What a reader gives, or that it refuses the file. */
const tried = (f) => { try { return f(); } catch (e) { assert.match(e.message, /^Broken/); return "refused"; } };
/** Not one of 120 files made of the parts `p` with wrong bytes may be read in another way than before. */
function spoiled(r, p, look) {
  let refused = 0;
  for (let i = 0; i < 120; i++) { const broken = p.map(([name, ...q]) => [name, cat(q)]), at = broken[Math.floor(r() * p.length)]; if (r() < 0.2) at[1] = at[1].subarray(0, r() * at[1].length); else for (let k = r() * 3; k > 0; k--) at[1][Math.floor(r() * Math.min(at[1].length, r() < 0.5 ? 20 : 1e9))] = [0, 1, 255, r() * 256][Math.floor(r() * 4)]; const [x, y] = look(file(broken)); assert.deepEqual(x, y); refused += x === "refused"; }
  assert.ok(refused > 9 && refused < 111, `${refused} of 120 are refused`);
}
test("a model file is read as it was, however it is packed, and a broken one is refused", () => {
  for (let seed = 1; seed <= 30; seed++) { const r = dice(seed), p = things(r), b = file(p, () => PACK[seed % PACK.length]); assert.deepEqual(E.readModel(b), O.readModel(b), `run ${seed}`); if (seed % 10 === 0) spoiled(r, p, (b) => [tried(() => E.readModel(b)), tried(() => O.readModel(b))]); }
  const long = dice(7), text = Array.from({ length: 3000 }, () => "abcdefgh"[Math.floor(long() * long() * 8)].repeat(long() * 5)).join(""), chunk = [["INST", u32(0), word(text), 0, u32(1), refs([0])], ["PRNT", 0, u32(1), refs([0]), refs([-1])]]; for (const by of PACK) assert.equal(E.readModel(file(chunk, () => by))[0].cls, text);
});

/** An object: its class, its name, its values as [kind in a binary file, value], and what hangs on it. */
const thing = (cls, name, own = {}, kids = []) => ({ cls, own: { Name: [1, name], ...own }, kids }), flat = (t, up = -1, out = []) => { const at = out.push([t, up]) - 1; for (const k of t.kids) flat(k, at, out); return out; };
const asFile = (t) => { const all = flat(t), kinds = { 1: (v) => word(v), 4: (v) => reals([v]), 5: (v) => Float64Array.of(v), 16: (v) => [0, f32(...v.slice(3)), v.slice(0, 3).map((x) => reals([x]))], 18: (v) => wide([v]) }; return [...all.flatMap(([{ cls, own }], i) => [["INST", u32(i), word(cls), 0, u32(1), refs([i])], ...Object.entries(own).map(([k, [kind, v]]) => ["PROP", u32(i), word(k), kind, kinds[kind](v)])]), ["PRNT", 0, u32(all.length), refs(all.map((_, i) => i)), refs(all.map((a) => a[1]))]]; };
const asXml = (t) => { const spot = ["X", "Y", "Z", "R00", "R01", "R02", "R10", "R11", "R12", "R20", "R21", "R22"], value = { 1: (k, v) => typeof v === "string" ? `<string name="${k}">${v}</string>` : `<BinaryString name="${k}">${Buffer.from(v).toString("base64")}</BinaryString>`, 4: (k, v) => `<float name="${k}">${v}</float>`, 5: (k, v) => `<double name="${k}">${v}</double>`, 16: (k, v) => `<CoordinateFrame name="${k}">${v.map((x, i) => `<${spot[i]}>${x}</${spot[i]}>`).join("")}</CoordinateFrame>`, 18: (k, v) => `<token name="${k}">${v}</token>` }, one = ({ cls, own, kids }) => `<Item class="${cls}"><Properties>${Object.entries(own).map(([k, [kind, v]]) => value[kind](k, v)).join("")}</Properties>${kids.map(one).join("")}</Item>`; return cat(`<roblox version="4">${one(t)}</roblox>`); };
/** A movement of `long` seconds, of keyframes or of curves. */
function movement(r, long, curved) {
  const some = (n, f) => Array.from({ length: n }, (_, i) => f(i)), real = (k) => Math.fround((r() - 0.5) * k), names = ["LowerTorso", "Größe", "Head", "LeftHand", "LeftHand"], main = { Priority: [18, Math.floor(r() * 5) * 500], AuthoredHipHeight: [4, real(8)] };
  if (!curved) {
    const ease = () => ({ EasingStyle: [18, Math.floor(r() * 7)], EasingDirection: [18, Math.floor(r() * 3)], Weight: [4, r() < 0.9 ? 1 : 0] }), pose = (n) => thing("Pose", names[n], { ...r() < 0.9 && { CFrame: [16, turned(r).map((v, i) => Math.fround(i < 3 ? v * 40 : v))] }, ...ease() }, n < 4 ? [pose(n + 1)] : []);
    return thing("KeyframeSequence", "Turn", main, some(12, (i) => thing("Keyframe", "Keyframe", { Time: [4, Math.fround(i && Math.floor(r() * 9) / 8 * long)] }, [pose(Math.floor(r() * 3)), thing("Folder", "Face", {}, [thing("NumberPose", ["Smile", "JawDrop"][i % 2], { Value: [5, r()], ...ease() })])])));
  }
  const keys = (width, slopes) => { const n = Math.floor(r() * 5), t = some(n, () => Math.floor(r() * long * 2400)).sort((a, b) => a - b); return { ValuesAndTimes: [1, cat(u32(2, n), t.map(() => [r() * 3, 0, f32(...some(width + (slopes ? 2 : 0), () => real(3)))]), u32(1, n), u32(...t))] }; }, three = () => ["X", "Y", "Z", "Y"].filter(() => r() < 0.8).map((n) => thing("FloatCurve", n, keys(1, r() < 0.7)));
  return thing("CurveAnimation", "Wave", main, [thing("Folder", "FaceControls", {}, ["Smile", "JawDrop", "Smile"].map((n) => thing("FloatCurve", n, keys(1, true)))), thing("Folder", "Root", {}, names.map((n, i) => thing("Folder", n, {}, [thing("Vector3Curve", "Position", {}, three()), i % 2 ? thing("RotationCurve", "Rotation", keys(4, true)) : thing("EulerRotationCurve", "Rotation", { RotationOrder: [18, Math.floor(r() * 7)] }, three())].filter(() => r() < 0.8))))]);
}
test("a movement gives the same tables, from a binary file and from XML, and a broken one is refused", () => {
  let moves = 0; const both = (b, tree) => [tried(() => E.readClip(1, b)), tried(() => O.readClip(1, tree(b)))];
  for (let seed = 1; seed <= 60; seed++) {
    const r = dice(seed), t = movement(r, [0, 1, 3, 25, 200][seed % 5], seed % 2), p = asFile(t);
    for (const [x, y] of [both(file(p), O.readModel), both(asXml(t), E.readModel)]) { assert.deepEqual(x, y, `run ${seed}`); if (x.table?.some((v, i) => i > 6 && v !== x.table[i % (x.names.length * 7)])) moves++; }
    if (seed % 15 < 2) spoiled(r, p, (b) => both(b, O.readModel));
  }
  assert.ok(moves > 40, `${moves} of 120 move`); assert.equal(E.readClip(1, file(asFile(thing("Folder", "None")))), null);
  const emote = file(asFile(thing("Folder", "Emote", {}, [thing("Animation", "Points on"), movement(dice(1), 1, false)]))); assert.equal(E.readClip(1, emote, true), null, "it names another file"); assert.ok(E.readClip(1, emote));
});
test("the fourth part of a packed block counts, also when it has no letter left", () => { // five letters of one bit each, 0 0, 0 0, 1 and none, written by hand; the rest of the chunk follows unpacked
  const head = 2 | 1 << 2 | 5 << 4 | 12 << 14, packed = (last) => (name) => name !== "INST" ? null : (b) => cat(u32(0xfd2fb528), 0x20, b.length, 2 << 1 | 16 << 3, 0, 0, head & 255, head >> 8 & 255, head >> 16, 0x80, 0x10, 1, 0, 1, 0, 1, 0, 4, 4, 3, last, 0, 1 | b.length - 5 << 3, 0, 0, b.subarray(5));
  const open = (M, last) => tried(() => M.readModel(file([["INST", u32(0), word("P"), 0, u32(1), refs([0])], ["PRNT", 0, u32(1), refs([0]), refs([-1])]], packed(last))));
  for (const M of [E, O]) { assert.equal(open(M, 1)[0].cls, "P"); assert.equal(open(M, 0), "refused"); }
});
test("a long value that many objects share is handed over once, and a file that is too large not at all", () => {
  const shared = `<roblox version="4">${`<Item class="FloatCurve"><Properties><SharedString name="ValuesAndTimes">a</SharedString></Properties></Item>`.repeat(300)}<SharedStrings><SharedString md5="a">${Buffer.alloc(65536, 7).toString("base64")}</SharedString></SharedStrings></roblox>`;
  const [words] = E.forRust(new TextEncoder().encode(shared)); assert.ok(words.length > 65536 && words.length < 66000, `${words.length} bytes`);
  const large = new Uint8Array((16 << 20) + 1); large.set(new TextEncoder().encode("<roblox!")); assert.throws(() => E.forRust(large), /too big/);
});

const u16 = (...v) => Uint16Array.from(v);
/** A mesh file of any version. The numbers of a text are written in every way a file may have them. */
function meshFile(r, ver) {
  const some = (n, f) => Array.from({ length: n }, (_, i) => f(i)), whole = (n) => Math.floor(r() * n), of = (l) => l[whole(l.length)], v = Number(ver), n = 4 + whole(20), t = 1 + whole(30), idx = some(t * 3, () => whole(n)), spots = some(n, () => some(8, () => Math.fround(r() * 4 - 2)));
  if (v < 2) {
    const way = (x) => of([`${x}`, `${x}`, x.toFixed(4), x.toExponential(5), x.toExponential(3).toUpperCase(), `${Math.round(x)}.`, `${x}`.replace(/^(-?)0\./, "$1."), of(["nan", "-inf", "1-2", "-0", "1e999", "4e-400", "1.2.3", "00012", "123456789012345", "0.000001234567890123"])]), rows = spots.map((s) => s.map(way));
    return cat(`version ${ver}\r\n${t}\r\n`, idx.map((i) => { const s = rows[i]; return `[${s.slice(0, 3)}][${s.slice(3, 6).join(", ")}][${s.slice(6)},${of([0, 0, 0, "7"])}]`; }).join(""), r() < 0.1 ? "[1,2,3][1,2,3][1,2,3]" : "");
  }
  const size = v < 4 ? of([36, 40]) : 40, tan = r() < 0.7, tint = r() < 0.7, corners = spots.map((s, i) => [f32(...i || r() < 0.9 ? s : [NaN, Infinity, ...s.slice(2)]), some(4, () => tan ? whole(256) : 0), size === 40 ? some(4, () => tint ? whole(256) : 255) : []]), faces = u32(...idx), lods = of([[], [0, t], [0, whole(t + 2), t], [whole(t), whole(t + 3)]]);
  if (v < 4) return cat(`version ${ver}\n`, v < 3 ? [u16(14), size, 12, u32(n, t), 9, 9] : [u16(16), size, 12, u16(4, lods.length), u32(n, t)], corners, faces, v < 3 ? [] : u32(...lods));
  const bones = whole(4), words = ["Root\0", "Größe\0", "\0", "Jaw"], names = cat(words), skin = some(n, () => [some(4, () => whole(28)), some(4, () => whole(3) * 100)]), subsets = some(whole(3), () => [u32(0, 0, whole(n), whole(n + 3), 26), u16(...some(26, () => of([0, 1, 2, 3, 0xffff])))]);
  const joints = some(bones, (i) => [u32(of([0, 5, 13, 14, 400])), u16(i ? whole(i) : 0xffff, 0), f32(0, ...some(12, () => r() * 2 - 1))]), wide = 1 + whole(3), controls = 1 + whole(3), two = whole(3), three = whole(2), poses = controls + two + three;
  const grids = cat(some(6, () => { const [kind, rows, cols] = [of([1, 2]), of([wide, wide, wide + 1, 0]), of([poses, poses, poses + 1])]; return [u16(kind), u32(rows, cols), kind === 2 ? [f32(-r() * 40, r() * 1500), u16(...some(rows * cols, () => whole(65536)))] : f32(...some(rows * cols, () => of([r(), -r(), 2000, NaN])))]; }));
  const bone = cat("Jaw\0".repeat(wide)), control = cat(some(controls, (i) => `Move${i}\0`)), face = cat(u32(bone.length, control.length, grids.length, 0, two * 4, three * 6), bone, control, grids, u16(...some(two * 2 + three * 3, () => whole(controls)))), moves = r() < 0.8;
  if (v < 6) return cat(`version ${ver}\n`, u16(v < 5 ? 24 : 32, 0), u32(n, t), u16(lods.length, bones), u32(names.length), u16(subsets.length, 0), v < 5 ? [] : u32(1, moves ? face.length : 0), corners, bones ? skin : [], faces, u32(...lods), joints, names, subsets, v < 5 || !moves ? [] : face);
  const part = (name, kind, ...data) => { const b = cat(data); return [name.padEnd(8, of(["\0", " "])), u32(kind, b.length), b]; }, packed = v >= 7 && r() < 0.8;
  return cat(`version ${ver}\n`, [packed ? part("COREMESH", 2, u32(3), 7, 8, 9) : part("COREMESH", 1, u32(n), corners, u32(t), faces), part("LODS", 1, u16(0), 1, u32(lods.length, ...lods)), part("OTHER", 1, 1, 2, 3), part("SKINNING", 1, u32(n), skin, u32(bones), joints, u32(names.length), names, u32(subsets.length), subsets), ...moves ? [part("FACS", 1, u32(face.length), face)] : []].sort(() => r() - 0.5));
}
// a number that is none has many forms in its bits, and which one it keeps is all the same: the test puts 1e30 there
test("a mesh of every version is read as it was, and a broken one is refused", () => {
  let fine = 0, faces = 0, packed = 0;
  for (const ver of ["1.00", "1.01", "2.00", "3.00", "3.01", "4.00", "4.01", "5.00", "6.00", "7.00"]) for (let seed = 1; seed <= 40; seed++) {
    const r = dice(seed), b = meshFile(r, ver), unpack = (x) => { assert.deepEqual([...x], [7, 8, 9]); packed++; const m = ball(dice(seed), 3 + seed % 2, 2, 1); return { ...m, tan: seed % 3 ? Int8Array.from({ length: m.pos.length / 3 * 4 }, (_, i) => i - 60) : null, col: seed % 4 ? new Uint8Array(m.pos.length / 3 * 4).fill(seed) : null }; };
    const both = (b, of) => { const [x, y] = [E, O].map((M) => tried(() => { const m = M.readMesh(b, of); for (const l of [m.nor, m.uv]) l.forEach((v, i) => { if (v !== v) l[i] = 1e30; }); return m; })); assert.deepEqual(x, y, `${ver}, run ${seed}`); return x; }, m = both(b, unpack); if (m !== "refused") { fine++; if (m.facs) faces++; }
    for (let i = 0; i < 12; i++) { const c = b.slice(0, i % 3 ? b.length : 12 + r() * b.length); if (i % 3) for (let k = 0; k < i % 3; k++) c[13 + Math.floor(r() * (c.length - 13) * [1, 0.1][i % 2])] = [0, 1, 128, 255, r() * 256][Math.floor(r() * 5)]; both(c, () => unpack([7, 8, 9])); }
  }
  assert.ok(fine > 300 && faces > 60 && packed > 20, `${fine} good ones, ${faces} faces, ${packed} packed`); assert.equal(E.readMesh(cat("version 7.00\n", "COREMESH", u32(2, 7, 3), 7, 8, 9)), null);
});

/** Google's own decoder, the file we ship for the streams ours can't read. */
const google = await (async () => { const need = createRequire(import.meta.url), module = { exports: {} }; new Function("module", "exports", "require", "__dirname", fs.readFileSync(need.resolve("three/examples/jsm/libs/draco/gltf/draco_decoder.js"), "utf8"))(module, module.exports, need, ""); return E.unpacker(await module.exports({})); })();
/** A number seven bits at a time, and symbols of up to `long` bits as rANS, after the Draco spec: how often each comes, then one large number written backwards. */
const short = (n) => n < 128 ? [n] : [n % 128 + 128, ...short(Math.floor(n / 128))];
function rans(all, long) {
  const whole = 2 ** Math.min(20, Math.max(12, long * 3 >> 1)), many = Math.max(...all) + 1, often = new Array(many).fill(0), b = [], out = []; for (const s of all) often[s]++;
  let left = whole; often.forEach((n, s) => { if (n) left -= often[s] = Math.max(1, Math.floor(n / all.length * (whole - many))); }); often[often.indexOf(Math.max(...often))] += left; const from = []; often.reduce((sum, n, s) => (from[s] = sum) + n, 0);
  for (let s = 0; s < many; s++) { const n = often[s]; if (n) { const more = n < 64 ? 0 : n < 16384 ? 1 : 2; b.push(n % 64 * 4 + more, ...[n >> 6 & 255, n >> 14].slice(0, more)); } else { let run = 0; while (run < 63 && !often[s + run + 1]) run++; b.push(run * 4 + 3); s += run; } }
  let state = whole * 4; for (const s of all.toReversed()) { while (state >= often[s] * 1024) { out.push(state % 256); state = Math.floor(state / 256); } state = Math.floor(state / often[s]) * whole + state % often[s] + from[s]; }
  state -= whole * 4; const bytes = [6, 14, 22, 30].findIndex((bits) => state < 2 ** bits); state += bytes * 2 ** (bytes * 8 + 6); for (let k = 0; k <= bytes; k++) { out.push(state % 256); state = Math.floor(state / 256); }
  return [short(many), b, short(out.length), out];
}
/** `all` numbers, `wide` for each corner: as symbols, or (`tagged`) for each corner how many bits they have, and the bits. */
function numbers(all, wide, tagged) {
  const bits = (n) => 32 - Math.clz32(n); if (!tagged) { const long = Math.max(1, bits(Math.max(...all))); return [1, long, rans(all, long)]; }
  const tags = [], text = []; for (let i = 0; i < all.length; i += wide) { const each = all.slice(i, i + wide), long = bits(Math.max(...each)); tags.push(long); for (const v of each) for (let k = 0; k < long; k++) text.push(v >> k & 1); }
  return [0, rans(tags, 5), Array.from({ length: Math.ceil(text.length / 8) }, (_, i) => text.slice(i * 8, i * 8 + 8).reduce((b, bit, k) => b + bit * 2 ** k, 0))];
}
/** Whole numbers, each as how it differs from the one of the corner before. */
function differences(all, wide, tagged) { let least = Infinity, most = -Infinity; for (const v of all) { least = Math.min(least, v); most = Math.max(most, v); } return [0, 1, 1, numbers(all.map((v, i) => { const by = v - Math.min(most, Math.max(least, i < wide ? 0 : all[i - wide])); return by < 0 ? -by * 2 - 1 : by * 2; }), wide, tagged), Int32Array.of(least, most)]; }
/** A packed mesh. Which numbers it has, in which order, and how each is written, is different every time. */
function dracoFile(r) {
  const some = (n, f) => Array.from({ length: n }, (_, i) => f(i)), whole = (n) => Math.floor(r() * n), of = (l) => l[whole(l.length)], n = of([4, 100, 255, 256, 700]), t = Math.ceil(n / 3) + whole(600), idx = some(t * 3, () => whole(n)), flat = r() < 0.2;
  const plain = (id, wide) => ({ id, kind: 9, wide, how: 0, b: f32(...some(n * wide, () => r() * 9 - 4)) }), steps = (id, wide, bits) => ({ id, kind: 9, wide, how: 2, b: differences(some(n * wide, () => whole(2 ** bits)), wide, r() < 0.5), after: [f32(...some(wide, () => -r()), r() * 4), bits] }), bytes = (id, one) => ({ id, kind: 2, wide: 4, how: 1, b: differences(some(n * 4, one), 4, r() < 0.5) });
  const parts = [of([() => plain(0, 3), () => steps(0, 3, 14)])(), ...[() => of([() => steps(1, 3, 9), () => plain(1, 3), () => steps(1, 3, 1)])(), () => of([() => plain(2, 2), () => steps(2, 2, 12)])(), () => bytes(3, () => flat ? 0 : of([0, 127, 254, whole(256)])), () => bytes(4, () => flat ? 255 : of([255, whole(256)])), () => bytes(7, () => whole(9))].filter(() => r() < 0.8).map((f) => f())].sort(() => r() - 0.5);
  const b = cat("DRACO", 2, 2, 1, 0, 0, 0, short(t), short(n), 1, n < 256 ? idx : u16(...idx), 1, short(parts.length), parts.map((p) => [4, p.kind, p.wide, 0, short(p.id)]), parts.map((p) => p.how), parts.map((p) => p.b), parts.map((p) => p.after ?? [])); return cat("version 7.00\n", "COREMESH", u32(2, b.length + 4, b.length), b);
}
test("a surface packed with Draco is what Google's decoder makes of it, and what ours can't read goes there", () => {
  let same = 0, broken = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const r = dice(seed), b = dracoFile(r), good = O.readMesh(b, google); assert.deepEqual(E.readMesh(b), good, `run ${seed}`);
    for (let i = 0; i < 25; i++) {
      const c = b.slice(0, i % 5 ? b.length : 40 + r() * (b.length - 40)); if (i % 5) for (let k = i % 3; k >= 0; k--) c[33 + Math.floor(r() ** (1 + i % 4) * (c.length - 33))] = [0, 1, 128, 255, r() * 256][Math.floor(r() * 5)]; else new DataView(c.buffer).setUint32(25, c.length - 29, true), new DataView(c.buffer).setUint32(29, c.length - 33, true);
      const [x, y] = [E, O].map((M) => tried(() => { const m = M.readMesh(c, google); for (const l of [m.nor, m.uv]) l.forEach((v, i) => { if (v !== v) l[i] = 1e30; }); return m; })); assert.deepEqual(x, y, `run ${seed}, ${i}`); if (x === "refused") broken++; else same++;
    }
  }
  assert.ok(same > 200 && broken > 200, `${same} are read, ${broken} refused`);
});
// Breaks if: a new crate has no --remap-path-prefix in rust/.cargo/config.toml. Then GitHub's build differs from the tested one, and a release stops half way.
test("Rust built on Windows holds the same paths as on Linux", () => { for (const name of ["engine", "heads", "viewer"]) { const text = Buffer.from(wasm(name)).toString("latin1"); assert.ok(text.includes("/src/desk.rs")); assert.doesNotMatch(text, /\\src\\/, name); } });
