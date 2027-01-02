import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { evaluate } from "../../build/plugins.mjs";
import { HOME } from "./people.mjs";

const { PICTURE_CRF = "30", FILM_CRF = "40", CLIPS_OUT = "src/features/settings-ui/clips" } = process.env;
const run = promisify(execFile), masters = path.join(HOME, "masters"), only = process.argv.slice(2);
const { HIGHLIGHTS } = await evaluate(`export { HIGHLIGHTS } from "./features/settings-ui/sections";`);
const lengthOf = async (file) => Number((await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file])).stdout);
const opensOnLastPicture = async (from, id) => HIGHLIGHTS.includes(id) ? ["-force_key_frames", String(await lengthOf(from) - 0.12)] : [];
const picture = (from, to) => ["-i", from, "-c:v", "libaom-av1", "-still-picture", "1", "-crf", PICTURE_CRF, "-cpu-used", "4", "-pix_fmt", "yuv444p10le", to];
const film = async (from, to, id) => ["-i", from, "-an", ...await opensOnLastPicture(from, id), "-vf", "scale=1280:800:flags=lanczos", "-pix_fmt", "yuv420p", "-c:v", "libaom-av1", "-crf", FILM_CRF, "-b:v", "0", "-cpu-used", "4", "-row-mt", "1", "-threads", "4", "-g", "900", "-aom-params", "tune-content=screen", to];

const todo = fs.readdirSync(masters).map((file) => ({ file, still: file.endsWith(".png"), id: file.replace(/(\.(off|on))?\.(png|mkv)$/, "") })).filter((m) => !only.length || only.includes(m.id));
fs.mkdirSync(CLIPS_OUT, { recursive: true });
async function worker() {
  for (let m; (m = todo.shift());) {
    const from = path.join(masters, m.file), to = path.join(CLIPS_OUT, m.file.replace(/png$/, "avif").replace(/mkv$/, "webm"));
    await run("ffmpeg", ["-v", "error", "-y", ...await (m.still ? picture : film)(from, to, m.id)]);
    for (const old of m.still ? [`${m.id}.webm`] : [`${m.id}.off.avif`, `${m.id}.on.avif`]) fs.rmSync(path.join(CLIPS_OUT, old), { force: true });
    console.log(path.basename(to), Math.round(fs.statSync(to).size / 1024), "KB");
  }
}
await Promise.all(Array.from({ length: 4 }, worker));
