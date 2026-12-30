// Reads a whole Roblox model file (.rbxm and .rbxmx) with the values the figure needs: numbers, places, colours, curves, links between objects.
// Format: rbx-dom's docs/attributes.md and docs/xml.md; Rust reads the binary one (rust/engine/src/model.rs). The file comes from whoever made the item:
// every read is checked, sizes are capped before memory is taken, scripts are data like everything else.
import { CAP } from "./caps";
import { run } from "./rust";

/** A place: x y z, then the 3x3 turn row by row, in the order of Roblox's CFrame:GetComponents(). */
export type CF = number[];
export type Value = string | number | boolean | number[] | Uint8Array | Inst | null;
export type Inst = { cls: string; name: string; props: Map<string, Value>; kids: Inst[]; up: Inst | null };

const bad = (what: string) => new Error(`Broken model file: ${what}`);

/** Older names of the same thing. */
const SAME: Record<string, string> = { size: "Size", Color3uint8: "Color", shape: "Shape", TextureContent: "TextureId", TextureID: "TextureId", MeshContent: "MeshId", CageMeshContent: "CageMeshId", ReferenceMeshContent: "ReferenceMeshId", ColorMapContent: "ColorMap", NormalMapContent: "NormalMap", MetalnessMapContent: "MetalnessMap",
  RoughnessMapContent: "RoughnessMap", EmissiveMaskContent: "EmissiveMask", FaceControlsContent: "FaceControls", ImageContent: "Image", AudioContent: "SoundId" };
/** Texts that are really bytes. */
const BYTES = /^(?:AttributesSerialize|ValuesAndTimes|Tags|.*Serialize[d]?|HSRData.*|FACSDataLite|WrapDeformer.*|PhysicsData|.*Mesh[Dd]ata.*|.*Grid.*)$/;
const NONE = new Uint8Array();
const put = (i: Inst, name: string, v: Value, key = SAME[name] ?? name) => {
  if (name === "Name") { if (typeof v === "string") i.name = v; return; }
  if (v === NONE || v === "" && typeof i.props.get(key) === "string") return; // the new name is there but empty: the old one has it
  i.props.set(key, v);
};
const make = (cls: string): Inst => ({ cls, name: cls, props: new Map(), kids: [], up: null });
const hang = (kid: Inst, up: Inst | null, roots: Inst[]) => { kid.up = up; (up ? up.kids : roots).push(kid); };
/** Every object that hangs somewhere can be reached from the top, in a few steps. One inside itself can't. */
function whole(roots: Inst[], hung: number): Inst[] {
  let n = 0, deep = 0; for (let l = roots; l.length; l = l.flatMap((i) => i.kids)) { n += l.length; if (++deep > CAP.depth) throw bad("too deep"); }
  if (n !== hung) throw bad("an object inside itself"); return roots;
}

const text = new TextDecoder();
/** A file as Rust gives it (rust/engine/src/model.rs says what is in each list). */
type Lists = [words: Uint8Array, groups: Uint32Array, hung: Uint32Array, columns: Uint32Array, nums: Float64Array, spans: Uint32Array];
/** What the values of a column are, in the order of model.rs. Up to LIST: where they lie, in `words` or in `nums`. */
const WORDS = 0, SHARED = 2, LIST = 3, NUMBER = 4, YES = 5, NOWHERE = 2 ** 32 - 1;
const isBinary = (b: Uint8Array): boolean => text.decode(b.subarray(0, 40)).trimStart().startsWith("<roblox!");
function binary(b: Uint8Array): Inst[] {
  const [words, groups, hung, columns, nums, spans] = run<Lists>("model", [b], CAP.bytes, CAP.objects, CAP.values, CAP.depth), all: Inst[] = [], first: number[] = [], roots: Inst[] = [], word = (at: number, n: number) => text.decode(words.subarray(at, at + n));
  for (let g = 0; g < groups.length; g += 3) { const cls = word(groups[g]!, groups[g + 1]!); first.push(all.length); for (let n = groups[g + 2]!; n; n--) all.push(make(cls)); }
  for (let i = 0; i < hung.length; i += 2) hang(all[hung[i]!]!, all[hung[i + 1]!] ?? null, roots);
  for (let c = 0; c < columns.length; c += 5) {
    const g = columns[c]!, name = word(columns[c + 1]!, columns[c + 2]!), kind = columns[c + 3]!, from = columns[c + 4]!, key = SAME[name], raw = kind === SHARED || kind === WORDS && BYTES.test(name);
    const value = (i: number): Value => {
      if (kind > LIST) { const v = nums[i]!; return kind === NUMBER ? v : kind === YES ? v > 0 : all[v] ?? null; }
      const at = spans[i * 2]!, n = spans[i * 2 + 1]!; if (at === NOWHERE) return null;
      return kind === LIST ? Array.from(nums.subarray(at, at + n)) : raw ? n ? words.subarray(at, at + n) : NONE : word(at, n);
    };
    for (let i = 0, o = first[g]!, n = groups[g * 3 + 2]!; i < n; i++) put(all[o + i]!, name, value(from + i), key);
  }
  return roots;
}

// ── XML ──
const ENTITY: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
const plain = (s: string) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (m, h, d, n) => h ? String.fromCodePoint(parseInt(h, 16)) : d ? String.fromCodePoint(Number(d)) : ENTITY[n] ?? m);
const base64 = (s: string) => Uint8Array.from(atob(s.replace(/\s+/g, "")), (c) => c.charCodeAt(0));
const PLACE = ["X", "Y", "Z", "R00", "R01", "R02", "R10", "R11", "R12", "R20", "R21", "R22"];
type Tag = { tag: string; name: string; own: Map<string, string>; text: string };
function xmlValue(t: Tag, prop: string, shared: Map<string, Uint8Array>): Value | undefined | { ref: string } {
  const s = t.text.trim(), n = (k: string) => Number(t.own.get(k) ?? 0), nums = () => s.split(/\s+/).filter(Boolean).map(Number);
  switch (t.tag) {
    case "string": case "ProtectedString": return BYTES.test(prop) ? base64(s) : t.text;
    case "BinaryString": return base64(s);
    case "SharedString": return shared.get(s) ?? null;
    case "bool": return s === "true";
    case "int": case "int64": case "float": case "double": case "token": case "BrickColor": return s === "INF" ? Infinity : s === "-INF" ? -Infinity : Number(s) || 0;
    case "Color3uint8": { const v = Number(s) >>> 0; return [(v >> 16 & 255) / 255, (v >> 8 & 255) / 255, (v & 255) / 255]; }
    case "Color3": if (!t.own.size) { const v = Number(s) >>> 0; return [(v >> 16 & 255) / 255, (v >> 8 & 255) / 255, (v & 255) / 255]; } return [n("R"), n("G"), n("B")];
    case "Vector3": return [n("X"), n("Y"), n("Z")];
    case "Vector2": return [n("X"), n("Y")];
    case "CoordinateFrame": case "OptionalCoordinateFrame": return PLACE.map(n);
    case "Content": case "ContentId": return (t.own.get("url") ?? t.own.get("uri") ?? "").trim();
    case "NumberSequence": case "ColorSequence": case "NumberRange": return nums();
    case "Ref": return { ref: s };
    default: return undefined;
  }
}
function xml(s: string): Inst[] {
  const roots: Inst[] = [], ids = new Map<string, Inst>(), links: [Inst, string, string][] = [], shared = new Map<string, Uint8Array>(), waiting: [Inst, string, Tag][] = [];
  const re = /<!\[CDATA\[([\s\S]*?)(?:\]\]>|$)|<!--[\s\S]*?(?:-->|$)|<\?[\s\S]*?(?:\?>|$)|<(\/?)([\w.:-]+)(?![\w.:-])([^<>]*?)(\/?)>|([^<]+)/g;
  let at = null as Inst | null, prop: Tag | null = null, inner: string | null = null, props = false, count = 0;
  const attr = (a: string, k: string) => plain(new RegExp(`\\b${k}\\s*=\\s*"([^"]*)"`).exec(a)?.[1] ?? "");
  for (let m: RegExpExecArray | null; (m = re.exec(s));) {
    const [, cdata, close, tag, attrs = "", self, chars] = m, words = cdata ?? (chars === undefined ? undefined : plain(chars));
    if (words !== undefined) { if (prop) { if (inner) prop.own.set(inner, (prop.own.get(inner) ?? "") + words); else prop.text += words; } continue; }
    if (!tag) continue;
    if (tag === "Item") {
      if (close) { at = at?.up ?? null; continue; }
      if (++count > CAP.objects) throw bad("objects");
      const i = make(attr(attrs, "class")); hang(i, at, roots); ids.set(attr(attrs, "referent"), i); if (!self) at = i;
    } else if (tag === "Properties") props = !close && !self;
    else if (tag === "SharedString" && !props) { if (close) { if (prop) shared.set(prop.name, base64(prop.text)); prop = null; } else prop = { tag, name: attr(attrs, "md5"), own: new Map(), text: "" }; }
    else if (props && !prop) { if (close) continue; prop = { tag, name: attr(attrs, "name"), own: new Map(), text: "" }; if (self) { if (at) waiting.push([at, prop.name, prop]); prop = null; } }
    else if (prop) {
      if (close && tag === prop.tag && !inner) { if (at) waiting.push([at, prop.name, prop]); prop = null; } else if (close) inner = null; else if (!self && !(prop.tag === "OptionalCoordinateFrame" && tag === "CFrame")) { inner = tag; prop.own.set(tag, ""); }
    }
  }
  if (at) throw bad("cut off");
  for (const [i, name, t] of waiting) { const v = xmlValue(t, name, shared); if (v && typeof v === "object" && "ref" in v) links.push([i, name, v.ref]); else if (v !== undefined) put(i, name, v); }
  for (const [i, name, ref] of links) put(i, name, ids.get(ref) ?? null);
  return whole(roots, count);
}

/** The objects at the top of the file. */
export function readModel(b: Uint8Array): Inst[] {
  if (b.length > CAP.bytes) throw bad("too big");
  if (isBinary(b)) return binary(b);
  if (/^\s*<(?:roblox|\?xml)/.test(text.decode(b.subarray(0, 40)))) return xml(text.decode(b));
  throw bad("not a model");
}

/** What Rust reads a file from: the file itself, or its lists when it is one that is read here. */
export function forRust(b: Uint8Array): Uint8Array[] | Lists {
  if (b.length > CAP.bytes) throw bad("too big"); if (isBinary(b)) return [b];
  const all = [...within(readModel(b))], seen = new Map<string | Uint8Array, [number, number]>(), at = new Map(all.map((i, n) => [i, n])), parts: Uint8Array[] = [], groups: number[] = [], hung: number[] = [], columns: number[] = [], nums: number[] = [], spans: number[] = []; let long = 0;
  // each once: many objects can share one long value, and a copy for each would be far larger than the file
  const word = (w: string | Uint8Array): [number, number] => { let on = seen.get(w); if (!on) { const p = typeof w === "string" ? new TextEncoder().encode(w) : w; parts.push(p); seen.set(w, on = [long, p.length]); long += p.length; } return on; };
  all.forEach((i, n) => {
    groups.push(...word(i.cls), 1); hung.push(n, i.up ? at.get(i.up)! : NOWHERE);
    for (const [k, v] of [["Name", i.name] as const, ...i.props]) { // yes and no, and links between objects: nobody there asks for them
      if (typeof v === "number") { columns.push(n, ...word(k), NUMBER, nums.length); nums.push(v); }
      else if (Array.isArray(v)) { columns.push(n, ...word(k), LIST, spans.length / 2); spans.push(nums.length, v.length); for (const x of v) nums.push(x); }
      else if (typeof v === "string" || v instanceof Uint8Array) columns.push(n, ...word(k), WORDS, spans.length / 2), spans.push(...word(v));
    }
  });
  const words = new Uint8Array(long); let o = 0; for (const p of parts) { words.set(p, o); o += p.length; }
  return [words, Uint32Array.from(groups), Uint32Array.from(hung), Uint32Array.from(columns), Float64Array.from(nums), Uint32Array.from(spans)];
}

// ── asking ──
export const num = (i: Inst, k: string, or = 0): number => { const v = i.props.get(k); return typeof v === "number" ? v : or; };
export const str = (i: Inst, k: string): string => { const v = i.props.get(k); return typeof v === "string" ? v : ""; };
export const yes = (i: Inst, k: string, or = false): boolean => { const v = i.props.get(k); return typeof v === "boolean" ? v : or; };
export const list = (i: Inst, k: string, or: number[]): number[] => { const v = i.props.get(k); return Array.isArray(v) ? v : or; };
export const bytes = (i: Inst, k: string): Uint8Array | null => { const v = i.props.get(k); return v instanceof Uint8Array ? v : null; };
export const link = (i: Inst, k: string): Inst | null => { const v = i.props.get(k); return v && typeof v === "object" && "kids" in v ? v : null; };
export const kidOf = (i: Inst, ...cls: string[]): Inst | undefined => i.kids.find((k) => cls.includes(k.cls));
export function* within(roots: Iterable<Inst>): Generator<Inst> { const todo = [...roots].reverse(); for (let i; (i = todo.pop());) { yield i; for (let k = i.kids.length; k--;) todo.push(i.kids[k]!); } }

/** A file of Roblox's installation: a plain way to it, so a stranger's file can't ask for anything else of ours. */
const OWN = /^[\w-]+(?:\/[\w-]+)*\.\w+$/;
/** The number in any of the ways a file names another file; a text for one inside Roblox's installation ("avatar/heads/head.mesh"). */
export function fileOf(uri: string): number | string | null {
  const s = uri.trim(), own = /^rbxasset:\/\/(.+)$/i.exec(s); if (own) { const name = own[1]!.replace(/\\/g, "/").toLowerCase(); return OWN.test(name) ? name : null; }
  const n = /^(?:rbxassetid:\/\/|rbxthumb:.*?\bid=)?(\d+)$/i.exec(s)?.[1] ?? /^rbxassetid:\/\/(\d+)/i.exec(s)?.[1] ?? /^https?:\/\/[^/]*roblox\.com\/.*?\bid=(\d+)/i.exec(s)?.[1] ?? /^https?:\/\/[^/]*roblox\.com\/(?:library|catalog|asset|item)\/(\d+)/i.exec(s)?.[1];
  return n && Number(n) > 0 && Number.isSafeInteger(Number(n)) ? Number(n) : null;
}
