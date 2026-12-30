// The VPN locations that scripts/vpn.ps1 made: one Windows service per location, of which at most one runs. Only traffic to Roblox goes into it.
// A running tunnel whose server is dead still takes that traffic, so Roblox is unreachable then and never sees the normal address.
import { execFile } from "node:child_process";
import { writeFileSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import tls from "node:tls";

const NAME = /^[\w-]{1,28}$/, PRE = "rx-", SERVICE = "WireGuardTunnel$";
/** What it needs from Windows; the test gives its own. */
export const real = {
  /** @param {string} file @param {string[]} args @returns {Promise<string>} */
  run: (file, args) => new Promise((ok, no) => { execFile(join(process.env.SystemRoot ?? "C:\\Windows", "System32", file), args, { windowsHide: true, timeout: 8000, maxBuffer: 4 << 20 }, (e, out) => e ? no(e) : ok(out)); }),
  nets: () => os.networkInterfaces(),
  /** The address of ours that a checked connection to Roblox went out from. @returns {Promise<string>} */
  through: () => new Promise((ok, no) => {
    const s = tls.connect({ host: "www.roblox.com", port: 443, servername: "www.roblox.com", family: 4 }, () => { const from = s.localAddress ?? ""; s.destroy(); ok(from); });
    s.setTimeout(3000, () => s.destroy(new Error("timeout"))); s.on("error", no);
  }),
  /** For the task that connects again when Windows starts. @param {string} name */
  remember: (name) => writeFileSync(join(process.env.ProgramFiles ?? "C:\\Program Files", "RoExtra VPN", "last.txt"), name),
  wait: () => new Promise((ok) => { setTimeout(ok, 250); }),
  now: () => Date.now(),
};
/** @param {typeof real} w Windows shows a tunnel's network only while it runs. */
const running = (w) => Object.keys(w.nets()).filter((n) => n.startsWith(PRE)).map((n) => n.slice(PRE.length));

/** `game`: the Roblox app is open, also when it only sits beside the clock. */
export async function look(w = real) {
  const keys = await w.run("reg.exe", ["query", "HKLM\\SYSTEM\\CurrentControlSet\\Services"]);
  const locations = keys.split(/\r?\n/).map((l) => l.trim().split("\\").pop() ?? "").filter((n) => n.startsWith(SERVICE + PRE)).map((n) => n.slice((SERVICE + PRE).length)).filter((n) => NAME.test(n));
  if (!locations.length) return { locations, on: "", game: false };
  const game = /RobloxPlayerBeta/i.test(await w.run("tasklist.exe", ["/fi", "imagename eq RobloxPlayerBeta.exe", "/fo", "csv", "/nh"]));
  return { locations, on: running(w)[0] ?? "", game };
}
/** Connects one location, or none for "", and comes back once Roblox was reached through it. Throws "no such location", "still on" or "no connection".
 *  @param {string} name */
export async function use(name, w = real) {
  const { locations } = await look(w), end = w.now() + 15_000, sc = (/** @type {string} */ what, /** @type {string} */ n) => w.run("sc.exe", [what, SERVICE + PRE + n]).catch(() => ""); // already so: also an error
  if (name && !locations.includes(name)) throw "no such location";
  if (!locations.length) return look(w);
  w.remember(name ? PRE + name : ""); // first: when this fails, nothing has changed yet
  for (;;) { // one that is still starting has no network yet and refuses to stop: asked again until Windows says 1, stopped
    const state = await Promise.all(locations.map(async (n) => n === name || /: 1 {2}\w/.test(await sc("query", n)) ? "" : n));
    const others = [...new Set([...state.filter(Boolean), ...running(w).filter((n) => n !== name)])];
    if (!others.length) break;
    if (w.now() > end) { w.remember(PRE + others[0]); throw "still on"; } // the caller stays with it, so a restart of Windows must too
    for (const n of others) await sc("stop", n);
    await w.wait();
  }
  if (!name) return look(w);
  if (!running(w).includes(name)) await sc("start", name);
  for (;;) {
    const ours = (w.nets()[PRE + name] ?? []).map((a) => a.address);
    if (ours.length && ours.includes(await w.through().catch(() => ""))) return look(w);
    if (w.now() > end) throw "no connection";
    await w.wait();
  }
}
