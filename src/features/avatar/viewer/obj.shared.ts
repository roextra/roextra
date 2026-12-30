// Roblox's 3D files (OBJ) into triangles. Rust does it (rust/viewer/src/obj.rs), in steps: here on Roblox's own pages there is no helper thread, and a big or hostile file must
// never freeze the page. A file of its own, because the compiled Rust is larger than the rest of the viewer. Limits on size (there) and on time.
import code from "rx:rust/viewer";
import { call, words, type Data, type Rust } from "../../../core/rust";
import { Avatar3dError, type Vec3 } from "./model.shared";

/** One draw: triangles as [x,y,z, nx,ny,nz, u,v] per corner, and r,g,b per corner when the file has colours. */
export type Batch = { material: string; data: Float32Array; count: number; colors?: Float32Array; group?: string };
export type Mesh = { batches: Batch[]; min: Vec3; max: Vec3; tris: number };

/** Faces that meet at more than this keep a hard edge: boxes stay boxy, spheres go smooth. */
const CREASE_DEG = 60;
let made: Promise<WebAssembly.Module> | undefined;
/** In slices of about 8 ms, with room for the page in between. `byGroup`: also split by the file's groups, so one accessory can be moved by itself. Stops with `signal`, and after `maxMs` of work. */
export async function parseObj(file: Uint8Array, byGroup: boolean, signal: AbortSignal, maxMs = 6000, crease = CREASE_DEG): Promise<Mesh> {
  const { exports } = await WebAssembly.instantiate(await (made ??= WebAssembly.compile(code).catch((e: unknown) => { made = undefined; throw e; }))), rust = exports as unknown as Rust<"open" | "more">; // each file has its own, so its memory goes with it
  let out: Data[] = [], spent = 0;
  try {
    for (call(rust, "open", [file], Number(byGroup), Math.cos((crease * Math.PI) / 180), Math.random()); ;) {
      if (signal.aborted) throw new Avatar3dError("error", "cancelled");
      const from = performance.now();
      do out = call(rust, "more", []); while (!out.length && performance.now() - from < 8);
      if (out.length) break;
      if ((spent += performance.now() - from) > maxMs) throw new Error("it takes too long");
      await new Promise((r) => setTimeout(r));
    }
  } catch (e) { throw e instanceof Avatar3dError ? e : new Avatar3dError("error", "mesh too large"); }
  const [names, ends, of, box, ...lists] = out as [Uint8Array, Uint32Array, Uint32Array, Float64Array, ...Float32Array[]], [x, y, z, X, Y, Z] = box as unknown as [number, number, number, number, number, number], called = words(names, ends); let tris = 0;
  const batches = Array.from({ length: of.length / 2 }, (_, i): Batch => {
    const data = lists[i * 2]!, colors = lists[i * 2 + 1]!, count = data.length / 8; tris += count / 3;
    return { material: called[of[i * 2 + 1]!]!, data, count, ...(colors.length ? { colors } : {}), ...(byGroup ? { group: called[of[i * 2]!]! } : {}) };
  });
  return { batches, min: { x, y, z }, max: { x: X, y: Y, z: Z }, tris };
}
