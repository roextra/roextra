// Animation files as tables: every joint's movement and every face control, read off at even steps, so the page only has to mix two rows. Rust does it (rust/engine/src/clip.rs). Runs in the worker.
import { CAP } from "./caps";
import { forRust } from "./rbxm";
import { run, words } from "./rust";

/** `table`: per step, per name: x y z and the turn as x y z w. `face`: per step, per control, 0 to 1. `marks`: the moments of its keyframes in seconds. */
export type Clip = { id: number; rate: number; steps: number; long: number; names: string[]; table: Float32Array; controls: string[]; face: Float32Array; marks: number[]; /** hip height of the body it was made on */ hip: number; /** it also moves an arm that holds something */ strong: boolean };

/** Null when the file holds no animation. One wrong number in it and the whole file is broken: the figure would fly apart. `first`: a file that names another one (an emote) counts as having none. */
export function readClip(id: number, b: Uint8Array, first = false): Clip | null {
  const out = run<[Uint8Array, Uint32Array, Float32Array, Float32Array, Float64Array, Float64Array]>("clip", forRust(b), Number(first), CAP.bytes, CAP.objects, CAP.values, CAP.depth, CAP.joints, CAP.rows, CAP.far); if (!out.length) return null;
  const [all, ends, table, face, marks, rest] = out, [rate, steps, joints, long, hip, strong] = rest as unknown as [number, number, number, number, number, number], names = words(all, ends);
  return { id, rate, steps, long, names: names.slice(0, joints), table, controls: names.slice(joints), face, marks: [...marks], hip, strong: strong > 0 };
}
