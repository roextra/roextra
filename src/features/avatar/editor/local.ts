import type { Swap } from "../../../core/messages";
import type { Items } from "../../../core/store";
import type { LocalJson } from "./engine/pack";
import { isObj } from "./open";

export const LIST = "localOutfits", RECOVERY = "rxav.recovery-outfit", BEFORE = "rxav.recovery-base", MAX_LIST = 48 << 20;
const MAX_ONE = 1 << 20;

export const isAvatar = (v: unknown): v is LocalJson => isObj(v) && typeof v["name"] === "string" && typeof v["buffer"] === "string" && v["buffer"].length > 0 && typeof v["date"] === "number";
export const readList = (v: unknown): unknown[] | null => v === undefined || v === null ? [] : Array.isArray(v) ? v : null;
export const asRecord = (v: unknown): LocalJson | null => { try { const j: unknown = typeof v === "string" ? JSON.parse(v) : v; return isObj(j) && typeof j["buffer"] === "string" ? j as LocalJson : null; } catch { return null; } };
export const size = (v: unknown): number => (JSON.stringify(v) ?? "").length;

const WRITABLE: readonly (readonly [key: RegExp, fits: (v: unknown) => boolean, max: number])[] = [
  [/^localOutfits$/, Array.isArray, MAX_LIST],
  [/^rxav\.recovery-(?:outfit|base)@\d{1,15}$/, (v) => v === null || !!asRecord(v), MAX_ONE],
  [/^roxtra\.(?:outfitRotator|gameOutfits)@\d{1,15}$/, (v) => typeof v === "object", MAX_ONE],
  [/^(?:rxav\.recovery-outfit|roxtra\.(?:outfitRotator|gameOutfits))$/, (v) => v === null, MAX_ONE],
  [/^rx\.us\.mig\.of$/, isObj, 200],
];
const ruleFor = (key: string) => WRITABLE.find(([name]) => name.test(key));
const mayHold = (key: string, v: unknown): boolean => { const rule = ruleFor(key); return !!rule && rule[1](v) && size(v) <= rule[2]; };

export const mayKeep = ({ keys, seen, next }: Swap): boolean => Array.isArray(keys) && keys.length > 0 && keys.length <= 8 && keys.every((k) => typeof k === "string" && !!ruleFor(k))
  && typeof seen === "string" && /^[0-9a-f]{64}$/.test(seen) && Object.entries(next).every(([k, v]) => keys.includes(k) && mayHold(k, v));
export const addsOnlyAvatars = (next: Items, stored: unknown): boolean => {
  const unread = (readList(next[LIST]) ?? []).filter((j) => !isAvatar(j));
  if (!unread.length) return true;
  const had = new Set(readList(stored)?.map((j) => JSON.stringify(j)));
  return unread.every((j) => had.has(JSON.stringify(j)));
};
