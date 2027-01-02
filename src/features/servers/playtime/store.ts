// Where playtime is kept. Every change is one step with its read, so a delete and a running check can't bring each other's data back.
import { adopt, readKeys, scoped, update, type Items } from "../../../core/store";
import { SETTINGS_KEY as KEY, valueIn, type Stored } from "../../../core";
import { addTick, dayKey, expiredMonthKeys, K_GAMES, K_META, K_MONTH, K_NAMES, K_RECENT, mergeMonths, monthKeysBack, monthOf, playtimeKeys, playtimeKeysOfUser, pruneDays, type DayMap, type GameInfo, type Meta, type Session, type Tick } from "./model";
import type { Name } from "./messages";

/** GONE: accounts deleted while nobody knew yet whose the playtime without an account is. */
const MOVED = "rx.us.mig.pt", GONE = "rx.pt.gone", NAMES_CAP = 1000;
const unsorted = (now: number): string[] => [K_RECENT, K_GAMES, ...monthKeysBack(dayKey(now))];
const none = (keys: readonly string[]): Items => Object.fromEntries(keys.map((k) => [k, null]));
/** Playtime from before accounts were told apart goes to the first account seen, once, or away if that account was deleted. Not from a
 *  roblox.com script: too many keys. */
export async function adoptPlaytime(uid: number, now: number, current?: () => boolean): Promise<void> {
  const old = unsorted(now), allow = (have: Items) => !current || eligible(have, uid, now, current), deleted = (have: Items) => list<number>(have[GONE]).includes(uid);
  await update([MOVED, GONE, KEY, K_META, ...old], (have) =>
    have[MOVED] === undefined && deleted(have) && allow(have) ? none([GONE, ...old]) : null);
  await adopt(uid, "pt", old, now, { keys: [GONE, KEY, K_META], allow: (have) => !deleted(have) && allow(have) }); // deleted just now: next time
}

const obj = <T extends object>(v: unknown): T => (v && typeof v === "object" && !Array.isArray(v) ? v : {}) as T;
const list = <T = Session>(v: unknown): T[] => Array.isArray(v) ? v : [];
function eligible(have: Items, uid: number, now: number, current: () => boolean): boolean {
  const meta = obj<Meta>(have[K_META]);
  return current() && valueIn(obj<Stored>(have[KEY]), "playtime.track") === true && meta.lastTick === now && !meta.cleared?.includes(uid);
}
/** Read the opt-in and any deletion under the same lock as the minute. */
export async function addMinute(uid: number, tick: Tick, now: number, current: () => boolean): Promise<string | null> {
  const month = scoped(K_MONTH + monthOf(dayKey(now)), uid), recent = scoped(K_RECENT, uid), games = scoped(K_GAMES, uid);
  const wrote = await update([KEY, K_META, month, recent, games], (have) => {
    if (!eligible(have, uid, now, current)) return null;
    const next = addTick({ month: obj<DayMap>(have[month]), recent: list(have[recent]), games: obj<Record<string, GameInfo>>(have[games]) }, tick, now);
    return { [month]: next.month, [recent]: next.recent, [games]: next.games };
  });
  return wrote && month;
}
export type Kept = { days: DayMap; recent: Session[]; games: Record<string, GameInfo> };
export async function readPlaytime(uid: number, today: string): Promise<Kept> {
  const got = await readKeys(playtimeKeys(today, uid));
  return { days: mergeMonths(got, uid), recent: list(got[`${K_RECENT}@${uid}`]), games: obj(got[`${K_GAMES}@${uid}`]) };
}
export const readMeta = async (): Promise<Meta> => obj<Meta>((await readKeys([K_META]))[K_META]);
/** Friend checks also prune the log, so a list of known months does not mean legacy playtime was adopted. */
export async function readTracker(): Promise<{ meta: Meta; adopted: boolean }> {
  const got = await readKeys([K_META, MOVED]);
  return { meta: obj<Meta>(got[K_META]), adopted: got[MOVED] !== undefined };
}

/** All key names. Where the browser can't list names, everything is read, so do this rarely. */
export async function allKeys(): Promise<string[]> {
  const { local } = chrome.storage as { local: chrome.storage.LocalStorageArea & { getKeys?(): Promise<string[]> } };
  return local.getKeys ? local.getKeys() : Object.keys(await local.get(null));
}
/** Everything of one account, and nothing of another. */
export async function deletePlaytime(uid: number): Promise<void> {
  const keys = playtimeKeysOfUser(await allKeys(), uid);
  const mine = [...new Set([...keys, ...playtimeKeys(dayKey(Date.now()), uid)])]; // include a migration still in progress
  const old = unsorted(Date.now());
  await update([K_META, MOVED, GONE, ...mine, ...old], (have) => {
    const meta = obj<Meta>(have[K_META]), gone = none(mine);
    if (obj<{ to?: number }>(have[MOVED]).to === uid) Object.assign(gone, none(old));
    else if (have[MOVED] === undefined && old.some((k) => have[k] !== undefined)) gone[GONE] = [...list<number>(have[GONE]), uid];
    return Array.isArray(meta.cleared) ? { ...gone, [K_META]: { ...meta, cleared: [...meta.cleared, uid] } } : gone;
  });
}

export const addNames = (found: Record<string, Name>): Promise<unknown> =>
  update([K_NAMES], (have) => ({ [K_NAMES]: Object.fromEntries(Object.entries({ ...obj<Record<string, Name>>(have[K_NAMES]), ...found }).slice(-NAMES_CAP)) }));

/** Once a day, for every account: months past the limit go, the oldest one left is trimmed. `known`: month keys from last time, else their
 *  names are looked up. Gives the month keys still there. */
export async function prune(today: string, known?: readonly string[]): Promise<{ shards: string[]; scanned: boolean }> {
  const keys = known ?? (await allKeys()).filter((k) => k.startsWith(K_MONTH)), dead = expiredMonthKeys(keys, today), oldest = monthKeysBack(today).at(-1)!;
  if (dead.length) await update(dead, () => Object.fromEntries(dead.map((k) => [k, null])));
  for (const k of keys.filter((x) => x.replace(/@\d+$/, "") === oldest)) await update([k], (have) => {
    const days = have[k];
    if (days === undefined) return null;
    const kept = pruneDays(obj<DayMap>(days), today);
    return kept === days ? null : { [k]: kept };
  });
  return { shards: [...new Set(keys.filter((k) => !dead.includes(k)))], scanned: !known };
}
