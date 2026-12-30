// Only the installer's read-only preflight, with a fake Node and no access to the registry.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("Windows helper checks Node, all four browser keys, extension folder and conflict path", { skip: process.platform !== "win32" }, (t) => {
  const script = readFileSync("scripts/install-mcp.ps1", "utf8");
  const stop = script.indexOf("# mcp.mjs imports");
  assert.ok(stop > 0 && stop < script.indexOf("Copy-Item"));
  const folder = realpathSync.native(mkdtempSync(join(tmpdir(), "rx Extension Ü ")));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  writeFileSync(join(folder, "manifest.json"), "{}");
  const check = (version, extension, conflict = "") => {
    const result = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `
      function Get-Command { @{ Source = 'Test-Node' } }
      function Test-Node { if ($args[1] -eq 'process.versions.node') { $global:LASTEXITCODE = 0; $env:VERSION } else { & $env:NODE @args } }
      function Test-Path($LiteralPath) {
        if ($LiteralPath -like 'HKCU:*') { return $false }
        if ($LiteralPath -like '*native-host.json') { return [bool]$env:CONFLICT }
        Microsoft.PowerShell.Management\\Test-Path -LiteralPath $LiteralPath
      }
      function Get-Content($LiteralPath) {
        if ($LiteralPath -like '*native-host.json') { return '{"allowed_origins":["chrome-extension://other/"]}' }
        Microsoft.PowerShell.Management\\Get-Content -LiteralPath $LiteralPath -Raw
      }
      try { & {
        ${script.slice(0, stop)}
        $keys
        $origin
      } -ExtensionId $env:EXTENSION } catch { $_.Exception.Message; exit 1 }
    `], { encoding: "utf8", env: { ...process.env, LOCALAPPDATA: folder, VERSION: version, EXTENSION: extension, CONFLICT: conflict, NODE: process.execPath } });
    return result.stdout + result.stderr;
  };
  const id = "b".repeat(32);
  assert.match(check("18.0.0", id), /20 or newer/);
  assert.match(check("20.0.0", id, "yes"), /delete .*native-host\.json first/);
  assert.match(check("20.0.0", id), new RegExp("chrome-extension://" + id + "/"));
  const output = check("20.0.0", folder);
  for (const browser of ["Google\\Chrome", "Chromium", "Vivaldi", "Microsoft\\Edge"]) {
    assert.ok(output.includes(`HKCU:\\Software\\${browser}\\NativeMessagingHosts\\com.roxtra.roles`), output);
  }
  const origin = (bytes) => "chrome-extension://" + createHash("sha256").update(bytes).digest("hex").slice(0, 32).replace(/./g, (c) => "abcdefghijklmnop"[parseInt(c, 16)]) + "/";
  assert.ok(output.includes(origin(Buffer.from(folder, "utf16le"))), output);
  assert.equal(check("20.0.0", folder + "\\"), output);
  assert.equal(check("20.0.0", folder.toLowerCase()), output); // the browser uses the folder's real upper and lower case
  const link = folder + " Link"; symlinkSync(folder, link, "junction"); t.after(() => rmSync(link, { force: true, recursive: true }));
  assert.ok(check("20.0.0", link).includes(origin(Buffer.from(link, "utf16le")))); // but it does not follow a link
  const key = Buffer.from("fake public key");
  writeFileSync(join(folder, "manifest.json"), JSON.stringify({ key: key.toString("base64") }));
  assert.ok(check("20.0.0", folder).includes(origin(key)));
});
