// Compiles a crate of rust/ to WebAssembly. Cargo itself knows when nothing changed, and then takes a tenth of a second.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const RUST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../rust");
const made = new Map();
export const forget = () => made.clear(); // before a build that comes after a change
/** The bytes of rust/<name>. */
export function wasm(name) {
  if (made.has(name)) return made.get(name);
  const { RUSTFLAGS, CARGO_ENCODED_RUSTFLAGS, CARGO_TARGET_DIR, CARGO_BUILD_TARGET, ...env } = process.env; // they would take the place of rust/.cargo/config.toml
  try { execFileSync("cargo", ["build", "--release", "--locked", "--quiet", "-p", name], { cwd: RUST, env, stdio: ["ignore", "ignore", "pipe"], windowsHide: true }); }
  catch (e) { throw new Error(e.code === "ENOENT" ? "Rust is missing. Install it from https://rustup.rs, then: rustup target add wasm32-unknown-unknown" : `rust/${name}: ${e.stderr || e}`); }
  const bytes = fs.readFileSync(path.join(RUST, "target/wasm32-unknown-unknown/release", name + ".wasm"));
  made.set(name, bytes); return bytes;
}
