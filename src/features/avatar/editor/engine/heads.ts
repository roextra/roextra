// A head that can move in the shape of a classic one, built the way Roblox does it: the face is stretched and laid on the front of the classic head, and that head's own surface is the rest.
// The work is done in Rust (rust/heads). A file of its own: few avatars have such a head.
import code from "rx:rust/heads";
import { call, type Rust } from "../../../../core/rust";
import { inv } from "./math";
import type { Mesh } from "./mesh";
import { MOLDS, newer } from "./mold";
import type { CF } from "./rbxm";

/** Classic heads whose own light Roblox doesn't use on newer heads. */
const SOFT = new Set(["ManHead", "WomanHead", "Roll"]);
const module = new WebAssembly.Module(code);

/** `at`: the head's mesh in the head; `plain`: the surface such heads have by themselves; `goal`: the classic head's; `mood`: how far each control of the face is pulled. */
export function mold(m: Mesh, at: CF, plain: Mesh, goal: Mesh, goalAt: CF, name: string, mood: (control: string) => number = () => 0): Mesh {
  const { facs, joint, weight } = m; if (!facs || !joint || !weight) return m; // no face that could move: Roblox gives such a head no other shape
  const [, now, old, rim, , , , olderRim] = MOLDS[name]!, late = newer(m), lay = late ? now : old, wide = facs.bones.length * 6;
  const [from, pos, nor, idx, places, by] = call(new WebAssembly.Instance(module).exports as unknown as Rust<"mold">, "mold", [m.pos, m.nor, m.idx, joint, weight, Float64Array.from(at), Float64Array.from(inv(at)),
    Float64Array.from(m.bones.flatMap((b) => b.at.slice(0, 3))), Uint32Array.from(m.bones, (b) => facs.bones.indexOf(b.name)), Uint32Array.from(facs.bones, (n) => m.bones.findIndex((b) => b.name === n)),
    Float32Array.from(facs.poses.flatMap((p) => [...p.by])), Float64Array.from(facs.poses, ({ of }) => of.reduce((a, c) => a * mood(facs.controls[c]!), 1)), plain.pos, plain.idx, goal.pos, goal.nor, goal.idx, Float64Array.from(goalAt),
    Float64Array.of(...lay, ...!late && olderRim || rim, ...(olderRim ? lay : old).slice(1))], facs.poses.length, Number(late), Number(!late || SOFT.has(name))) as [Uint32Array, Float32Array, Float32Array, Uint32Array, Float64Array, Float32Array]; // the edge lies at the same place on heads of both kinds
  const take = <T extends Uint8Array | Int8Array | Uint16Array | Float32Array>(a: T, k: number): T => { const out = new (a.constructor as new (n: number) => T)(from.length * k); from.forEach((p, i) => { for (let j = 0; j < k; j++) out[i * k + j] = a[p * k + j]!; }); return out; };
  return { pos, nor, uv: take(m.uv, 2), tan: m.tan && take(m.tan, 4), col: m.col && take(m.col, 4), idx, joint: take(joint, 4), weight: take(weight, 4),
    bones: m.bones.map((b, i) => ({ ...b, at: [...places.subarray(i * 3, i * 3 + 3), ...b.at.slice(3)] })), facs: { ...facs, poses: facs.poses.map(({ of }, i) => ({ of, by: by.slice(i * wide, (i + 1) * wide) })) } };
}
