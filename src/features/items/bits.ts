import { h } from "../../core";
import { button, icon, type Child, type Handle, type ButtonState, type IconPath } from "../../ui";
import { skeleton } from "../../ui/flow.shared";
import { copy } from "../../ui/toast.shared";

export const iTag = "M4.5 5.5v6l8.3 8.3 7-7L11.5 4.5h-6a1 1 0 0 0-1 1zM8 8.5v.1";
export const iFile = "M7 4.5h6.5L18 9v10.5H7zM13.5 4.5V9H18";

export const CSS = `
.facts{display:grid}.facts>div+div,.more>:not([hidden])~*{border-top:1px solid var(--rx-line)}
.fact{display:grid;grid-template-columns:22px minmax(min-content,1fr) auto;align-items:center;gap:2px 14px;min-height:56px;padding:10px 0;box-sizing:border-box}
.fact>.k-ic{color:var(--rx-text-muted)}.fact>b{font-size:16px;line-height:24px}
.fact>.v{display:flex;flex-wrap:wrap;justify-content:flex-end;align-items:center;gap:8px;text-align:end;font-size:16px;line-height:24px;font-weight:600;color:var(--rx-text-strong)}
.fact>.v~*{grid-column:2/-1}.fact>.small{color:var(--rx-text-muted)}
.pos{color:var(--rx-pos)}.warn{color:var(--rx-warn)}
.links{display:flex;flex-wrap:wrap;gap:8px;padding-top:4px}.links a{max-width:100%}
.split{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:12px;align-items:start}.split>.k-btn{margin-top:8px}`;

export function fact(path: IconPath, label: string, value: Child, note: Child = null, tip?: string): HTMLElement {
  return h("div", { class: "fact", title: tip }, icon(path, 22), h("b", null, label), h("div", { class: "v num" }, value as never), h("div", { class: "small", role: "status" }, note as never));
}
export const factWaiting = (path: IconPath, label: string): HTMLElement => fact(path, label, skeleton("text", { width: 96 }));

export function copyButton(label: string, text: () => string, title: string): Handle<ButtonState> {
  const b = button({ label, size: "s", onPress: () => copy(text(), b) });
  b.el.title = title;
  return b;
}
