// Bulk role change and exile. Off twice: the setting, then a switch on the page. Every run is confirmed with all names, goes one member at a time,
// and before each request the community on screen is checked here and the signed-in account by core's write().
import { h, hides, watchSettings } from "../../core";
import { many, number } from "../../core/format";
import { button, mask } from "../../ui";
import { select } from "../../ui/float.shared";
import { checkbox, toggle } from "../../ui/forms.shared";
import { toast } from "../../ui/toast.shared";
import { confirm } from "../../ui/window.shared";
import { here, type Tools } from "./config-tabs";
import { assignable, BULK_GAP, planBulk, spared, type Action, type Me, type Member, type Role } from "./members";
import { afterRun, tally } from "./outcome";
import { changeMembers } from "./runs";

type Data = { picked: Set<number>; all(): readonly Member[]; shown(): Member[]; draw(): void; edit(f: (all: readonly Member[]) => readonly Member[]): void };
export type BulkBar = { readonly el: HTMLElement; /** They came late. */ roles(all: readonly Role[]): void; on(): boolean; running(): boolean; /** Why this member can't be ticked now. "": they can. */ why(m: Member): string; draw(): void };

const handle = (m: Member) => m.username ? `@${m.username}` : `ID ${m.userId}`;
export function bulkBar(c: Tools, me: Me, roles: readonly Role[], data: Data): BulkBar {
  let on = false, run: AbortController | null = null, asking = false, targets: readonly Role[] = [], target = "";
  const offer = (all: readonly Role[]) => { targets = assignable(all, me.rank); if (!targets.some((r) => String(r.id) === target)) target = String(targets[0]?.id ?? ""); return { value: target, choices: targets.map((r) => ({ value: String(r.id), label: `${r.name} (rank ${r.rank})` })) }; };
  const reach = (shown = data.shown()) => shown.filter((m) => !spared(m, me));
  const main = toggle({ label: "Enable bulk actions", onChange: (v) => { on = v; if (!v) data.picked.clear(); data.draw(); } });
  const every = checkbox({ label: "Select shown", onChange: (v) => { for (const m of reach()) if (v) data.picked.add(m.userId); else data.picked.delete(m.userId); data.draw(); } });
  const clear = button({ label: "Clear", size: "s", kind: "quiet", onPress: () => { data.picked.clear(); data.draw(); } });
  const hidden = (shown: readonly Member[]) => {
    const ids = new Set(data.picked);
    for (const m of shown) ids.delete(m.userId);
    return ids;
  };
  const clearHidden = button({ label: "Clear hidden", size: "s", kind: "quiet", onPress: () => {
    for (const id of hidden(data.shown())) data.picked.delete(id);
    data.draw();
  } });
  const pick = select({ label: "New role", hideLabel: true, size: "s", ...offer(roles), onChange: (v) => { target = v; } });
  const role = button({ label: "Change role", size: "s", onPress: () => { const r = targets.find((x) => String(x.id) === target); if (r) void ask({ kind: "role", role: r }); } });
  const exile = button({ label: "Exile", size: "s", kind: "danger", onPress: () => { void ask({ kind: "exile" }); } });
  const stop = button({ label: "Stop", size: "s", onPress: () => { stop.set({ label: "Stopping…", busy: true }); run?.abort(); } }); // the request on its way is still waited for
  const count = h("span", { class: "small muted", role: "status" }), say = h("p", { class: "small", role: "status" });
  const privateNames = () => hides("friends", c.page.get);
  const enabled = () => on && c.page.get("groups.configTools") && c.page.get("groups.configBulk") && !privateNames();
  const selected = () => data.all().filter((m) => data.picked.has(m.userId));

  async function ask(action: Action): Promise<void> {
    if (run || asking || !on) return;
    if (privateNames()) { say.textContent = "Streamer mode hides member names. Turn it off to review the list."; return; }
    if (!enabled() || !here(c)) return;
    const list = structuredClone(selected()), plan = planBulk(list, me, action), n = plan.ok.length, change = action.kind === "role";
    if (plan.error || !n) { say.textContent = plan.error || "Nobody you selected can be changed"; return; }
    asking = true;
    const outside = hidden(data.shown()), unseen = plan.ok.filter((m) => outside.has(m.userId)).length;
    const why = [...new Set(plan.skipped.map((x) => x.why))].join(", ");
    const body = h("div", null, h("p", null, change ? `They get the role "${action.role.name}" (rank ${action.role.rank}).` : "They are removed from the community. They can ask to join again unless they are banned."),
        unseen > 0 && h("p", null, `Includes ${number(unseen)} hidden by your search.`),
        mask(h("ul", { style: { maxHeight: "240px", overflow: "auto", margin: "12px 0" }, tabindex: 0, "aria-label": "Members" }, ...plan.ok.map((m) => h("li", null, `${m.displayName} (${handle(m)}) · ${m.role}${outside.has(m.userId) ? " · Hidden" : ""}`))), "friends"),
        plan.skipped.length > 0 && h("p", null, `Skipped ${many(plan.skipped.length, "member")}: ${why}.`),
        h("p", null, `One at a time, at least ${(BULK_GAP / 1000).toFixed(1)} s apart. Stop prevents later changes. It can't undo a request already sent.`));
    const review = new AbortController(), close = watchSettings(() => {
      if (!enabled()) { body.textContent = ""; review.abort(); } // the dialog fades after close
    });
    const yes = await confirm({ verify: true,
      title: change ? `Change the role of ${many(n, "member")}?` : `Exile ${many(n, "member")}?`, confirm: change ? `Change ${many(n, "role")}` : `Exile ${many(n, "member")}`, danger: !change, signal: AbortSignal.any([c.life.signal, review.signal]), body,
    }).finally(() => { close(); asking = false; });
    if (!yes || run || review.signal.aborted || !enabled() || !here(c)) return;
    const now = hidden(data.shown());
    if (JSON.stringify(list) !== JSON.stringify(selected()) || now.size !== outside.size || [...now].some((id) => !outside.has(id)) ||
      (change && !targets.some((r) => String(r.id) === target && r.id === action.role.id && r.rank === action.role.rank && r.name === action.role.name))) {
      say.textContent = "The selection or roles changed. Review the list again."; return;
    }
    await go(action, plan.ok);
  }

  async function go(action: Action, list: readonly Member[]): Promise<void> {
    const mine = run = new AbortController(), life = { signal: AbortSignal.any([c.life.signal, mine.signal]) };
    data.draw(); say.textContent = `0 of ${number(list.length)}…`;
    let reason = "";
    const stale = () => { reason = " Couldn't verify roles or permissions. Refresh before trying again."; };
    const ran = await changeMembers(life, { gid: c.gid, me: me.userId, here: () => enabled() && onScreen(), stale }, action, list, { gap: BULK_GAP, onResult: (_, n, all) => { say.textContent = `${number(n)} of ${number(all)}…`; }, onWait: (s) => { say.textContent = `Roblox is limiting requests. Going on in ${Math.ceil(s)} s…`; } });
    run = null;
    if (!ran) { say.textContent = "Another list of changes is still running. Nothing was sent."; data.draw(); return; }
    const t = tally(list, ran);
    for (const m of [...t.done, ...t.unknown]) data.picked.delete(m.userId); // one that may have worked is only sent again if the user picks it again
    const text = say.textContent = afterRun(action.kind === "role" ? "Changed" : "Exiled", list.length, t, null) + reason;
    const named = (what: string, who: readonly Member[]) => who.length ? ` ${what}: ${who.map(handle).join(", ")}.` : "";
    const who = named("Not changed", t.refused.map((r) => r.item)) + named("Check on Roblox", t.unknown), names = who ? mask(h("span", null, who), "friends") : null;
    if (!onScreen()) toast({ text, body: names, ms: 0 }); // the card is closed or gone, what was done must still be said
    else if (names) say.append(names);
    const done = new Set(t.done.map((m) => m.userId));
    data.edit((all) => (action.kind === "exile" ? all.filter((m) => !done.has(m.userId)) : all.map((m) => (done.has(m.userId) ? { ...m, roleId: action.role.id, role: action.role.name, rank: action.role.rank } : m))));
  }

  const el = h("div", { class: "bulk" }, h("div", { class: "bar mid", style: { marginBottom: "0" } }, main.el, every.el, clear.el, count, clearHidden.el, me.changeRank && [pick.el, role.el], me.remove && exile.el, stop.el), say);
  /** Another community in the address, or a closed card or tab: nobody can see Stop any more, so the run ends before the next request. */
  const onScreen = () => here(c) && el.checkVisibility();
  const draw = () => {
    const free = on && !run, some = free && data.picked.size > 0, shown = data.shown(), can = reach(shown);
    main.set({ disabled: !!run }); every.set({ checked: can.length > 0 && can.every((m) => data.picked.has(m.userId)), disabled: !free || !can.length }); clear.set({ disabled: !some }); pick.set({ disabled: !free }); role.set({ disabled: !some }); exile.set({ disabled: !some });
    pick.el.hidden = role.el.hidden = !targets.length; stop.el.hidden = !run; if (!run) stop.set({ label: "Stop", busy: false });
    const n = hidden(shown).size;
    clearHidden.el.hidden = !n || !free;
    count.textContent = `${number(data.picked.size)} selected${n ? `, ${number(n)} hidden` : ""}`;
  };
  draw();
  return { el, roles: (all) => { pick.set(offer(all)); draw(); }, on: () => on && !run, running: () => !!run, why: (m) => spared(m, me) || (run ? "Changes are running" : on ? "" : 'Switch on "Enable bulk actions" first'), draw };
}
