// Reads Roblox's mesh files, versions 1.00 to 7.00 ("Roblox FileMesh format", devforum.roblox.com/t/326114). Rust does it (rust/engine/src/mesh.rs). The format is
// Roblox's own and may change, so an unknown version is an error of that one mesh.
import { CAP } from "./caps";
import { run, words, type Data } from "./rust";

export type MeshBone = { name: string; up: number; /** in the mesh's space, like a CFrame: x y z and the turn */ at: number[] };
/** One face movement: how far each face bone goes (x y z) and turns (degrees), 6 numbers per bone. `of`: the controls whose strengths are multiplied. */
export type Facs = { bones: string[]; controls: string[]; poses: { of: number[]; by: Float32Array }[] };
/** `n` corners in `idx` threes. `joint` and `weight`: four per corner, numbers of `bones`, weights 0 to 255. */
export type Mesh = { pos: Float32Array; nor: Float32Array; uv: Float32Array; tan: Int8Array | null; col: Uint8Array | null; idx: Uint32Array; bones: MeshBone[]; joint: Uint16Array | null; weight: Uint8Array | null; facs: Facs | null };
/** Unpacks a Draco stream that Rust doesn't know. */
export type Unpack = (b: Uint8Array) => Pick<Mesh, "pos" | "nor" | "uv" | "tan" | "col" | "idx">;
export const version = (b: Uint8Array): string => /^version (\d+\.\d+)/.exec(new TextDecoder().decode(b.subarray(0, 14)))?.[1] ?? "";

type Lists = [pos: Float32Array, nor: Float32Array, uv: Float32Array, tan: Uint8Array, col: Uint8Array, idx: Uint32Array, names: Uint8Array, ends: Uint32Array, up: Uint32Array, at: Float64Array, joint: Uint16Array, weight: Uint8Array,
  ...face: [names: Uint8Array, ends: Uint32Array, counts: Uint32Array, groups: Uint32Array, by: Float32Array] | []];
/** Without `unpack` null when it is needed. */
export function readMesh(b: Uint8Array): Mesh | null;
export function readMesh(b: Uint8Array, unpack: Unpack): Mesh;
export function readMesh(b: Uint8Array, unpack?: Unpack): Mesh | null {
  if (b.length > CAP.bytes) throw new Error("Broken mesh: too big"); const ver = version(b), v = Number(ver); if (ver !== "1.00" && ver !== "1.01" && !(v >= 2 && v < 8)) throw new Error(`Unknown mesh version ${ver || "?"}`);
  const read = (...core: Data[]) => run<Lists | [Uint8Array]>("mesh", [b, ...core], v, CAP.corners, CAP.triangles, CAP.bones, CAP.subsets, CAP.face); let out = read();
  // the surface alone, still packed: once more, with what the decoder makes of it
  if (out.length === 1) { if (!unpack) return null; const m = unpack(out[0]), none = new Uint8Array(); out = read(m.pos, m.nor, m.uv, m.tan ? new Uint8Array(m.tan.buffer, m.tan.byteOffset, m.tan.byteLength) : none, m.col ?? none, m.idx); }
  const [pos, nor, uv, tan, col, idx, names, ends, up, at, joint, weight, ...face] = out as Lists, some = <T extends Data>(d: T) => d.length ? d : null;
  const bones = words(names, ends).map((name, i) => ({ name, up: up[i]! | 0, at: Array.from(at.subarray(i * 12, i * 12 + 12)) }));
  return { pos, nor, uv, tan: some(tan) && new Int8Array(tan.buffer), col: some(col), idx, bones, joint: some(joint), weight: some(weight), facs: face.length ? moves(...face) : null };
}
function moves(names: Uint8Array, ends: Uint32Array, counts: Uint32Array, groups: Uint32Array, by: Float32Array): Facs {
  const all = words(names, ends), [bones, controls, pairs, triples] = counts as unknown as [number, number, number, number], of = (from: number, n: number, k: number) => Array.from({ length: n }, (_, i) => Array.from(groups.subarray(from + i * k, from + i * k + k)));
  return { bones: all.slice(0, bones), controls: all.slice(bones), poses: [...Array.from({ length: controls }, (_, i) => [i]), ...of(0, pairs, 2), ...of(pairs * 2, triples, 3)].map((of, i) => ({ of, by: by.slice(i * bones * 6, (i + 1) * bones * 6) })) };
}
