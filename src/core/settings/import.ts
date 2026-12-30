// What a settings file may change. It can come from anyone, so it never switches on something that acts on the account, runs in the background
// or starts Roblox, never weakens a safety prompt, and never changes Custom CSS by itself.
import { RISK, SAFETY } from "rx:limits";
import { checksMask, CSS_ID, foldMerged, settingIds, validValue } from "./rules";
import { defaultOf, type Stored, valueIn } from "./store";

export const FRIEND_DATA_KEY = "roxtra.friendData"; // a section of the file, not a setting
export type ImportPlan = {
  /** Save these with saveSettings(apply, expected). */
  readonly apply: Stored; readonly expected: Stored;
  /** Settings with a risk the file wanted on. */
  readonly blocked: readonly string[];
  /** Safety settings the file wanted weaker. */
  readonly kept: readonly string[];
  /** CSS in the file, to show and apply only on a click. */
  readonly css: string | null;
  /** Accepted values, including those already set. `ignored`: unknown ids and wrong values. */
  readonly imported: number; readonly ignored: number;
};
/** `current`: what is stored. */
export function planImport(file: unknown, current: Stored): ImportPlan {
  const data = file && typeof file === "object" && !Array.isArray(file) ? file as Stored : {}, folded = foldMerged(data);
  const apply: Stored = {}, expected: Stored = {}, blocked: string[] = [], kept: string[] = [];
  let css: string | null = null, imported = 0, known = 0;
  for (const id of settingIds) {
    const v = Object.hasOwn(folded, id) ? folded[id] : undefined, start = defaultOf(id), now = current[id] ?? start, risk = RISK[id], safety = SAFETY[id];
    if (!validValue(id, v)) continue;
    known++;
    if (id === CSS_ID) { if (typeof v === "string" && v.trim() && v !== now) css = v; continue; }
    if (v === now) { imported++; continue; } // don't freeze defaults or re-enable a choice another tab just switched off
    if (safety && (safety === "keep-on" ? v !== true : !(typeof v === "number" && typeof now === "number" && v <= now))) { kept.push(id); continue; }
    if (risk && v !== (typeof start === "boolean" ? false : start)) { blocked.push(id); continue; }
    imported++;
    expected[id] = now;
    apply[id] = v;
  }
  if (checksMask(apply, expected)) expected["streamer.preset"] = valueIn(current, "streamer.preset");
  const all = Object.keys(data).filter((k) => k !== FRIEND_DATA_KEY).length;
  return { apply, expected, blocked, kept, css, imported, ignored: Math.max(0, all - known) };
}
