// Friend pins, categories and titles in a settings file. `home-friends` owns their shape and the merge; this reads and writes them.
import { CATS, collectFriendData, isFriendDataKey, MAX_EXPORT_ACCOUNTS, mergeFriendData, PINS, type FriendMerge } from "../home-friends/public";
import { direct } from "../../core/lock";
import { many } from "../../core/format";
import { readKeys, update } from "../../core/store";

/** Names only: the rest of the storage (saved logins among it) has no business in this page's memory. */
async function keys(): Promise<string[]> {
  const area = chrome.storage.local;
  return (area.getKeys ? await area.getKeys() : Object.keys(await area.get(null))).filter(isFriendDataKey);
}
export const collect = async () => collectFriendData(await readKeys(await keys()));

/** The worker accepts 64 keys per swap. Both keys of an account always travel together. */
export async function merge(file: Record<string, unknown>): Promise<{ accounts: number; left: readonly string[]; /** Accounts whose save failed after others were saved. */ failed: number }> {
  const all = Object.entries(file["accounts"] as object), entries = all.slice(0, MAX_EXPORT_ACCOUNTS);
  const left: string[] = [], size = direct() ? MAX_EXPORT_ACCOUNTS : 32;
  if (all.length > entries.length) left.push(many(all.length - entries.length, "account"));
  let accounts = 0, failed = 0;
  for (let i = 0; i < entries.length; i += size) {
    const batch = entries.slice(i, i + size).filter(([u]) => isFriendDataKey(`${PINS}@${u}`));
    const keys = batch.flatMap(([u]) => [`${PINS}@${u}`, `${CATS}@${u}`]);
    const part = { v: file["v"], accounts: Object.fromEntries(batch) };
    let result: FriendMerge;
    try {
      await update(keys, (have) => {
        result = mergeFriendData(have, part);
        return Object.keys(result.set).length ? result.set : null;
      });
    } catch (error) {
      if (!accounts) throw error;
      failed = batch.length;
      break;
    }
    accounts += result!.accounts;
    left.push(...result!.left ?? []);
  }
  return { accounts, left, failed };
}
export type FriendData = { collect: typeof collect; merge: typeof merge };
