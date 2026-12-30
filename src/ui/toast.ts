import type { Copy, Toast, Undoable } from "./api";
import { beside, dock } from "./dock";
import { iCheck, iClose, iWarn } from "./icons";
import { button, h, icon, iconButton, use } from "./index";

const CSS = `
.k-ts{display:flex;align-items:center;gap:10px;min-height:48px;width:max-content;max-width:min(460px,100%);padding:4px 8px 4px 16px;border-radius:var(--rx-r3);background:var(--rx-surface-2);color:var(--rx-text-strong);box-shadow:var(--rx-shadow-2)}
.k-ts>.k-good{color:var(--rx-pos)}.k-ts>.k-bad{color:var(--rx-neg)}
.k-ts>.k-tx{flex:1;min-width:0;padding:8px 0}`;

const open = new WeakMap<HTMLElement, { close(): void; sticky: boolean; plain: boolean }>();
export const toast: Toast = (o) => {
  use(CSS);
  const bad = o.kind === "bad", act = o.action, line = h("div", null, o.text);
  let t = 0, up = true;
  // asked again when the time is up: a message that moves on when its window closes never hears that the pointer left
  const wait = () => { clearTimeout(t); if (up && o.ms !== 0) t = window.setTimeout(() => el.matches(":hover,:focus-within") ? wait() : close(), o.ms ?? 5000); };
  const el = h("div", { class: "k-ts", role: bad ? "alert" : "status" }, o.kind && o.kind !== "info" ? h("span", { class: `k-${o.kind}` }, icon(bad ? iWarn : iCheck)) : null, h("div", { class: "k-tx" }, line, o.body),
    act ? button({ label: act.label, kind: "quiet", size: "s", onPress: () => { close(); act.onPress(); } }).el : null, iconButton({ icon: iClose, label: "Close message", size: "s", onPress: () => close() }).el);
  // never disappears while someone reads it or is about to press it
  for (const k of ["pointerleave", "focusout"]) el.addEventListener(k, wait);
  const gone = dock(el, "middle"), sticky = o.ms === 0;
  function close(): void { if (!up) return; up = false; clearTimeout(t); open.delete(el); gone(); }
  open.set(el, { close, sticky, plain: !act });
  let expiring = 0;
  if (!sticky || !act) for (const c of beside(el)) {
    const note = open.get(c);
    if (!note) continue;
    if (!act && c !== el && note.plain && note.sticky === sticky && c.textContent === el.textContent) note.close();
    else if (!sticky && !note.sticky && !c.matches(":hover,:focus-within") && ++expiring > 3) note.close();
  }
  wait();
  return { close, set(p) { line.textContent = p.text; wait(); } };
};
export const undoable: Undoable = (text, undo) => toast({ text, ms: 8000, action: { label: "Undo", onPress: undo } });

/** A page without the focus, or one that forbids it, may not use the clipboard the new way; the old way still works then. */
async function put(text: string): Promise<boolean> {
  try { await Promise.race([navigator.clipboard.writeText(text), new Promise((_, no) => setTimeout(no, 1500))]); return true; } catch { /* the old way */ }
  const box = h("textarea", { "aria-hidden": "true", style: { position: "fixed", opacity: "0" } });
  box.value = text; document.body.append(box); box.select();
  try { return document.execCommand("copy"); } catch { return false; } finally { box.remove(); }
}
const names = new WeakMap<HTMLElement, string>();
export const copy: Copy = async (text, b) => {
  const ok = await put(text), say = ok ? "Copied" : "Couldn't copy";
  if (!b) { toast({ text: say, kind: ok ? "good" : "bad" }); return ok; }
  const name = names.get(b.el) ?? b.el.ariaLabel ?? b.el.textContent ?? "";
  names.set(b.el, name); b.set({ label: say });
  setTimeout(() => { names.delete(b.el); b.set({ label: name }); }, 1500);
  return ok;
};
