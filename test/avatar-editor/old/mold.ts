// The TypeScript that rust/heads/src/mold.rs took the place of. Only the tests use it: Rust must give the same.
// A head that can move in the shape of a classic one, built the way Roblox does it: the face is stretched and laid on the front of the classic head, and that head's own surface is the rest.
import { angles, clamp, ID, inv, point, type V3 } from "../../../src/features/avatar/editor/engine/math";
import type { Mesh } from "../../../src/features/avatar/editor/engine/mesh";
import type { CF } from "../../../src/features/avatar/editor/engine/rbxm";
import { MOLDS, newer } from "../../../src/features/avatar/editor/engine/mold";
import { welds } from "./rbf";

/** The face is what reaches into this part of the head: to each side, up and down, and in front of this. */
const FACE = [0.49, 0.515, -0.25] as const, /** Its edge, and how much narrower it is at the top and bottom. From BEND outwards more and more of the face goes to the edge of the new shape. */ RIM = [0.498, 0.5235] as const, CORNER = 0.078, BEND = 0.3, /** A quarter of that edge. */ EDGE = [[0.498, 0.3], [0.481, 0.405], [0.449, 0.474], [0.42, 0.5235], [0.374, 0.5235], [0.3, 0.5235]] as const, /** The classic head's surface has a hole for this much of the face, and dives under the rest. */ ROOM = 0.95, /** Nearer to the skin than this is skin. */ THIN = 1e-3, /** A head seen from the front in this many fields each way. */ SIDE = 48;
const SOFT = new Set(["ManHead", "WomanHead", "Roll"]);
const bend = (v: number, rim: number) => clamp((Math.abs(v) - BEND) / (rim - BEND), 0, 1) ** 2;

/** A surface seen from the front: how far back it lies at a place and which way it faces there, null: nothing is there. */
function front(m: Mesh, at: CF): (x: number, y: number) => [z: number, way: V3] | null {
  const P = m.pos.slice(), N = m.nor, T = m.idx, field = Array.from({ length: SIDE * SIDE }, (): number[] => []), cell = (v: number) => clamp(Math.floor((v + 1) / 2 * SIDE), 0, SIDE - 1); for (let i = 0; i < P.length; i += 3) P.set(point(at, P[i]!, P[i + 1]!, P[i + 2]!), i);
  for (let t = 0; t < T.length; t += 3) { const [x, y] = [0, 1].map((k) => [0, 1, 2].map((j) => P[T[t + j]! * 3 + k]!)) as [number[], number[]], last = cell(Math.max(...x) + 1e-6); for (let j = cell(Math.min(...y) - 1e-6), end = cell(Math.max(...y) + 1e-6); j <= end; j++) for (let i = cell(Math.min(...x) - 1e-6); i <= last; i++) field[j * SIDE + i]!.push(t); }
  return (x, y) => {
    let z = Infinity, way: V3 = [0, 0, -1];
    for (const t of field[cell(y) * SIDE + cell(x)]!) {
      const a = T[t]! * 3, b = T[t + 1]! * 3, c = T[t + 2]! * 3, ux = P[b]! - P[a]!, uy = P[b + 1]! - P[a + 1]!, vx = P[c]! - P[a]!, vy = P[c + 1]! - P[a + 1]!, dx = x - P[a]!, dy = y - P[a + 1]!, det = ux * vy - uy * vx; if (Math.abs(det) < 1e-12) continue;
      const q = (dx * vy - dy * vx) / det, r = (ux * dy - uy * dx) / det; if (q < -1e-6 || r < -1e-6 || q + r > 1 + 1e-6) continue;
      const mix = (V: Float32Array, k: number) => V[a + k]! * (1 - q - r) + V[b + k]! * q + V[c + k]! * r, d = mix(P, 2); if (d < z) { z = d; way = [mix(N, 0), mix(N, 1), mix(N, 2)]; }
    }
    return z < Infinity ? [z, way] : null;
  };
}
type Line = (p: number[]) => number;
/** What of a flat shape lies where `f` is above 0. A corner is its place and which way the surface faces there. */
const cut = (c: number[][], f: Line): number[][] => c.flatMap((p, i) => { const q = c[(i + 1) % c.length]!, a = f(p), b = f(q); return [...(a >= 0 ? [p] : []), ...((a >= 0) !== (b >= 0) ? [p.map((v, j) => v + (q[j]! - v) * a / (a - b))] : [])]; });
/** What of it lies inside all these lines, and the pieces beside them. */
function split(c: number[][], lines: Line[]): [inside: number[][], beside: number[][][]] { const off: number[][][] = []; for (const f of lines) { off.push(cut(c, f)); c = cut(c, (p) => -f(p)); if (!c.length) break; } return [c, off]; }

/** The skin alone: the largest piece that hangs together. Eyes, brows and teeth are pieces of their own. */
function skin(m: Mesh): Mesh {
  const up = welds(m.pos).slice(), top = (i: number) => { while (up[i] !== i) i = up[i] = up[up[i]!]!; return i; }, T = m.idx, size = new Map<number, number>(); for (let t = 0; t < T.length; t += 3) for (const k of [1, 2]) up[top(T[t + k]!)] = top(T[t]!);
  for (const i of T) size.set(top(i), (size.get(top(i)) ?? 0) + 1); const most = [...size].reduce((a, b) => b[1] > a[1] ? b : a)[0]; return { ...m, idx: T.filter((_, i) => top(T[i - i % 3]!) === most) };
}

/** The light worked out anew, as Roblox does it for older heads: the mean way of the triangles around a place, large ones counting more. An edge sharper than 75 degrees stays one. `one`: points at one place here belong together. */
function relit(P: Float32Array, T: ArrayLike<number>, one: Float32Array): Float32Array {
  const same = welds(one), near = new Map<number, V3[]>(), out = new Float32Array(P.length);
  for (let t = 0; t < T.length; t += 3) {
    const [a, b, c] = [T[t]! * 3, T[t + 1]! * 3, T[t + 2]! * 3], [ux, uy, uz, vx, vy, vz] = [P[b]! - P[a]!, P[b + 1]! - P[a + 1]!, P[b + 2]! - P[a + 2]!, P[c]! - P[a]!, P[c + 1]! - P[a + 1]!, P[c + 2]! - P[a + 2]!], way: V3 = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    for (const i of [a, b, c]) { const s = same[i / 3]!; for (let k = 0; k < 3; k++) out[i + k]! += way[k]!; near.set(s, [...(near.get(s) ?? []), way]); }
  }
  for (const i of new Set(Array.from(T))) {
    const own = out.slice(i * 3, i * 3 + 3), l = Math.hypot(...own), sum = [0, 0, 0]; if (!l) continue;
    for (const w of near.get(same[i]!)!) if (w[0] * own[0]! + w[1] * own[1]! + w[2] * own[2]! > 0.26 * l * Math.hypot(...w)) for (let k = 0; k < 3; k++) sum[k]! += w[k]!;
    const s = Math.hypot(...sum) || 1; out.set(sum.map((v) => v / s), i * 3);
  }
  return out;
}

/** `at`: the head's mesh in the head; `plain`: the surface such heads have by themselves; `goal`: the classic head's; `mood`: how far each control of the face is pulled. */
export function mold(m: Mesh, at: CF, plain: Mesh, goal: Mesh, goalAt: CF, name: string, mood: (control: string) => number = () => 0): Mesh {
  const { facs, joint, weight } = m; if (!facs || !joint || !weight) return m; // no face that could move: Roblox gives such a head no other shape
  const [, now, old, rim, , , , olderRim] = MOLDS[name]!, late = newer(m), [wide, high, up] = late ? now : old, [side, top, low, topX, topY, lowX, lowY] = !late && olderRim || rim, own = front(skin(m), at), still = front(plain, ID); if (!late || SOFT.has(name)) goal = { ...goal, nor: relit(goal.pos, goal.idx, goal.pos) }; const to = front(goal, goalAt), back = inv(at);
  const [, highEdge, upEdge] = olderRim ? [wide, high, up] : old; // the edge lies at the same place on heads of both kinds
  const lay = (x: number, y: number): [number, number] => {
    const t = Math.sign(y), b = Math.min(Math.abs(y), RIM[1]), by = bend(b, RIM[1]), rim = RIM[0] - CORNER * by, a = Math.min(Math.abs(x), rim), bx = bend(a, rim), [edge, cx, cy] = t > 0 ? [top, topX, topY] : [low, lowX, lowY];
    const w = wide + (cx / (RIM[0] - CORNER) - wide) * by, h = t * (high + (highEdge - high) * bx), u = up + (upEdge - up) * bx;
    return [Math.sign(x) * (w * a + (side + (cx - side) * by - w * rim) * bx), h * b + u + (edge + (cy - edge) * bx - h * RIM[1] - u) * by];
  };
  const from: number[] = [], pos: number[] = [], nor: number[] = [], idx: number[] = [], add = (i: number, p: number[], way: number[]) => { pos.push(...point(back, p[0]!, p[1]!, p[2]!)); nor.push(...way); return from.push(i) - 1; };
  // the face, its skin laid on the classic head
  const inFace = (i: number) => { const [x, y, z] = point(at, m.pos[i * 3]!, m.pos[i * 3 + 1]!, m.pos[i * 3 + 2]!); return Math.abs(x) < FACE[0] && Math.abs(y) < FACE[1] && z < FACE[2]; }, face = m.idx.filter((_, i) => [0, 1, 2].some((k) => inFace(m.idx[i - i % 3 + k]!))), deep = new Map<number, number>(), P = m.pos.slice(), N = m.nor.slice();
  for (const i of new Set(face)) {
    const [px, py, pz] = point(at, P[i * 3]!, P[i * 3 + 1]!, P[i * 3 + 2]!), flat = still(px, py)?.[0] ?? pz, z = own(px, py)?.[0] ?? flat; deep.set(i, pz - (z < flat + 0.03 ? z : flat)); // no skin near: the mouth is open there
    let [x, y] = lay(px, py), on = to(x, y); for (let k = 0; !on && k < 60; k++) on = to(x *= 0.997, y *= 0.997); // a place at the very edge of the head can lie a little beside it
    P.set([x, y, on?.[0] ?? 0], i * 3); if (on && deep.get(i)! < THIN) N.set(on[1], i * 3);
  }
  // what lies behind the skin or before it, like teeth and eyes, does so on the new head too; what is behind lies a little deeper, so it never comes through a round cheek
  const flesh = face.filter((_, i) => [0, 1, 2].every((k) => Math.abs(deep.get(face[i - i % 3 + k]!)!) < THIN)), laid = front({ ...m, pos: P, idx: flesh }, ID); for (const [i, d] of deep) if (Math.abs(d) >= THIN) P[i * 3 + 2] = (laid(P[i * 3]!, P[i * 3 + 1]!)?.[0] ?? P[i * 3 + 2]!) + (d > 0 ? d * 1.3 : d);
  // a face bone turns its points round itself, so it goes where the face goes
  const bones = m.bones.map((b) => { if (!facs.bones.includes(b.name)) return b; const [x, y, z] = point(at, b.at[0]!, b.at[1]!, b.at[2]!), [u, v] = lay(x, y), o = still(x, y), g = to(u, v); return { ...b, at: [...point(back, u, v, o && g ? z + g[0] - o[0] : z), ...b.at.slice(3)] }; });
  // Every movement of the face is tried on the old head. Where a point goes there, it must go on the new one too, and the bones go so that all their points come near.
  const list = [...deep.keys()], B = facs.bones.length, col = m.bones.map((x) => facs.bones.indexOf(x.name)), all = new Float32Array(B), /** which point hangs on which bone, both times three, and how much */ spot: number[] = [], bone: number[] = [], pull: number[] = [];
  list.forEach((i, n) => { for (let k = 0; k < 4; k++) { const b = col[joint[i * 4 + k]!]!, w = weight[i * 4 + k]! / 255; if (w && b >= 0) { spot.push(n * 3); bone.push(b * 3); pull.push(w); all[b]! += w; } } });
  const places = (V: Float32Array, to: CF) => list.map((i) => point(to, V[i * 3]!, V[i * 3 + 1]!, V[i * 3 + 2]!)), stand = (l: typeof bones) => facs.bones.map((n) => { const x = l.find((y) => y.name === n); return x ? point(at, x.at[0]!, x.at[1]!, x.at[2]!) : [0, 0, 0] as V3; });
  /** How far a movement takes every point; `c`: where the bones are. */
  const moved = (by: Float32Array, p: V3[], c: V3[]): Float32Array => {
    const out = new Float32Array(p.length * 3), turn = c.map((_, b) => by[b * 6 + 3] || by[b * 6 + 4] || by[b * 6 + 5] ? angles(by[b * 6 + 3]!, by[b * 6 + 4]!, by[b * 6 + 5]!) : null);
    pull.forEach((w, i) => { const o = spot[i]!, b = bone[i]! / 3, t = turn[b], q = p[o / 3]!, d = c[b]!, e = t && point(t, q[0] - d[0], q[1] - d[1], q[2] - d[2]); for (let k = 0; k < 3; k++) out[o + k]! += w * (by[b * 6 + k]! * at[3 + k * 4]! + (e ? e[k]! - q[k]! + d[k]! : 0)); });
    return out;
  };
  const warp = (x: number, y: number, z: number): V3 | null => { const [u, v] = lay(x, y), g = to(u, v), o = still(x, y); return g && o ? [u, v, g[0] + z - o[0]] : null; }, old3 = places(m.pos, at), new3 = places(P, ID), was = stand(m.bones), is = stand(bones), start = old3.map((p) => warp(...p));
  const follow = (by: Float32Array): Float32Array => {
    const r = by.map((v, i) => i % 6 === 0 ? v * wide : i % 6 === 1 ? v * high : v), go = moved(by, old3, was), miss = moved(r, new3, is);
    old3.forEach((p, n) => { const o = n * 3, s = start[n], rests = Math.hypot(go[o]!, go[o + 1]!, go[o + 2]!) < 1e-5, e = s && !rests ? warp(p[0] + go[o]!, p[1] + go[o + 1]!, p[2] + go[o + 2]!) : null; for (let k = 0; k < 3; k++) miss[o + k] = rests ? -miss[o + k]! : e ? e[k]! - s![k]! - miss[o + k]! : 0; });
    for (let round = 0, far = true; far && round < 4; round++) {
      const step = new Float32Array(B * 3); far = false;
      for (let i = 0; i < pull.length; i++) { const p = spot[i]!, q = bone[i]!, w = pull[i]!; step[q]! += w * miss[p]!; step[q + 1]! += w * miss[p + 1]!; step[q + 2]! += w * miss[p + 2]!; }
      for (let i = 0; i < step.length; i++) { const k = i % 3, v = step[i]! /= all[(i - k) / 3]! || 1; r[(i - k) * 2 + k]! += v / at[3 + k * 4]!; far ||= Math.abs(v) > 2e-4; }
      for (let i = 0; i < pull.length; i++) { const p = spot[i]!, q = bone[i]!, w = pull[i]!; miss[p]! -= w * step[q]!; miss[p + 1]! -= w * step[q + 1]!; miss[p + 2]! -= w * step[q + 2]!; }
    }
    return r;
  };
  const poses = facs.poses.map((x) => ({ of: x.of, by: follow(x.by) }));
  // Roblox made these heads from smiling faces: their light is that of the place where a point stands in the mood
  if (late) { const felt = new Float32Array(B * 6); for (const { of, by } of poses) { const k = of.reduce((a, c) => a * mood(facs.controls[c]!), 1); if (k) by.forEach((v, i) => { felt[i]! += v * k; }); }
    const go = moved(felt, new3, is); list.forEach((i, n) => { const w = deep.get(i)! < THIN && to(P[i * 3]! + go[n * 3]!, P[i * 3 + 1]! + go[n * 3 + 1]!); if (w) N.set(w[1], i * 3); }); }
  if (!late) { const n = relit(P, face, m.pos); for (const i of deep.keys()) N.set(!inFace(i) && to(P[i * 3]!, P[i * 3 + 1]!)?.[1] || n.subarray(i * 3, i * 3 + 3), i * 3); } // the edge looks like the classic head there
  const put = new Map([...deep.keys()].map((i) => [i, add(i, [...P.subarray(i * 3, i * 3 + 3)], [...N.subarray(i * 3, i * 3 + 3)])])); idx.push(...Array.from(face, (i) => put.get(i)!));
  // the rest: the classic head without what the face covers, coloured like the very back of the head
  let rear = 0; for (let i = 0; i < m.pos.length; i += 3) if (m.pos[i + 2]! > m.pos[rear * 3 + 2]!) rear = i / 3;
  const fan = (c: number[][]) => { const a = c.map((p) => add(rear, p, p.slice(3))); for (let i = 2; i < a.length; i++) idx.push(a[0]!, a[i - 1]!, a[i]!); };
  const ring = [[1, 1], [-1, 1], [-1, -1], [1, -1]].flatMap(([s, t]) => { const q = EDGE.map(([x, y]) => lay(x * s!, y * t!)); return s === t ? q : q.reverse(); });
  for (let i = 0, fine = 0; fine < ring.length;) { const n = ring.length, [a, b, c] = [ring[(i + n - 1) % n]!, ring[i]!, ring[(i + 1) % n]!]; if ((b[0] - a[0]) * (c[1] - b[1]) > (b[1] - a[1]) * (c[0] - b[0])) { i = (i + 1) % n; fine++; } else { ring.splice(i, 1); i %= n - 1; fine = 0; } } // no corner of it points inwards
  /** The lines around the face, `k`: how far out. Each tells how far a place lies outside it. */
  const around = (k: number): Line[] => ring.map(([x, y]) => [x * k, y * k + (1 - k) * up] as const).map((a, i, all) => { const b = all[(i + 1) % all.length]!, x = b[0] - a[0], y = b[1] - a[1], l = Math.hypot(x, y); return (p) => (y * (p[0]! - a[0]) - x * (p[1]! - a[1])) / l; });
  const edge = around(0.99), hole = around(ROOM), dive = (p: number[]) => { const d = 2 * Math.min(0, Math.max(...edge.map((f) => f(p)))); return [p[0]! * (1 + d), p[1]! * (1 + d) - up * d, p[2]! * (1 + d), ...p.slice(3)]; }; // towards the middle of the head, so neighbours stay together
  for (let t = 0; t < goal.idx.length; t += 3) {
    const c = [0, 1, 2].map((k) => { const i = goal.idx[t + k]! * 3; return [...point(goalAt, goal.pos[i]!, goal.pos[i + 1]!, goal.pos[i + 2]!), ...goal.nor.subarray(i, i + 3)]; });
    const [inside, beside] = split(c, edge), mid = [0, 1, 2].map((k) => inside.reduce((a, p) => a + p[k]!, 0) / inside.length); beside.forEach(fan); if (!inside.length) continue; // every triangle is cut by the same lines, so neighbours have the same corners: no dots shine through
    if (mid[2]! > (to(mid[0]!, mid[1]!)?.[0] ?? 0) + 0.02) fan(inside); else for (const x of split(inside, hole)[1]) fan(x.map(dive)); // what lies behind the front stays whole
  }
  const take = (a: ArrayLike<number>, k: number) => from.flatMap((i) => Array.from({ length: k }, (_, j) => a[i * k + j]!));
  return { pos: Float32Array.from(pos), nor: Float32Array.from(nor), uv: Float32Array.from(take(m.uv, 2)), tan: m.tan && Int8Array.from(take(m.tan, 4)), col: m.col && Uint8Array.from(take(m.col, 4)), idx: Uint32Array.from(idx), bones, joint: Uint16Array.from(take(joint, 4)), weight: Uint8Array.from(take(weight, 4)),
    facs: { ...facs, poses } };
}
