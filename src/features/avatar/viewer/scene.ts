// From "this avatar" to triangles and pictures: ask Roblox to build it (or reuse what it built), fetch the files, parse them.
import type { Life } from "../net";
import type { RenderResult } from "../api/render";
import { isObj } from "../look/types";
import { Avatar3dError, definitionKey, hashUrl, type RenderBody, type Thumb3d } from "./model.shared";
import { parseMtl, type Material } from "./obj";
import type { Mesh } from "./obj.shared";
import type { ViewerSource } from "./types";

export type Scene = { mesh: Mesh; mats: Map<string, Material>; images: Map<string, ImageBitmap>; /** false: a picture got lost on the way. */ whole: boolean; camera?: Thumb3d["camera"] };
type Render = (ctx: Life, body: RenderBody, stop: () => boolean) => Promise<RenderResult>;

const MB = 1024 * 1024, LIMIT = { manifest: MB / 4, obj: 64 * MB, mtl: MB, image: 16 * MB }, MAX_IMAGES = 200, TIME = 30_000;
/** A file from Roblox's CDN, never more than `max` bytes. */
async function once(hash: string, max: number, signal: AbortSignal): Promise<Blob> {
  const r = await fetch(hashUrl(hash), { credentials: "omit", redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(TIME)]) });
  if (r.status > 499 || r.status === 429) throw new TypeError(`cdn ${r.status}`); // what fetch throws for no answer: to us it is the same
  if (!r.ok || !r.body) throw new Avatar3dError("error", `cdn ${r.status}`);
  const parts: BlobPart[] = [], reader = r.body.getReader();
  for (let left = max; ;) {
    const { value, done } = await reader.read();
    if (done) return new Blob(parts, { type: r.headers.get("content-type") ?? "" });
    if ((left -= value.byteLength) < 0) { void reader.cancel(); throw new Avatar3dError("error", "file too large"); }
    parts.push(value);
  }
}
/** Lost on the way: once more. */
const file: typeof once = (...a) => once(...a).catch(async (e: unknown) => { if (!(e instanceof TypeError)) throw e; await new Promise((go) => { setTimeout(go, 600); }); return once(...a); });
async function manifest(hash: string, signal: AbortSignal): Promise<Thumb3d> {
  const j: unknown = JSON.parse(await (await file(hash, LIMIT.manifest, signal)).text());
  if (!isObj(j) || typeof j.obj !== "string" || !j.obj) throw new Avatar3dError("error", "no obj");
  const p = isObj(j.camera) && isObj(j.camera.position) ? j.camera.position : null;
  return { obj: j.obj, ...(typeof j.mtl === "string" ? { mtl: j.mtl } : {}), ...(p && ["x", "y", "z"].every((k) => Number.isFinite(p[k])) ? { camera: j.camera as Thumb3d["camera"] } : {}) };
}
function closeImages(images: Map<string, ImageBitmap>): void {
  for (const b of images.values()) b.close();
  images.clear();
}
async function build(t: Thumb3d, byGroup: boolean, signal: AbortSignal): Promise<Scene> {
  const [obj, mtl, { parseObj }] = await Promise.all([file(t.obj, LIMIT.obj, signal).then((b) => b.arrayBuffer()), t.mtl ? file(t.mtl, LIMIT.mtl, signal).then((b) => b.text()) : "", import("./obj.shared")]);
  const mats = parseMtl(mtl), images = new Map<string, ImageBitmap>();
  let whole = true, aborted = false;
  const cleanup = () => { aborted = true; closeImages(images); };
  const maps = [...new Set([...mats.values()].flatMap((m) => m.map ?? []))].slice(0, MAX_IMAGES);
  try {
    const [mesh] = await Promise.all([parseObj(new Uint8Array(obj), byGroup, signal), ...maps.map(async (m) => {
      // a missing picture costs its colours, not the model. Upside down here: some browsers ignore WebGL's own flip for bitmaps
      try {
        const bmp = await createImageBitmap(await file(m, LIMIT.image, signal), { imageOrientation: "flipY", premultiplyAlpha: "none", colorSpaceConversion: "none" });
        if (aborted || signal.aborted) bmp.close(); else images.set(m, bmp);
      } catch (e) { whole &&= e instanceof Avatar3dError; }
    })]);
    if (signal.aborted) throw new Avatar3dError("error", "cancelled");
    if (!mesh.tris) throw new Avatar3dError("error", "empty mesh");
    return { mesh, mats, images, whole, ...(t.camera ? { camera: t.camera } : {}) };
  } catch (e) { cleanup(); throw e; }
}

// What Roblox built for a look, for this tab: a reload or the next item with the same look asks for nothing. Key as in 0.8.0.
const TAB = "rx.v3d.done", TAB_MAX = 40;
function tabCache(): Record<string, string> {
  try { const j: unknown = JSON.parse(sessionStorage.getItem(TAB) ?? "{}"); return isObj(j) ? Object.fromEntries(Object.entries(j).filter((e): e is [string, string] => typeof e[1] === "string")) : {}; } catch { return {}; }
}
function remember(key: string, url: string): void {
  const all = Object.entries(tabCache()).filter(([k]) => k !== key);
  try { sessionStorage.setItem(TAB, JSON.stringify(Object.fromEntries([...all.slice(1 - TAB_MAX), [key, url]]))); } catch { /* storage blocked: only slower */ }
}

const MAX_SCENES = 6;
type Entry = { scene: Promise<Scene>; value: Scene | null; users: number; stop: AbortController; done: boolean };
export function makeScenes(ctx: Life, render: Render) {
  const open = new Map<string, Entry>(); // oldest first
  const dispose = (x: Entry) => { if (x.value) { closeImages(x.value.images); x.value = null; } };
  ctx.signal.addEventListener("abort", () => { for (const x of open.values()) { x.stop.abort(); dispose(x); } open.clear(); }, { once: true });
  async function thumbFor(source: ViewerSource, stop: AbortSignal): Promise<Thumb3d> {
    if (typeof source === "string") return manifest(source, stop);
    const key = definitionKey(source), known = tabCache()[key];
    if (known) try { return await manifest(known, stop); } catch { /* its address ran out: build it again */ }
    const r = await render(ctx, source, () => stop.aborted);
    if ("url" in r) { const t = await manifest(r.url, stop); remember(key, r.url); return t; }
    throw new Avatar3dError(r.fail === "login" || r.fail === "rate" ? r.fail : "error", `render ${r.fail}`, r.retryAfter);
  }
  /** Views of the same look share one. release(): when the last one goes before it is ready, everything for it stops. */
  return (source: ViewerSource, byGroup: boolean): { scene: Promise<Scene>; release(): void } => {
    const key = (typeof source === "string" ? source : definitionKey(source)) + (byGroup ? "#g" : "");
    let e = open.get(key);
    if (!e) {
      const stop = new AbortController(), sig = AbortSignal.any([stop.signal, ctx.signal]);
      const made: Entry = e = { value: null, users: 0, stop, done: false, scene: thumbFor(source, sig).then((t) => build(t, byGroup, sig)) };
      const drop = () => { if (open.get(key) === made) open.delete(key); };
      made.scene.then((s) => { made.done = true; made.value = s; if (!s.whole) drop(); if (made.users <= 0 && open.get(key) !== made) dispose(made); }, drop); // the next view asks again for what is missing
    }
    const mine = e;
    mine.users++;
    open.delete(key); open.set(key, mine);
    for (const [k, x] of open) if (open.size > MAX_SCENES && x.done && !x.users) { open.delete(k); dispose(x); }
    let held = true;
    return { scene: mine.scene, release() {
      if (!held) return;
      held = false;
      if (--mine.users <= 0) {
        if (!mine.done) { mine.stop.abort(); if (open.get(key) === mine) open.delete(key); }
        else if (open.get(key) !== mine) dispose(mine);
        else if (open.size > MAX_SCENES) { open.delete(key); dispose(mine); }
      }
    } };
  };
}
