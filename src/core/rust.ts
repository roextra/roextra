// Hands whole arrays to one of our Rust crates (rust/), compiled to WebAssembly, has one work done there and takes whole arrays back.

/** The order is that of `Data` in rust/shared/src/desk.rs. */
const KINDS = [Uint8Array, Uint16Array, Uint32Array, Float32Array, Float64Array] as const;
export type Data = Uint8Array | Uint16Array | Uint32Array | Float32Array | Float64Array;
type Desk = { memory: WebAssembly.Memory; give(kind: number, length: number): number; kind(i: number): number; long(i: number): number; at(i: number): number; clear(): void };
/** What a crate gives JavaScript: `shared::works!` in its lib.rs. */
export type Rust<Work extends string> = Desk & Record<Work, (...n: number[]) => number>;

/** Throws when what it was given is broken: an Error with the reason. Anything else that is thrown (it stopped in the middle of its work) means that its memory can't be trusted any more. */
export function call<W extends string>(r: Rust<W>, work: W, data: Data[], ...n: number[]): Data[] {
  // by name: what a content script fetches in Firefox belongs to the page, and is no `instanceof` of ours
  for (const d of data) { const kind = KINDS.findIndex((K) => K.name === d[Symbol.toStringTag]), at = r.give(kind, d.length); new KINDS[kind]!(r.memory.buffer, at, d.length).set(d); }
  const bad = r[work](...n), out: Data[] = []; for (let i = 0, k; (k = KINDS[r.kind(i)]); i++) out.push(new k(r.memory.buffer, r.at(i), r.long(i)).slice()); r.clear();
  if (bad) throw new Error(new TextDecoder().decode(out[0] as Uint8Array)); return out;
}
/** Words that lie one after the other, and where each ends. */
export function words(all: Uint8Array, ends: Uint32Array): string[] { const text = new TextDecoder(); return Array.from(ends, (e, i) => text.decode(all.subarray(i && ends[i - 1], e))); }
