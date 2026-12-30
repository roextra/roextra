// Puts meshes together in the figure's own space at rest, each point tied to the bones that move it. Rust does it (rust/engine/src/bake.rs).
import type { Box, Geo } from "./kinds";
import { inv, point, type V3 } from "./math";
import type { Mesh } from "./mesh";
import type { CF } from "./rbxm";
import { run } from "./rust";

/** `bone`: what holds the points the mesh itself ties to nothing. `uv`: left, top, width, height in the shared picture. */
export type Baked = { mesh: Mesh; to: CF; bone: number; uv: [number, number, number, number]; area: number };
/** A short name for a long key. The text is read as one long number in two bases, each time only the last 32 bits are kept: two texts would have to agree in both. */
export const brief = (s: string): string => { let a = 1, b = 1; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a, 1540483) + c | 0; b = Math.imul(b, 92821) + c | 0; } return `${a >>> 0}-${b >>> 0}`; };
export const NOBOX: Box = { lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] };
export function box(pos: Float32Array, to?: CF): Box {
  const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) { const p = to ? point(to, pos[i]!, pos[i + 1]!, pos[i + 2]!) : [pos[i]!, pos[i + 1]!, pos[i + 2]!]; for (let k = 0; k < 3; k++) { if (p[k]! < lo[k]!) lo[k] = p[k]!; if (p[k]! > hi[k]!) hi[k] = p[k]!; } }
  return { lo, hi };
}
/** Turns a normal the right way when the place also stretches: the rows of the inverse, read as columns. */
const normalTurn = (to: CF): CF => { const i = inv(to); return [0, 0, 0, i[3]!, i[6]!, i[9]!, i[4]!, i[7]!, i[10]!, i[5]!, i[8]!, i[11]!]; };

export function bake(key: string, all: Baked[], names: Map<string, number>): Geo {
  const [pos, nor, uv, idx, area, joint, weight, tan] = run<[Float32Array, Float32Array, Float32Array, Uint32Array, Uint8Array, Uint16Array, Uint8Array, Float32Array]>("bake", all.flatMap(({ mesh: m, to, bone, uv, area }) => [m.pos, m.nor, m.uv, m.idx,
    new Uint8Array(m.tan ?? []), m.joint ?? new Uint16Array(), m.weight ?? new Uint8Array(), Uint32Array.from(m.bones, (b) => names.get(b.name) ?? bone), Float64Array.of(...to, ...normalTurn(to), ...uv, area, bone, Number(det(to) < 0))]), all.length);
  return { key, pos, nor, uv, idx, area, joint, weight, ...(tan.length ? { tan } : {}) };
}
const det = (c: CF) => c[3]! * (c[7]! * c[11]! - c[8]! * c[10]!) - c[4]! * (c[6]! * c[11]! - c[8]! * c[9]!) + c[5]! * (c[6]! * c[10]! - c[7]! * c[9]!);
