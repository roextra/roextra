import { SETTINGS } from "../../core/settings/registry";
import type { Feature, On, PageName } from "../../core";
import type { SettingDef } from "../../core/settings/types";
import type { More, Opt } from "./model";
import type { PageSwitch } from "./popup/match";
import { hay, splitDesc } from "./search";
import { SECTIONS } from "./sections";
import { TEXT, type Text } from "./text";

const local: Record<string, PageName> = {
  "home.order": "home", "home.hideEvent": "home", "home.subplace": "home", "home.hideTitle": "home",
  "hide.addFriends": "home", "hide.ignoreAll": "friends", "hide.playInBrowser": "game",
};
export function popupRows(settings: readonly Opt[], features: readonly Feature[]): PageSwitch[] {
  const direct = new Map<string, Set<PageName>>(), joint = new Map<string, Set<PageName>>();
  const add = (on: On, at: readonly PageName[], gates = direct): void => {
    if (typeof on !== "string" && !("id" in on)) {
      if ("all" in on) for (const child of on.all) add(child, at, joint);
      else for (const child of on.any) add(child, at, gates);
      return;
    }
    const id = typeof on === "string" ? on : on.id;
    gates.set(id, new Set([...(gates.get(id) ?? []), ...at]));
  };
  for (const f of features) if (f.pages !== "*" && f.on !== "always") add(f.on, f.pages);
  const rows: PageSwitch[] = [];
  for (const { id, title, page, parent, type } of settings) {
    if (type !== "toggle" || parent || !page) continue;
    const at = direct.get(id) ?? joint.get(id) ?? (local[id] && [local[id]]);
    if (at) rows.push({ id, title, pages: [...at] });
  }
  return rows;
}

const wordsOf = (d: SettingDef, t: Text | undefined, choices: SettingDef["choices"], place: string) =>
  " " + [...new Set(hay(place, d.label, d.desc, d.keywords, d.group, d.page, ...(d.choices ?? []).map((c) => c.label), t?.title, t?.short, t?.more, ...(choices ?? []).map((c) => c.label)).trim().split(" "))].join(" ");

export const clipFiles = (files: readonly string[]): ReadonlyMap<string, "film" | "compare"> => new Map([
  ...files.filter((f) => f.endsWith(".webm")).map((f) => [f.slice(0, -5), "film"] as const),
  ...files.filter((f) => f.endsWith(".on.avif")).map((f) => [f.slice(0, -8), "compare"] as const),
]);
export function build(files: readonly string[] = [], defs: readonly SettingDef[] = SETTINGS): { settings: Opt[]; more: Record<string, More> } {
  const settings: Opt[] = [], more: Record<string, More> = {}, clips = clipFiles(files);
  const rank = new Map(Object.keys(TEXT).map((id, i) => [id, i]));
  const places = new Map(SECTIONS.flatMap((s) => s.groups.flatMap((g) => g.ids.split(" ").map((id) => [id, `${s.title} ${g.title}`]))));
  for (const d of [...defs].sort((a, b) => (rank.get(a.id) ?? 1e4) - (rank.get(b.id) ?? 1e4))) {
    const t = TEXT[d.id], cut = splitDesc(d.desc), title = t?.title ?? d.label, choices = d.choices?.map((c) => ({ value: c.value, label: t?.choices?.[c.value] ?? c.label }));
    const { id, group, type, min, max, step, parent, parentValue, requires, risk, safety, needs, page } = d;
    settings.push({ id, group, type, default: d.default, title, short: t?.short ?? cut.short, choices, min, max, step, parent, parentValue, requires, risk, safety, needs, page, does: t?.does, ...(clips.has(id) ? { clip: clips.get(id)! } : {}) });
    more[id] = { more: t?.more ?? (t ? d.desc ?? "" : cut.rest), words: wordsOf(d, t, choices, places.get(id) ?? "") };
  }
  return { settings, more };
}
