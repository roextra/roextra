// The background part: the playtime check, once a minute, only while somebody needs it. The check itself is in playtime/tracker.ts.
import { alarm, answer, onForget, readSettings, saveSettings, type WorkerModule } from "../../core/worker";
import { allowWindow, erase, keepNames, record, whoIsSignedIn, windowKey } from "./playtime/messages";
import { riders } from "./playtime/riders";

const ALARM = "rx-playtime";
const tracker = () => import("./playtime/tracker");
const decide = alarm(ALARM, 1, async (get) =>
  get("playtime.track") || riders.some((r) => r.wants(get)) && (await tracker()).needed({ get, riders }));
async function check(more: { now?: number; online?: boolean } = {}): Promise<string> {
  const { get } = await readSettings(), status = await (await tracker()).check({ get, riders, ...more });
  if (status === "off") await decide(); // the previous check could predate a settings or list change
  return status;
}
export const worker: WorkerModule = {
  top() {
    onForget(() => void decide()); // someone else signed in: whose friends, if any?
    if (__RX_TEST__) Object.assign(globalThis, { __rxPlaytime: { ensureAlarm: () => decide(), async runTick({ fetch: f = fetch, ...more } = {}) { const was = fetch; globalThis.fetch = f; try { return await check(more); } finally { globalThis.fetch = was; } } } });
  },
  on: [answer(allowWindow, async ({ token }, sender) => {
    if (sender.tab?.incognito) throw new Error("It doesn't work in a private window.");
    await chrome.storage.session.set({ [windowKey(token)]: true });
    return true;
  }), answer(record, ({ on }) => saveSettings({ "playtime.track": on })),
  answer(whoIsSignedIn, async () => (await tracker()).signedInAccount()),
  answer(erase, async (o) => (await tracker()).eraseAccount(o)),
  answer(keepNames, async (found) => { await (await tracker()).addNames(found); })],
  alarms: { [ALARM]: () => check() },
  settings: decide,
  changed: { get keys() { return riders.flatMap((r) => r.keys); }, run: () => decide() },
};
