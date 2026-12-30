// This reminder only appears on Roblox itself.
import { h, type Feature, type Start } from "../../core";
import { saveSettings } from "../../core/settings/save";
import { enter, icon, iconButton, mount } from "../../ui";
import { iClose, iShield } from "../../ui/icons";

const SLOT = '[data-rx-slot="accounts/notice"]'; // Inside the card: Roblox lays out what stands around it as a row, and a note there pushed the card aside (seen signed out, 2026-12-25: Roblox shows one of two designs)
export const feature: Feature = { on: "ui.loginNotice", pages: ["other"], when: { near: SLOT }, slot: { at: "#login-base :is(.login-header,#login-foundation-heading)", where: "after", height: 68 } };

export const start: Start = (ctx) => {
  if (!ctx.slot) return;
  const title = h("b", null, "Keep your login private");
  const dismiss = iconButton({ icon: iClose, label: "Turn off login reminder", size: "s", onPress: async () => {
    try { await saveSettings({ "ui.loginNotice": false }); }
    catch { title.textContent = "Couldn't turn off this reminder."; }
  } });
  const note = h("div", { class: "note", role: "note" }, icon(iShield, 20), h("div", null, title, h("div", { class: "small muted" }, "Never share cookies or enter a Quick Login code someone sent you.")), dismiss.el);
  // no width of its own: the card is as wide as what is in it
  mount(ctx.slot, { signal: ctx.signal, css: ".note{display:flex;gap:8px;width:0;min-width:100%;padding:4px 0 12px;text-align:start}" }).box.append(note);
  void enter(note, { from: "fade" });
};
