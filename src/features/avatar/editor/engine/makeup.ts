// Makeup: a picture made for the cage of a head, so it fits any head. Every point of the head gets the place in the picture of the cage's point beside it. The work is done in Rust (rust/engine/src/makeup.rs).
import { CAP } from "./caps";
import type { Mesh } from "./mesh";
import type { CF } from "./rbxm";
import { run } from "./rust";

/** For every point of the head: the corners of the nearest triangle of the cage and how much each counts. Six numbers, the first -1 where none is near. */
export type Beside = Float32Array;
export function beside(head: Mesh, at: CF, cage: Mesh, cageAt: CF): Beside {
  if (head.pos.length / 3 * cage.idx.length / 3 > CAP.cheek) throw new Error("too much for one head");
  return run<[Beside]>("beside", [head.pos, head.nor, Float64Array.from(at), cage.pos, cage.idx, Float64Array.from(cageAt)])[0];
}
/** The head's triangles that get something of the picture. `only`: the cage it was made for, which leaves out the places it doesn't have. */
export function makeup(head: Mesh, by: Beside, cage: Mesh, only: Mesh | null, lo: number[] | null, hi: number[] | null): Mesh {
  const [uv, idx] = run<[Float32Array, Uint32Array]>("makeup", [head.idx, by, cage.uv, only?.uv ?? new Float32Array(), Float64Array.of(lo?.[0] ?? NaN, lo?.[1] ?? NaN, hi?.[0] ?? NaN, hi?.[1] ?? NaN)]);
  return { ...head, uv, idx };
}
