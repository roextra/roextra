import fs from "node:fs";
import path from "node:path";
import { openStudio, PageScrolled } from "./studio.mjs";
const args = process.argv.slice(2), to = args.includes("--to") ? args.splice(args.indexOf("--to"), 2)[1] : path.join(process.env.RX_CLIPS, "masters"), [file, ...only] = args;
const scenesAsNew = async (n = "") => (await import(`./scenes/${file}.mjs?${n}`)).default;
const scenes = await scenesAsNew(), names = only.length ? only : Object.keys(scenes);
for (const n of names) if (!scenes[n]) throw new Error(`No scene ${n} in scenes/${file}.mjs`);
const openFresh = () => openStudio(scenes[names[0]].screen);
let bad = 0, studio = await openFresh();
async function film(n) {
  const out = path.join(to, n);
  try { return await studio.film(n, scenes[n], out); } catch (e) { if (!(e instanceof PageScrolled)) throw e; }
  await studio.close();
  studio = await openFresh();
  return studio.film(n, (await scenesAsNew(n))[n], out, true);
}
try {
  for (const n of names) {
    try { const r = await film(n); console.log(`${n}: ${r.seconds ? `${r.seconds} s, ${r.frames} frames` : "before and after"}`); }
    catch (e) { bad++; console.log(`${n}: FAILED ${String(e.stderr || e).slice(0, 600)}`); }
  }
  if (process.env.MISSING) fs.writeFileSync(process.env.MISSING, [...studio.missing.keys()].join("\n"));
} finally { await studio.close(); }
process.exitCode = bad ? 1 : 0;
