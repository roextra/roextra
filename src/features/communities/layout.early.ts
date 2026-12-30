// The saved layout, before Roblox draws anything. chrome.storage answers too late for the first paint, so the last layout also lies in the page's
// own storage; chrome.storage stays the truth and corrects it a moment later. Live changes are layout.feature.ts.
import { setting, settingsReady, type Early } from "../../core";
import { groupIn, kept, KEY, paint, pick } from "./layout";

export const early: Early = { pages: ["communities"] };
export function run(): void {
  const group = () => groupIn(location.pathname), id = group();
  if (!id) return;
  paint(kept(id));
  // The list and layout share early cleanup in list.early.ts. Check the live switch after both reads.
  void Promise.all([chrome.storage.local.get(KEY), settingsReady()]).then(([g]) => {
    if (group() !== id) return;
    paint(setting("groups.layout") ? pick(g[KEY], id) : null);
  }, () => { if (group() === id) paint(null); });
}
