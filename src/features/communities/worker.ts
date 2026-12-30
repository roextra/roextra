// Remembers, per tab and for seconds, whose profile a tab is going to. For a banned player Roblox then shows an error page that doesn't say who it was.
// Asks for communities' names and dates for every tab.
import { askGroups, group } from "../../core/lookups";
import { answer, readSettings, type WorkerModule } from "../../core/worker";
import { takeVisit } from "./messages";
import { profileUserId } from "./public";
import { freshVisit, type Visit } from "./visit";

const key = (tab: number) => `rx.bp.${tab}`; // storage.session: gone when the browser closes

let nextSweep = 0, sweeping: Set<string> | undefined;
async function prune(now: number, touched: Set<string>): Promise<void> {
  const session = chrome.storage.session;
  const keys = (await session.getKeys()).filter((k) => k.startsWith("rx.bp."));
  if (!keys.length) return;
  const visits = await session.get(keys);
  // A tab can start a new visit while the old snapshot is being read.
  const expired = keys.filter((k) => !touched.has(k) && !freshVisit(visits[k], now));
  if (expired.length) await session.remove(expired);
}

async function seen(d: { readonly frameId: number; readonly tabId: number; readonly url: string }): Promise<void> {
  const uid = d.frameId === 0 && URL.canParse(d.url) ? profileUserId(new URL(d.url).pathname) : 0;
  if (!uid) return;
  const t = Date.now(); // the time of the visit, not of the answer below
  if (!(await readSettings()).get("banned.profile")) return;
  if (typeof chrome.storage.session.getKeys === "function" && !sweeping && t >= nextSweep) {
    nextSweep = t + 60_000;
    sweeping = new Set();
    void prune(t, sweeping).catch(() => {}).finally(() => { sweeping = undefined; });
  }
  const k = key(d.tabId);
  sweeping?.add(k);
  await chrome.storage.session.set({ [k]: { uid, t } satisfies Visit });
}
export const worker: WorkerModule = {
  top() {
    chrome.webNavigation?.onBeforeNavigate.addListener((d) => { void seen(d).catch(() => {}); }, { url: [{ hostEquals: "www.roblox.com", pathContains: "/profile" }] });
    // Older Chromium cannot list keys without reading unrelated session data.
    if (typeof chrome.storage.session.getKeys !== "function") chrome.tabs.onRemoved.addListener((id) => { void chrome.storage.session.remove(key(id)).catch(() => {}); });
  },
  on: [answer(takeVisit, async (_, sender) => {
    if (sender.tab?.id == null) return 0;
    const k = key(sender.tab.id), v = (await chrome.storage.session.get(k))[k];
    await chrome.storage.session.remove(k); // once: a real error later must not use it
    return freshVisit(v, Date.now());
  }), answer(askGroups, async (ids) => {
    const life = { signal: AbortSignal.timeout(20_000) };
    return (await Promise.all(ids.map((i) => group(life, i)))).flatMap((g) => g ? [{ id: g["id"], name: g["name"], created: g["created"] }] : []);
  })],
};
