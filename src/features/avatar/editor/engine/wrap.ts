// Layered clothes on a body. Every item brings an inner cage (the surface it was made on) and an outer one. The inner cage is laid on what is under it,
// point by point by their texture coordinates, the item follows, and its outer cage becomes the surface for the next item.
import type { WAsset } from "../../look/types";
import { bake, brief } from "./bake";
import type { Body, Part, Ref } from "./body";
import type { Geo } from "./kinds";
import { ID, inv, mul, scaled } from "./math";
import type { Mesh } from "./mesh";
import { near } from "./body";
import { CAP } from "./caps";
import { fileOf, kidOf, list, num, str, within, type CF, type Inst } from "./rbxm";
import { run } from "./rust";

export type Dressed = { pieces: { id: number; geo: Geo; part: Inst; onHead: boolean }[]; /** per body part name: its mesh as it is under the clothes, a little further in and without what nobody can see */ skin: Map<string, Mesh> };
type Kit = { model(ref: number, format?: string): Promise<Inst[]>; mesh(ref: Ref, of?: number): Promise<Mesh>; /** the item the next work is for */ now(id: number): void };
/** A surface by texture coordinates: what each point is called (two numbers) and where it is (three). */
type Skin = { names: Uint32Array; at: Float64Array };
/** A cage and where it stands. */
type Cage = { mesh: Mesh; to: CF };
type Item = { id: number; order: number; part: Inst; mesh: Mesh; inner: Cage; outer: Cage; fit: CF; hold: string; auto: number; files: string };
type Fit = { geo: Geo; over: Skin; /** the points of the surface it makes thicker */ thick: Uint32Array; bits: Uint16Array };

const FORM = "avatar_meshpart_accessory", OVERRIDE = 2, HOLES = 1, KEEP = 24, LOOKS = 3;
/** How many points hold the item. The time grows with the third power. */
const MOST = { careful: 750, quick: 350 };
/** So far a covered place steps back, so that nothing pokes through what lies on it. Measured: Roblox does the same. */
const BACK = { skin: 0.05, cloth: 0.02 };
/** The ways one looks from a place on the skin, if its normal were z: straight up, then rings at 30 and 55 degrees. Flatter looks end in the folds of thick cloth and would keep skin that nobody sees. */
const WAYS = Float64Array.from([[0, 0, 1], ...([[30, 6], [55, 10]] as const).flatMap(([tilt, n]) => Array.from({ length: n }, (_, i) => { const t = tilt * Math.PI / 180, r = 2 * Math.PI * i / n; return [Math.sin(t) * Math.cos(r), Math.sin(t) * Math.sin(r), Math.cos(t)]; }))].reverse().flat()); // the flat ones fail first
const fits = new Map<string, Fit>(), done = new Map<string, Dressed>();
/** Rust knows a mesh by its number: what hid each place of a body part the last time mostly still does. */
const numbers = new WeakMap<Mesh, number>(); let last = 0;
const numberOf = (m: Mesh): number => { let n = numbers.get(m); if (!n) numbers.set(m, n = ++last); return n; };
const keep = <T>(all: Map<string, T>, key: string, v: T, most = KEEP): T => { all.delete(key); all.set(key, v); if (all.size > most) all.delete(all.keys().next().value!); return v; };
const laid = ({ mesh, to }: Cage) => [mesh.pos, mesh.uv, Float64Array.from(to)] as const;
/** The body part an item says it hangs on. */
const holder = (part: Inst, body: Body): string => { for (const k of part.kids) if (k.cls === "Attachment") for (const p of body.parts.values()) if (p.name !== "HumanoidRootPart" && p.points.has(k.name)) return p.name; return "UpperTorso"; };
export const layersOf = (roots: Inst[]): Inst[] => [...within(roots)].filter((i) => i.cls === "WrapLayer" && i.up?.cls === "MeshPart").slice(0, CAP.layered + 1);
/** The surface of a layer, its inner cage and its outer one. */
export const shapesOf = (w: Inst): (Ref | null)[] => [str(w.up!, "MeshId"), str(w, "ReferenceMeshId"), str(w, "CageMeshId")].map(fileOf);
async function read(a: WAsset, body: Body, kit: Kit): Promise<Item[]> {
  const wraps = layersOf(await kit.model(a.id, FORM)); if (wraps.length > CAP.layered) throw new Error("too many layers");
  return Promise.all(wraps.map(async (w) => {
    const part = w.up!, refs = shapesOf(w); if (refs.includes(null)) throw new Error("no cage");
    const [mesh, inner, outer] = await Promise.all(refs.map((r) => kit.mesh(r!, a.id))) as [Mesh, Mesh, Mesh], most = mesh.pos.length / 3 * Math.max(inner.pos.length, outer.pos.length) / 3, size = list(part, "Size", [1, 1, 1]), init = list(part, "InitialSize", size), fit = scaled(...[0, 1, 2].map((i) => size[i]! / near(init[i]!)) as [number, number, number]);
    if (most > CAP.pairs) throw new Error("too much for one item");
    const order = a.meta?.order, auto = num(w, "AutoSkin");
    return { id: a.id, order: typeof order === "number" ? order : num(w, "Order", 1), part, mesh, inner: { mesh: inner, to: mul(fit, list(w, "ReferenceOrigin", ID)) }, outer: { mesh: outer, to: mul(fit, list(w, "CageOrigin", ID)) }, fit, hold: holder(part, body), auto, files: `${refs}*${fit}*${auto}` };
  }));
}

const NONE = [new Float32Array(), new Uint16Array(), new Uint8Array()] as const;
/** Lays an item on the surface `under` it, in Rust (rust/engine/src/cloth.rs). */
function fitOn(it: Item, under: Skin, skin: () => Geo, names: Map<string, number>, bit: Uint32Array, key: string, exact: boolean): Fit {
  const m = it.mesh, bone = names.get(it.hold) ?? 0, lend = it.auto === OVERRIDE || !m.weight?.some(Boolean), body = lend ? skin() : null;
  const [pos, nor, tan, joint, weight, over, at, thick, bits] = run<[Float32Array, Float32Array, Float32Array, Uint16Array, Uint8Array, Uint32Array, Float64Array, Uint32Array, Uint16Array]>("fit",
    [...laid(it.inner), ...laid(it.outer), under.names, under.at, m.pos, m.nor, m.idx, new Uint8Array(m.tan ?? NONE[2]), m.joint ?? NONE[1], m.weight ?? NONE[2], Float64Array.from(it.fit), Uint32Array.from(m.bones, (b) => names.get(b.name) ?? bone), bit, ...body ? [body.pos, body.joint!, body.weight!] : NONE],
    exact ? MOST.careful : MOST.quick, CAP.far, CAP.pairs, bone, Number(lend));
  return { geo: { key, pos, nor, uv: m.uv.slice(), idx: m.idx.slice(), area: new Uint8Array(pos.length / 3), joint, weight, ...(m.tan ? { tan } : {}) }, over: { names: over, at }, thick, bits };
}
/** The points of a cage from the lowest up, four numbers each: the place, and 1 where one of the items above covers it. */
const covered = (cage: Skin, above: { f: Fit }[]): Float64Array => run<[Float64Array]>("covered", [cage.names, cage.at, ...above.map(({ f }) => f.thick)], above.length)[0];
/** Cloth one can look through hides nothing. */
const dense = (part: Inst): boolean => { const s = kidOf(part, "SurfaceAppearance"); return num(part, "Transparency") <= 0 && !(s && num(s, "AlphaMode") === HOLES); };

export async function dress(assets: WAsset[], body: Body, kit: Kit, names: Map<string, number>, lost: (id: number) => void, exact: boolean): Promise<Dressed> {
  const out: Dressed = { pieces: [], skin: new Map() }; if (body.type === "R6") return out;
  const items = (await Promise.all(assets.map((a) => read(a, body, kit).catch(() => { lost(a.id); return []; })))).flat().sort((a, b) => a.order - b.order); for (const it of items.splice(CAP.layers)) lost(it.id); if (!items.length) return out;
  const parts = [...body.parts.values()].filter((p) => p.name !== "HumanoidRootPart"), meshes = new Map<string, Mesh>(), caged = new Set<string>(), cages: Cage[] = [];
  await Promise.all(parts.map(async (p) => {
    if (p.mesh !== null) await kit.mesh(p.mesh, p.of).then((m) => meshes.set(p.name, m), () => { /* the body names it */ });
    if (p.cage) await kit.mesh(p.cage.mesh, p.of).then((m) => { cages.push({ mesh: m, to: mul(mul(p.cf, scaled(...p.stretch)), p.cage!.origin) }); caged.add(p.name); }, () => { /* the points around it take over */ });
  }));
  const [called, at] = run<[Uint32Array, Float64Array]>("skin", cages.flatMap(laid), cages.length), bare: Skin = { names: called, at }, bit = new Uint32Array(Math.max(-1, ...names.values()) + 1); parts.forEach((p, i) => { const b = names.get(p.name); if (b !== undefined) bit[b] = 1 << i; });
  const round = (c: CF) => c.map((v) => v.toFixed(4)).join(), have = parts.filter((p) => meshes.has(p.name));
  let key = `${exact} ${[...names]} ${parts.map((p) => `${p.mesh}*${round(p.fit)}@${round(p.cf)}#${caged.has(p.name) && p.cage!.mesh}${meshes.has(p.name)}`)}`, whole: Geo | undefined, skin = bare; const on: { it: Item; f: Fit }[] = [];
  const all = () => whole ??= bake("", have.map((p) => ({ mesh: meshes.get(p.name)!, to: mul(p.cf, p.fit), bone: names.get(p.name) ?? 0, uv: [0, 0, 1, 1], area: 0 })), names);
  for (const it of items) try {
    kit.now(it.id);
    const mine = `wrap ${it.id} ${brief(`${it.files} on ${key}`)}`, f = keep(fits, mine, fits.get(mine) ?? fitOn(it, skin, all, names, bit, mine, exact));
    key = mine; skin = f.over; on.push({ it, f });
  } catch { lost(it.id); }
  const known = done.get(key); if (known || !on.length) return known ? keep(done, key, known, LOOKS) : out;
  const id = brief(key); run("bare", [WAYS]); // from the outside in: each layer makes room for what lies on it (rust/engine/src/hide.rs)
  for (let i = on.length - 1; i >= 0; i--) {
    const { it, f } = on[i]!, top = i === on.length - 1; kit.now(it.id);
    const [pos] = run<[Float32Array]>("layer", [it.mesh.pos, f.geo.pos, f.geo.idx, f.bits, top ? new Float64Array() : covered(f.over, on.slice(i + 1))], BACK.cloth, Number(!dense(it.part)));
    out.pieces.unshift({ id: it.id, part: it.part, onHead: it.hold === "Head", geo: top ? f.geo : { ...f.geo, key: `${f.geo.key} under ${id}`, pos } });
  }
  kit.now(0); const around = (p: Part) => { const own = (n: string) => 1 << parts.findIndex((q) => q.name === n); return body.joints.reduce((b, j) => j.child === p.name ? b | own(j.up) : j.up === p.name ? b | own(j.child) : b, own(p.name)); };
  const skins = run<(Float32Array | Uint32Array)[]>("body", [covered(bare, on), ...have.flatMap((p) => { const m = meshes.get(p.name)!, to = mul(p.cf, p.fit); return [m.pos, m.idx, Float64Array.from(to), Float64Array.from(inv(to)), Uint32Array.of(around(p), numberOf(m), p.name === "Head" ? 0 : p.name.endsWith("Torso") ? 1 : 2)]; })], have.length, BACK.skin);
  have.forEach((p, i) => out.skin.set(p.name, { ...meshes.get(p.name)!, pos: skins[i * 2] as Float32Array, idx: skins[i * 2 + 1] as Uint32Array }));
  return keep(done, key, out, LOOKS);
}
