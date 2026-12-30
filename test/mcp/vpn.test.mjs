// The PC's part of the VPN per account: scripts/oc/vpn.mjs with a pretend Windows, and what scripts/vpn.ps1 would write. No service, network or real key is touched.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { look, use } from "../../scripts/oc/vpn.mjs";

/** `sick`: "dead" connects but reaches nothing, "leak" reaches Roblox past the tunnel, "stuck" never stops, "slow" is still starting for a second: no network yet, and it takes no stop. */
function windows({ has = ["Canada", "Japan"], on = [], sick = "", game = false } = {}) {
  const w = { log: [], on: new Set(on), last: null, t: 0,
    run: async (file, args) => {
      if (file === "reg.exe") return ["", "HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Services\\Tailscale", ...has.map((n) => `HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Services\\WireGuardTunnel$rx-${n}`), "HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Services\\WireGuardTunnel$office"].join("\r\n");
      if (file === "tasklist.exe") return game ? '"RobloxPlayerBeta.exe","1","Console","1","1 K"' : "INFO: No tasks";
      const [what, service] = args, name = service.replace("WireGuardTunnel$rx-", "");
      const starting = sick === "slow" && name === "Japan" && w.t < 1000;
      if (what === "query") return `\r\nSERVICE_NAME: ${service}\r\n        TYPE               : 10  WIN32_OWN_PROCESS\r\n        STATE              : ${starting ? "2  START_PENDING" : w.on.has(name) ? "4  RUNNING" : "1  STOPPED"}\r\n        WIN32_EXIT_CODE    : 0  (0x0)\r\n`;
      w.log.push(`${what} ${name}`);
      if (starting) throw new Error("1061");
      if (what === "start") w.on.add(name); else if (sick !== "stuck") w.on.delete(name);
      return "";
    },
    nets: () => Object.fromEntries([["Ethernet", [{ address: "192.168.1.2" }]], ...[...w.on].filter((n) => sick !== "slow" || n !== "Japan" || w.t >= 1000).map((n) => ["rx-" + n, [{ address: "10.2.0.2" }]])]),
    through: async () => { if (sick === "dead") throw new Error("timeout"); return w.on.size && sick !== "leak" ? "10.2.0.2" : "192.168.1.2"; },
    remember: (n) => { w.last = n; }, wait: async () => { w.t += 250; }, now: () => w.t };
  return w;
}
test("looks: only our own locations, which one is on, and whether Roblox is open", async () => {
  assert.deepEqual(await look(windows({ on: ["Japan"], game: true })), { locations: ["Canada", "Japan"], on: "Japan", game: true });
  assert.deepEqual(await look(windows({ has: [] })), { locations: [], on: "", game: false });
});
test("one at a time: the other goes off first; none for \"\"", async () => {
  const w = windows({ on: ["Japan"] });
  assert.equal((await use("Canada", w)).on, "Canada"); assert.deepEqual(w.log, ["stop Japan", "start Canada"]); assert.equal(w.last, "rx-Canada");
  await use("Canada", w); assert.equal(w.log.length, 2, "already there: only checked");
  assert.equal((await use("", w)).on, ""); assert.equal(w.last, "");
});
test("says so when Roblox is not reached through it, and never runs a name it does not know", async () => {
  await assert.rejects(use("Canada", windows({ sick: "dead" })), (e) => e === "no connection");
  await assert.rejects(use("Canada", windows({ sick: "leak" })), (e) => e === "no connection", "reached, but past the tunnel");
  const stuck = windows({ sick: "stuck", on: ["Japan"] });
  await assert.rejects(use("Canada", stuck), (e) => e === "still on"); assert.equal(stuck.last, "rx-Japan", "after a restart of Windows it is still the one of the login that stayed");
  for (const name of ["office", "x & calc", "..\\x"]) { const w = windows(); await assert.rejects(use(name, w), (e) => e === "no such location"); assert.deepEqual(w.log, []); }
});
test("one that is still starting is waited for and stopped, not taken for off", async () => {
  const w = windows({ on: ["Japan"], sick: "slow" }); assert.equal((await use("", w)).on, ""); assert.deepEqual([...w.on], []);
});
test("the setup refuses to replace a location in use; taking everything away always works", { skip: process.platform !== "win32" }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), "rx-vpn-")); t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "Canada.conf"), `[Interface]\nPrivateKey = x\nAddress = 10.2.0.2/32\n[Peer]\nPublicKey = x\nEndpoint = 192.0.2.1:51820\n`);
  const run = (args) => spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", `function Get-Service { [pscustomobject]@{ Status = 'Running' } }; try { $m = & ./scripts/vpn.ps1 ${args} -Check; "ok $($m.Count)" } catch { "ERR $_" }`], { encoding: "utf8" }).stdout.trim();
  assert.match(run(`-From '${dir}'`), /ERR A VPN location is in use/); assert.equal(run("-Remove"), "ok 0");
});
test("the setup keeps only the tunnel's own lines and sends only Roblox into it", { skip: process.platform !== "win32" }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), "rx-vpn-")); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const key = "A".repeat(43) + "=", good = `[Interface]\n# Bouncing = 1\nPrivateKey = ${key}\nAddress = 10.2.0.2/32\nDNS = 10.2.0.1\nPostUp = calc.exe\n\n[Peer]\n# CA#1\nPublicKey = ${key}\nAllowedIPs = 0.0.0.0/0, ::/0\nEndpoint = 192.0.2.1:51820\n`;
  const check = () => { const r = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", `function Get-Service {}; try { & ./scripts/vpn.ps1 -From '${dir}' -Check | ConvertTo-Json } catch { "ERR $_" }`], { encoding: "utf8" }); return r.stdout.trim() || r.stderr; };
  assert.match(check(), /No \.conf files/);
  writeFileSync(join(dir, "New York (2).conf"), good);
  const made = JSON.parse(check()), text = made["New-York-2"];
  assert.ok(text, Object.keys(made).join());
  assert.doesNotMatch(text, /DNS|PostUp|calc|0\.0\.0\.0|::\/0/);
  assert.match(text, /\nAllowedIPs = 128\.116\.0\.0\/17, /); assert.match(text, /\nEndpoint = 192\.0\.2\.1:51820\r?\n/); assert.equal(text.split(key).length, 3);
  writeFileSync(join(dir, "Bad.conf"), "[Interface]\nAddress = 10.2.0.2/32\n"); assert.match(check(), /PrivateKey is missing/);
});
