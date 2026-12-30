// What goes with a model's triangles (obj.shared.ts): its materials (MTL), and where the camera starts.
import type { Thumb3d, Vec3 } from "./model.shared";
import type { Mesh } from "./obj.shared";

export type Material = { kd: [number, number, number]; map?: string; d: number };
/** Kd is the colour, map_Kd the picture, d how solid it is (Tr = 1 - d). */
export function parseMtl(text: string): Map<string, Material> {
  const out = new Map<string, Material>();
  let cur: Material | null = null;
  for (const raw of text.split("\n")) {
    const line = raw.trim(), sp = line.indexOf(" ");
    if (sp < 0) continue;
    const key = line.slice(0, sp), rest = line.slice(sp + 1).trim(), num = Number(rest);
    if (key === "newmtl") { cur = { kd: [1, 1, 1], d: 1 }; out.set(rest, cur); }
    else if (!cur) continue;
    else if (key === "Kd") { const [r, g, b] = rest.split(/\s+/).map(Number); if ([r, g, b].every(Number.isFinite)) cur.kd = [r!, g!, b!]; }
    else if (key === "map_Kd") cur.map = rest.split(/\s+/).pop();
    else if (key === "d") { if (Number.isFinite(num)) cur.d = num; }
    else if (key === "Tr") { if (Number.isFinite(num)) cur.d = 1 - num; }
  }
  return out;
}

// ── where the camera starts ──
/** Around the middle of the model, from where Roblox's own thumbnail camera looks if we know it. */
export function initialOrbit(mesh: Pick<Mesh, "min" | "max">, cam?: Thumb3d["camera"]) {
  const { min, max } = mesh, center = { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2, z: (min.z + max.z) / 2 };
  const size = Math.max(max.x - min.x, max.y - min.y, max.z - min.z) || 1, dist = size * 2.4;
  if (cam && Number.isFinite(cam.position?.x)) {
    const dx = cam.position.x - center.x, dy = cam.position.y - center.y, dz = cam.position.z - center.z, flat = Math.hypot(dx, dz);
    if (flat > 1e-6) return { center, yaw: Math.atan2(dx, dz), pitch: Math.max(-0.5, Math.min(0.5, Math.atan2(dy, flat))), dist, size };
  }
  return { center, yaw: 0, pitch: 0.1, dist, size };
}
/** How far away the whole box still fits. `aspect` = width / height. The model turns, so the wider of its two sides counts. */
export function fitDistance(min: Vec3, max: Vec3, fovY: number, aspect: number, margin = 1.18): number {
  const wide = Math.max(max.x - min.x, max.z - min.z), t = Math.tan(fovY / 2);
  return Math.max(((max.y - min.y) / 2) * margin / t, (wide / 2) * margin / (t * Math.max(aspect, 0.2)), 1e-3 - wide / 2) + wide / 2;
}
