// Paints clothes and body textures into one picture per body, on flat helper meshes from Roblox's installation: the same steps Roblox takes. The
// picture is see-through where the body's own colour shows. Everything is mixed in the colours of the files (sRGB), as Roblox does.
// The work is done in Rust (rust/engine/src/paint.rs).
import { CAP } from "./caps";
import type { Mesh } from "./mesh";
import type { Pixels } from "./files";
import { run } from "./rust";

/** Dots of the canvas a mesh is laid on: left, top, width and height at size 1. */
export type Area = [number, number, number, number];
/** Roblox's own layout for the R15 body. */
export const ATLAS15 = { w: 916, h: 568, torso: [0, 0, 388, 272] as Area, leftArm: [388, 0, 264, 284] as Area, rightArm: [652, 0, 264, 284] as Area, leftLeg: [388, 284, 264, 284] as Area, rightLeg: [652, 284, 264, 284] as Area };
export const ATLAS6 = { w: 1024, h: 512 };
/** What is painted on lies in Rust, one at a time: from `canvas` to `finish` nothing may wait. */
export type Canvas = { w: number; h: number; scale: number };
export function canvas(w: number, h: number, scale: number): Canvas { run("canvas", [], w * scale, h * scale); return { w: w * scale, h: h * scale, scale }; }
/** Colour times alpha, four bytes per dot. */
export const finish = (): Uint8Array => run<[Uint8Array]>("finish", [])[0];
const dots = (p: Pixels) => new Uint8Array(p.data.buffer, p.data.byteOffset, p.data.length), on = (c: Canvas, a: Area) => Float64Array.from(a, (v) => v * c.scale);

/** Lays a picture over areas, each by a helper mesh: its places are dots from the bottom left of the area. */
export function lay(c: Canvas, p: Pixels, areas: [Area, Mesh][]): void { run("lay", [dots(p), ...areas.flatMap(([a, m]) => [on(c, a), m.pos, m.uv, m.idx])], c.scale, p.w, p.h, areas.length); }
/** Lays a picture over a rectangle. `turned`: a quarter turn, as R6 has its torso. */
export function sheet(c: Canvas, area: Area, p: Pixels, turned = false): void { run("sheet", [dots(p), on(c, area)], p.w, p.h, Number(turned)); }
/** Lays a body part's own picture over the dots its triangles use, a little wider so no seam shows. False when its triangles lie on each other so often that it isn't worth the time. */
export function over(c: Canvas, area: Area, m: Mesh, p: Pixels): boolean { return !!run<[Uint8Array]>("over", [dots(p), on(c, area), m.uv, m.idx], p.w, p.h, CAP.painted)[0][0]; }

/** Two sRGB colours, how different they look (CIE 1976). */
export function difference(a: number[], b: number[]): number {
  const lab = (c: number[]) => { const [r, g, l] = c.map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4) as [number, number, number], f = (t: number) => t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
    const x = f((0.4124 * r + 0.3576 * g + 0.1805 * l) / 0.95047), y = f(0.2126 * r + 0.7152 * g + 0.0722 * l), z = f((0.0193 * r + 0.1192 * g + 0.9505 * l) / 1.08883); return [116 * y - 16, 500 * (x - y), 200 * (y - z)]; };
  const p = lab(a), q = lab(b); return Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!, p[2]! - q[2]!);
}
