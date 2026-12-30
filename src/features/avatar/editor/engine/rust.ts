// The door to our Rust (rust/engine). It starts with the first work.
import code from "rx:rust/engine";
import { call, type Data, type Rust } from "../../../../core/rust";
export { words, type Data } from "../../../../core/rust";

type Work = "bake" | "beside" | "makeup" | "canvas" | "lay" | "sheet" | "over" | "finish" | "skin" | "fit" | "covered" | "bare" | "layer" | "body" | "model" | "clip" | "mesh";
let rust: Rust<Work> | null = null;

/** Throws when a file is broken. After anything Rust didn't expect its memory can't be trusted: the next work gets a new one. */
export function run<T extends Data[]>(work: Work, data: Data[], ...n: number[]): T {
  rust ??= new WebAssembly.Instance(new WebAssembly.Module(code)).exports as unknown as Rust<Work>;
  try { return call(rust, work, data, ...n) as T; } catch (e) { if ((e as Error).constructor !== Error) rust = null; throw e; }
}
