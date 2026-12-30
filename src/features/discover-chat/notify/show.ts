// What every background check gets from the worker: requests, settings, storage and pop-ups.
import { hides, type Part } from "../../../core/privacy";
import { known, login, readSettings, type Snapshot } from "../../../core/worker";
import { hidden, inQuietHours, limitNotes, type Note } from "./model";

export type Get = Snapshot["get"];
export type Job = {
  user: number; turn: number; now: number; get: Get;
  /** A request that changes nothing, with the user's own session. Rejects with an ApiError. `body`: sent as POST. */
  ask(url: string, body?: unknown): Promise<unknown>;
};
const SWITCH = { friend: "notify.friends", message: "notify.messages", trade: "notify.trades", item: "notify.items", release: "notify.items" } as const;
type Kind = keyof typeof SWITCH;
const COVER = { friend: "Friend activity", message: "New message", trade: "Trade update" } as const;
const PRIVATE: Record<keyof typeof COVER, readonly Part[]> = { friend: ["friends"], message: ["chat", "friends"], trade: ["trades", "friends"] };
const MAX_SHOWN = 5;

/** Everything was saved before this runs, so a worker that is shut down here can miss a pop-up but never show one twice. */
export async function show({ get: before, now, user, turn }: Job, kind: Kind, notes: readonly Note[]): Promise<void> {
  if (!notes.length || !chrome.notifications) return;
  for (const n of limitNotes(notes, MAX_SHOWN, now)) {
    // A reply, or the previous pop-up, can outlast a settings change or the start of quiet hours.
    if (await known().catch(() => null) !== user) return;
    const current = await readSettings().catch(() => null);
    if (!current || login.revision() !== turn) return;
    const { get } = current;
    if (!get(SWITCH[kind]) || (kind === "release" && !get("notify.newReleases"))) return;
    if (kind === "friend") {
      if (before("notify.friendsPinned") && !get("notify.friendsPinned")) return;
      if (before("notify.friendEvents") === "both" && get("notify.friendEvents") !== "both") return;
    }
    if (get("notify.quiet") && inQuietHours(Date.now(), get("notify.quietFrom"), get("notify.quietTo"))) return;
    const cover = kind !== "item" && kind !== "release" && PRIVATE[kind].some((p) => hides(p, get)) ? COVER[kind] : null;
    const { id, title, message } = cover ? hidden(n, cover) : n;
    await chrome.notifications.create(id, { type: "basic", iconUrl: chrome.runtime.getURL("icons/128.png"), title, message }).catch(() => {}); // refused: nothing to do about it
  }
}
