import type { Choice, Handle, OpenMenu, Select, SelectOptions, SelectState } from "./api";
import { closeAt, float, place } from "./float";
import { iCheck, iDown } from "./icons";
import { add, attr, AWAY, EASE, focused, glide, h, icon, mask, moving, MS, oops, pose, real, run, uid, use, type Job } from "./index";

const CSS = `
.k-mn{min-width:180px}
.k-mn>.k-hl{position:absolute;border-radius:var(--rx-r2);background:var(--rx-hover);pointer-events:none}
.k-mn>button{position:relative;display:flex;align-items:center;gap:10px;width:100%;min-height:36px;padding:6px 10px;border:0;border-radius:var(--rx-r2);background:none;color:var(--rx-text-strong);text-align:start;cursor:pointer;outline-offset:-2px}
.k-mn>button:active{background:var(--rx-press)}
.k-mn>button:disabled{opacity:.45;cursor:default}
.k-mn>button.k-danger{color:var(--rx-neg)}
.k-mn>button>.k-tx{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.k-mn>button>.muted{font-size:12px}
.k-mn>hr{height:1px;margin:6px 10px;border:0;background:var(--rx-line)}
.k-se{display:inline-flex;align-items:center;gap:6px;height:40px;padding:0 10px 0 12px;border:0;border-radius:var(--rx-r2);background:var(--rx-hover);color:var(--rx-text-strong);cursor:pointer;box-shadow:inset 0 0 0 1px var(--rx-line);transition:opacity var(--rx-dur-1) var(--rx-ease)}
.k-se.k-s{height:32px;font-size:13px;background:var(--color-action-standard-background,var(--rx-press));box-shadow:none}
.k-se:disabled{opacity:.45;cursor:default}
.k-se>.muted{white-space:nowrap}.k-se>.k-tx{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600;text-align:start}
.k-se>.k-ic,.k-mn>[aria-expanded]>.k-ic{color:var(--rx-text-muted);transition:rotate var(--rx-dur-2) var(--rx-ease)}
.k-se[aria-expanded=true]>.k-ic,.k-mn>[aria-expanded=true]>.k-ic{rotate:180deg}
.k-mn>[aria-expanded=true]>.muted{visibility:hidden}.k-mn>[aria-level="2"]{padding-inline-start:24px}`;

interface Row { label: string; el: HTMLButtonElement; head?: HTMLButtonElement | undefined }
function rows(el: HTMLElement, list: readonly Row[], close: () => void, reveal?: (r: Row) => void): { on: readonly Row[]; hl: HTMLElement; go(r: Row | undefined): void } {
  const hl = h("div", { class: "k-hl", hidden: true });
  el.prepend(hl);
  const on = list.filter((r) => !r.el.disabled);
  let typed = "", t = 0;
  const go = (r: Row | undefined) => { r?.el.focus({ preventScroll: true }); r?.el.scrollIntoView({ block: "nearest" }); };
  el.addEventListener("focusin", (e) => { hl.hidden = false; glide(hl, e.target as HTMLElement); });
  el.addEventListener("pointermove", (e) => { const b = e.target instanceof Element ? e.target.closest("button") : null; if (b && !b.disabled && b !== focused(el)) b.focus({ preventScroll: true }); });
  el.addEventListener("keydown", (e) => {
    const shown = on.filter((r) => !r.el.hidden), here = (r: Row) => r.el === focused(el), i = shown.findIndex(here);
    const to = e.key === "ArrowDown" ? i + 1 : e.key === "ArrowUp" ? Math.max(i, 0) - 1 : e.key === "Home" ? 0 : e.key === "End" ? -1 : null;
    if (to !== null) { e.preventDefault(); go(shown[(to + shown.length) % shown.length]); return; }
    if (e.key === "Tab") { close(); return; }
    if ((e.key === "Enter" || e.key === " ") && e.repeat) { e.preventDefault(); return; }
    if (e.key.length !== 1 || e.key === " " || e.ctrlKey || e.metaKey || e.altKey) return;
    clearTimeout(t); t = window.setTimeout(() => { typed = ""; }, 600);
    typed += e.key.toLowerCase();
    const from = Math.max(on.findIndex(here) + (typed.length === 1 ? 1 : 0), 0), hit = [...on.slice(from), ...on.slice(0, from)].find((r) => r.label.toLowerCase().startsWith(typed));
    if (hit) { reveal?.(hit); go(hit); }
  });
  return { on, hl, go };
}

function refold(list: HTMLElement, change: () => void): void {
  const kids = [...list.children] as HTMLElement[], top = (k: HTMLElement) => parseFloat(list.style.top) + k.offsetTop - list.scrollTop;
  const was = kids.map((k) => (k.hidden ? null : top(k) + (moving(k) ? pose(k).y : 0)));
  change();
  let fresh = 0;
  const jobs = kids.flatMap((el, i): Job[] => {
    const old = was[i], y = (old ?? 0) - top(el);
    return el.hidden ? [] : old === null ? [{ el, from: AWAY.up, ease: EASE.enter, delay: Math.min(fresh++, 8) * 15 }] : y ? [{ el, from: { y }, exact: true, ms: MS.slow }] : [];
  });
  list.style.overflow = list.offsetHeight < parseFloat(list.style.maxHeight) ? "hidden" : "";
  void run(jobs, () => { list.style.overflow = ""; });
}

export const openMenu: OpenMenu = (anchor, o) => {
  use(CSS);
  const el = h("div", { role: "menu", class: "k-mn", "aria-label": o.label }), list: Row[] = [];
  for (const it of o.items) {
    if (it === "line") { el.append(h("hr", { role: "separator" })); continue; }
    const check = it.checked !== undefined;
    const b = h("button", { type: "button", role: check ? "menuitemcheckbox" : "menuitem", tabindex: -1, class: it.danger ? "k-danger" : null, disabled: it.disabled, "aria-checked": check ? String(it.checked) : null }, it.icon ? icon(it.icon, 18) : null, h("span", { class: "k-tx" }, it.label), it.hint ? h("span", { class: "muted" }, it.hint) : null, it.checked ? icon(iCheck, 16) : null);
    b.addEventListener("click", (e) => { if (!real(e)) return; f.close(); const work: unknown = it.onPress(e); if (work instanceof Promise) work.catch(oops); });
    el.append(b); list.push({ label: it.label, el: b });
  }
  const { on, go } = rows(el, list, () => f.close());
  const f = float(anchor, el, { popup: "menu", focus: () => go(on[0]) });
  return f;
};

export const select: Select = <V extends string>(o: SelectOptions<V>): Handle<SelectState<V>> => {
  use(CSS);
  const s: SelectState<V> = { value: o.value, choices: o.choices, disabled: o.disabled ?? false }, id = uid();
  const text = h("span", { class: "k-tx" }), el = h("button", { type: "button", class: `k-se tint k-${o.size ?? "m"}`, "aria-expanded": "false" }, o.hideLabel ? null : h("span", { class: "muted" }, o.label), text, icon(iDown, 18));
  const name = (): Choice<V> | undefined => s.choices.find((c) => c.value === s.value), grouped = () => s.choices.some((c) => c.group);
  const draw = (moved: boolean) => {
    const label = name()?.label ?? "";
    if (text.textContent !== label) { text.textContent = label; if (moved) void run([{ el: text, from: { y: 4, o: 0 }, ease: EASE.enter }]); }
    attr(el, "aria-label", `${o.label}: ${label}`); attr(el, "aria-haspopup", grouped() ? "tree" : "listbox");
    el.disabled = s.disabled;
  };
  const open = () => {
    const tree = grouped(), chosen = name(), list = h("div", { role: tree ? "tree" : "listbox", class: "k-mn", id, "aria-label": o.label }), all: Row[] = [];
    let head: HTMLButtonElement | undefined, group: string | undefined, unfolded: HTMLButtonElement | undefined;
    const unfold = (next: HTMLButtonElement | undefined) => {
      unfolded = next;
      for (const r of all) if (r.head) r.el.hidden = r.head !== next; else if (r.el.ariaExpanded) attr(r.el, "aria-expanded", String(r.el === next));
      place(list, el);
    };
    const fold = (next: HTMLButtonElement | undefined, to: HTMLButtonElement) => refold(list, () => {
      unfold(next);
      if (next) all.filter((r) => r.head === next).at(-1)?.el.scrollIntoView({ block: "nearest" });
      to.focus({ preventScroll: true }); to.scrollIntoView({ block: "nearest" }); glide(hl, to);
    });
    for (const c of s.choices) {
      if (c.group !== group) {
        group = c.group; head = undefined;
        if (group) {
          const b = head = h("button", { type: "button", role: "treeitem", tabindex: -1, "aria-level": 1, "aria-expanded": "false" }, h("span", { class: "k-tx" }, group), chosen?.group === group ? h("span", { class: "muted" }, chosen.label) : null, icon(iDown, 16));
          b.addEventListener("click", (e) => { if (!list.inert && real(e)) fold(unfolded === b ? undefined : b, b); });
          add(list, b); all.push({ label: group, el: b });
        }
      }
      const now = c.value === s.value;
      const b = h("button", { type: "button", role: tree ? "treeitem" : "option", tabindex: -1, disabled: c.disabled, "aria-level": tree ? (head ? 2 : 1) : null, "aria-selected": String(now) }, c.icon ? icon(c.icon, 18) : null, h("span", { class: "k-tx" }, c.label), c.hint ? h("span", { class: "muted" }, c.hint) : null, now ? icon(iCheck, 16) : null);
      b.addEventListener("click", (e) => { if (list.inert || !real(e)) return; f.close(); if (c.value === s.value) return; s.value = c.value; draw(true); o.onChange(c.value); });
      add(list, b); all.push({ label: c.label, el: b, head });
    }
    if (el.dataset.rxPrivate) mask(list, el.dataset.rxPrivate);
    const { on, hl, go } = rows(list, all, () => f.close(), (r) => { if (r.el.hidden) unfold(r.head); });
    if (tree) list.addEventListener("keydown", (e) => {
      const r = all.find((x) => x.el === focused(list));
      if (e.key === "ArrowLeft" && unfolded && (r?.head ?? r?.el) === unfolded) fold(undefined, unfolded);
      else if (e.key === "ArrowRight" && r?.el.ariaExpanded) { if (unfolded === r.el) go(all[all.indexOf(r) + 1]); else fold(r.el, r.el); }
    });
    const now = on.find((r) => r.el.ariaSelected === "true") ?? on[0];
    const end = () => Math.min(innerHeight, el.closest(".k-wn")?.getBoundingClientRect().bottom ?? innerHeight);
    const roomier = () => { const a = el.getBoundingClientRect(); return a.top > end() - a.bottom ? "up" : "down"; };
    const f = float(el, list, { popup: tree ? "tree" : "listbox", wide: true, get end() { return tree ? end() : undefined; }, get side() { return tree ? roomier() : undefined; }, focus: () => {
      if (tree) {
        list.style.scrollbarGutter = "stable"; list.style.width = `${list.offsetWidth + 1}px`;
        const scrolls = (head: HTMLButtonElement) => { unfold(head); return list.scrollHeight > list.clientHeight; };
        if (!all.some((r) => r.el.ariaExpanded && scrolls(r.el))) list.style.scrollbarGutter = "";
        unfold(now?.head);
      }
      go(now);
    } });
  };
  el.addEventListener("click", (e) => { if (real(e)) open(); });
  el.addEventListener("keydown", (e) => { if ((e.key === "ArrowDown" || e.key === "ArrowUp") && e.isTrusted && el.getAttribute("aria-expanded") !== "true") { e.preventDefault(); open(); } });
  draw(false);
  return { el, set(p) {
    if (p.disabled || p.choices && s.choices.some((c) => !p.choices!.some((n) => n.value === c.value && n.label === c.label && n.disabled === c.disabled))) closeAt(el);
    Object.assign(s, p); draw(true);
  } };
};
