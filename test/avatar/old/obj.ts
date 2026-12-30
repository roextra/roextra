// The TypeScript that rust/viewer/src/obj.rs took the place of. Only the tests use it: Rust must give the same.
import { Avatar3dError, type Vec3 } from "../../../src/features/avatar/viewer/model.shared";
import type { Batch, Mesh } from "../../../src/features/avatar/viewer/obj.shared";

/** Faces that meet at more than this keep a hard edge: boxes stay boxy, spheres go smooth. */
export const CREASE_DEG = 60;
/** A real avatar has a few tens of thousands of triangles. */
export const OBJ_LIMITS = { chars: 64 * 1024 * 1024, verts: 1_000_000, tris: 1_000_000, weldScan: 64 } as const;
const STEP = 4096;
const tooBig = () => new Avatar3dError("error", "mesh too large");

type N3 = [number, number, number];
type Raw = { v: number[]; vcol: number[]; vt: number[]; vn: number[]; /** per triangle: 3 x (point, uv, normal), 0-based, -1 = none */ T: number[]; /** per triangle: its batch */ TG: number[]; names: string[]; colMax: number };

function* readLines(text: string, byGroup: boolean): Generator<void, Raw> {
  const v: number[] = [], vcol: number[] = [], vt: number[] = [], vn: number[] = [], T: number[] = [], TG: number[] = [];
  let group = "", material = "", cur = 0, colMax = 0, lines = 0;
  const keyOf = () => byGroup ? `${group}\u0001${material}` : material, names = [keyOf()], ids = new Map([[names[0]!, 0]]);
  const pick = () => { const k = keyOf(); let g = ids.get(k); if (g === undefined) { g = names.length; names.push(k); ids.set(k, g); } cur = g; };
  const index = (s: string | undefined, len: number) => { const n = s ? parseInt(s, 10) : NaN; return Number.isNaN(n) ? -1 : n < 0 ? len + n : n - 1; };
  for (let at = 0; at < text.length;) {
    let end = text.indexOf("\n", at);
    if (end < 0) end = text.length;
    const line = text.slice(at, end).trim();
    at = end + 1;
    if (++lines % STEP === 0) yield;
    if (!line || line[0] === "#") continue;
    const p = line.split(/\s+/), k = p[0];
    if (k === "v") {
      if (v.length >= OBJ_LIMITS.verts * 3) throw tooBig();
      v.push(+p[1]!, +p[2]!, +p[3]!);
      const c = p.length >= 7 ? [+p[4]!, +p[5]!, +p[6]!] : null;
      if (c?.every(Number.isFinite)) { vcol.push(c[0]!, c[1]!, c[2]!); colMax = Math.max(colMax, ...c); } else vcol.push(1, 1, 1);
    } else if (k === "vt") { if (vt.length >= OBJ_LIMITS.verts * 2) throw tooBig(); vt.push(+p[1]!, +(p[2] ?? 0)); }
    else if (k === "vn") { if (vn.length >= OBJ_LIMITS.verts * 3) throw tooBig(); vn.push(+p[1]!, +p[2]!, +p[3]!); }
    else if (k === "usemtl") { material = p.slice(1).join(" "); pick(); }
    else if (byGroup && (k === "g" || k === "o")) { group = p.slice(1).join(" "); pick(); }
    else if (k === "f" && p.length >= 4) {
      if (TG.length + p.length - 3 > OBJ_LIMITS.tris) throw tooBig();
      const c = p.slice(1).map((s): N3 => { const [a, b, n] = s.split("/"); return [index(a, v.length / 3), index(b, vt.length / 2), index(n, vn.length / 3)]; });
      for (let i = 1; i + 1 < c.length; i++) {
        const tri = [c[0]!, c[i]!, c[i + 1]!];
        if (tri.some((x) => x[0] < 0 || x[0] * 3 + 2 >= v.length)) continue;
        for (const x of tri) T.push(...x);
        TG.push(cur);
      }
    }
  }
  return { v, vcol, vt, vn, T, TG, names, colMax };
}

/** Normals for corners the file gives none for. */
function* makeSmooth({ v, T, TG }: Raw, crease: number, FA: Float32Array, FN: Float32Array, flat: Uint8Array): Generator<void, (t: number, c: number) => N3> {
  // points at the same place count as one, so seams between faces are smooth too
  const nV = v.length / 3, weld = new Int32Array(nV), keys = new Map<string, number>(), around = new Map<number, number[]>();
  for (let i = 0; i < nV; i++) {
    if (i % STEP === 0) yield;
    const key = `${Math.round(v[i * 3]! * 1e4)},${Math.round(v[i * 3 + 1]! * 1e4)},${Math.round(v[i * 3 + 2]! * 1e4)}`;
    let w = keys.get(key);
    if (w === undefined) keys.set(key, w = keys.size);
    weld[i] = w;
  }
  for (let t = 0; t < TG.length; t++) {
    if (t % STEP === 0) yield;
    for (let c = 0; c < 3; c++) { const w = weld[T[t * 9 + c * 3]!]!, l = around.get(w); if (!l) around.set(w, [t]); else if (l.at(-1) !== t) l.push(t); }
  }
  const cos = Math.cos((crease * Math.PI) / 180), whole = new Map<number, N3>();
  const add = (s: N3, u: number) => { s[0] += FA[u * 3]!; s[1] += FA[u * 3 + 1]!; s[2] += FA[u * 3 + 2]!; };
  return (t, c) => {
    const w = weld[T[t * 9 + c * 3]!]!, list = around.get(w)!, face: N3 = [FN[t * 3]!, FN[t * 3 + 1]!, FN[t * 3 + 2]!];
    let s: N3 = [0, 0, 0];
    if (list.length > OBJ_LIMITS.weldScan) {
      // one point shared by very many triangles: one sum for all of them, or this would take the square of their number
      const known = whole.get(w);
      if (known) s = known; else { for (const u of list) if (!flat[u]) add(s, u); whole.set(w, s); }
    } else for (const u of list) if (!flat[u] && (flat[t] || face[0] * FN[u * 3]! + face[1] * FN[u * 3 + 1]! + face[2] * FN[u * 3 + 2]! >= cos)) add(s, u);
    const l = Math.hypot(...s);
    return l > 1e-12 ? [s[0] / l, s[1] / l, s[2] / l] : face;
  };
}

function* work(text: string, crease: number, byGroup: boolean): Generator<void, Mesh> {
  if (text.length > OBJ_LIMITS.chars) throw tooBig();
  const raw = yield* readLines(text, byGroup), { v, vcol, vt, vn, T, TG, names } = raw, n = TG.length;
  const colors = raw.colMax > 1.5 ? 1 / 255 : 1; // some files write 0-255
  const hasNormal = (i: number) => i >= 0 && i * 3 + 2 < vn.length && Math.hypot(vn[i * 3]!, vn[i * 3 + 1]!, vn[i * 3 + 2]!) > 1e-6;
  const FA = new Float32Array(n * 3), FN = new Float32Array(n * 3), flat = new Uint8Array(n); // face normals by area, by length 1; no area at all
  let need = false;
  for (let t = 0; t < n; t++) {
    if (t % STEP === 0) yield;
    const [a, b, c] = [T[t * 9]! * 3, T[t * 9 + 3]! * 3, T[t * 9 + 6]! * 3] as N3;
    const ux = v[b]! - v[a]!, uy = v[b + 1]! - v[a + 1]!, uz = v[b + 2]! - v[a + 2]!, wx = v[c]! - v[a]!, wy = v[c + 1]! - v[a + 1]!, wz = v[c + 2]! - v[a + 2]!;
    const f: N3 = [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx], l = Math.hypot(...f);
    FA.set(f, t * 3);
    if (l > 1e-12) FN.set([f[0] / l, f[1] / l, f[2] / l], t * 3); else { FN[t * 3 + 1] = 1; flat[t] = 1; }
    need ||= !(hasNormal(T[t * 9 + 2]!) && hasNormal(T[t * 9 + 5]!) && hasNormal(T[t * 9 + 8]!));
  }
  const smooth = need ? yield* makeSmooth(raw, crease, FA, FN, flat) : null;
  const min = { x: Infinity, y: Infinity, z: Infinity }, max = { x: -Infinity, y: -Infinity, z: -Infinity };
  const count = names.map(() => 0);
  for (const g of TG) count[g]!++;
  const data = count.map((k) => new Float32Array(k * 24)), cols = count.map((k) => new Float32Array(k * 9)), colored = names.map(() => false), at = names.map(() => 0);
  for (let t = 0; t < n; t++) {
    if (t % STEP === 0) yield;
    const g = TG[t]!;
    for (let c = 0; c < 3; c++) {
      const p = T[t * 9 + c * 3]! * 3, uv = T[t * 9 + c * 3 + 1]! * 2, i = T[t * 9 + c * 3 + 2]!, k = at[g]!++;
      const x = v[p]!, y = v[p + 1]!, z = v[p + 2]!, hasUv = uv >= 0 && uv + 1 < vt.length;
      if (x < min.x) min.x = x; if (y < min.y) min.y = y; if (z < min.z) min.z = z;
      if (x > max.x) max.x = x; if (y > max.y) max.y = y; if (z > max.z) max.z = z;
      const N: N3 = hasNormal(i) ? [vn[i * 3]!, vn[i * 3 + 1]!, vn[i * 3 + 2]!] : smooth!(t, c);
      data[g]!.set([x, y, z, ...N, hasUv ? vt[uv]! : 0, hasUv ? vt[uv + 1]! : 0], k * 8);
      const rgb: N3 = [vcol[p]! * colors, vcol[p + 1]! * colors, vcol[p + 2]! * colors];
      cols[g]!.set(rgb, k * 3);
      if (Math.min(...rgb) < 0.995) colored[g] = true;
    }
  }
  const batches = names.flatMap((key, g): Batch[] => {
    if (!count[g]) return [];
    const cut = byGroup ? key.indexOf("\u0001") : -1;
    return [{ material: key.slice(cut + 1), data: data[g]!, count: count[g]! * 3, ...(colored[g] ? { colors: cols[g]! } : {}), ...(cut >= 0 ? { group: key.slice(0, cut) } : {}) }];
  });
  return { batches, min, max, tris: n };
}

/** All at once. `byGroup`: also split by the file's groups, so one accessory can be moved by itself. */
export function parseObj(text: string, crease = CREASE_DEG, byGroup = false): Mesh {
  const g = work(text, crease, byGroup);
  for (;;) { const r = g.next(); if (r.done) return r.value; }
}
