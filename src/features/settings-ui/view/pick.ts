// Which settings a search and "Your changes" show, and what a row says about itself. Pure.
import type { OwnPages } from "../../foundation/public";
import { blocker, isChanged, valueOf, type More, type Opt, type Values } from "../model";
import { hay, highlightRanges, matches, norm, tokens } from "../search";

export type Picked = {
  readonly show: ReadonlySet<string>;
  /** Not asked for, but a shown setting hangs on them. */
  readonly context: ReadonlySet<string>;
};
export type PickInput = {
  /** null: what was changed. */
  readonly q: string | null;
  readonly opts: readonly Opt[];
  readonly map: ReadonlyMap<string, Opt>;
  readonly cur: Values;
  readonly more: Readonly<Record<string, More>>;
  /** Being edited right now: must not leave the list under the user's hands. */
  readonly busy: (id: string) => boolean;
};
export function pick({ q, opts, map, cur, more, busy }: PickInput): Picked {
  const show = new Set<string>(), context = new Set<string>();
  for (const o of opts) if (q === null ? isChanged(o, cur) || busy(o.id) : matches(more[o.id]?.words ?? "", q)) show.add(o.id);
  for (const id of show) for (let p = map.get(id)?.parent, n = 0; p && n < 8; p = map.get(p)?.parent, n++) if (map.has(p) && !show.has(p)) context.add(p);
  return { show, context };
}

export type Destination = {
  readonly id: string;
  readonly label: string;
  readonly text: string;
  readonly target: { readonly kind: "page"; readonly page: OwnPages } | { readonly kind: "view"; readonly key: string };
  readonly words: string;
};
/** Standalone RoExtra pages and Settings management views that live outside ordinary setting rows. */
export const DESTINATIONS: readonly Destination[] = [
  { id: "accounts", label: "Accounts", text: "Manage saved logins, passphrase and account switcher.", target: { kind: "page", page: "accounts" }, words: hay("Accounts", "Manage saved logins passphrase vault switch account switcher") },
  { id: "activity", label: "Activity", text: "See your friend activity log, alert history and followed creators.", target: { kind: "page", page: "activity" }, words: hay("Activity", "friend activity log alert history notifications watched creators") },
  { id: "playtime", label: "Playtime", text: "See how long you played each game on this device.", target: { kind: "page", page: "playtime" }, words: hay("Playtime", "hours time played games history stats") },
  { id: "manage", label: "Presets & backup", text: "Apply presets, export or import settings, or reset everything.", target: { kind: "view", key: "manage" }, words: hay("Presets & backup", "recommended minimal export import restore reset all settings about version") },
];
export function pickDestinations(q: string): Destination[] {
  if (!tokens(q).length) return [];
  return DESTINATIONS.filter((d) => matches(d.words, q));
}

/** The line under a found setting: what it does, and when the words are not in there, the choice or the sentence that has them. */
export function foundText(o: Opt, q: string, long: string): string {
  if (!tokens(q).length || matches(` ${norm(`${o.title} ${o.short}`)}`, q)) return o.short;
  const c = o.choices?.find((x) => matches(` ${norm(x.label)}`, q));
  if (c) return `${o.short} Options include “${c.label}”.`;
  return long.split(/(?<=[.!?])\s+/).find((s) => highlightRanges(s, q).length) ?? o.short;
}

type Override = { readonly by: string; readonly when: (cur: Values, map: ReadonlyMap<string, Opt>) => boolean; readonly text: (by: Opt) => string };
const isOn = (id: string, cur: Values, map: ReadonlyMap<string, Opt>): boolean => { const o = map.get(id); return !!o && valueOf(o, cur) === true; };
const OVERRIDES: Readonly<Record<string, Override>> = {
  "look.accent": { by: "theme.accentOn", when: (cur, map) => isOn("theme.accentOn", cur, map), text: (by) => `Overridden by ${by.title}` },
  "theme.backgroundBlur": { by: "perf.lighter", when: (cur, map) => isOn("perf.lighter", cur, map), text: (by) => `Off while ${by.title} is on` },
  "home.friendsArrows": {
    by: "home.rows",
    when: (cur, map) => { const rows = map.get("home.rows"); return !!rows && valueOf(rows, cur) !== "1"; },
    text: (by) => `Choose ${by.choices?.find((c) => c.value === "1")?.label ?? "One row"} in ${by.title}`,
  },
  "ui.smoothMotion": { by: "perf.reduceMotion", when: (cur, map) => isOn("perf.reduceMotion", cur, map), text: (by) => `Off while ${by.title} is on` },
  "bar.sidebarPinned": { by: "bar.sidebarHidden", when: (cur, map) => isOn("bar.sidebarToggle", cur, map) && isOn("bar.sidebarHidden", cur, map), text: (by) => `Off while ${by.title} is on` },
};
export const hasOverride = (id: string): boolean => Object.hasOwn(OVERRIDES, id);

/** What to say, and where to go, when another setting keeps this one off or overrides it. Saved values stay intact. */
export function blocked(o: Opt, cur: Values, map: ReadonlyMap<string, Opt>): { off: boolean; why?: { text: string; to: string } } {
  const b = blocker(o, cur, map);
  if (b) {
    const up = (id: string | undefined) => id ? map.get(id) : undefined, line = [o, up(o.parent), up(up(o.parent)?.parent)];
    const hangs = line.find((x) => x?.parent === b.id && x.parentValue != null), want = ([] as string[]).concat((hangs?.parentValue as string | string[] | undefined) ?? []);
    const names = (b.choices ?? []).filter((c) => want.includes(c.value)).map((c) => c.label);
    const text = names[2] ? `Choose another option in ${b.title}` : names[0] ? `Choose ${names.join(" or ")} in ${b.title}` : b.type === "textarea" ? `Set ${b.title}` : `Turn on ${b.title}`;
    return { off: true, why: { text, to: b.id } };
  }
  const ov = OVERRIDES[o.id];
  if (ov && ov.when(cur, map)) {
    const by = map.get(ov.by);
    if (by) return { off: true, why: { text: ov.text(by), to: by.id } };
  }
  return { off: false };
}
