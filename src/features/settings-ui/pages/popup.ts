// The toolbar popup: Streamer mode, and the switches for the Roblox page in the current tab. Everything else is one press away.
import { h, readStored, setting, settingsReady, watchSettings, type SettingId } from "../../../core";
import { open } from "../../../core/messages";
import { saveSettings } from "../../../core/settings/save";
import { button, enter, mount } from "../../../ui";
import { disclosure, emptyState } from "../../../ui/flow.shared";
import { toggle } from "../../../ui/forms.shared";
import { ownPage } from "../../../ui/own-page";
import { hiddenParts, PARTS, togglePreset, type Part } from "../../look/public";
import { mcpSupported } from "../../mcp/public";
import { keyNames } from "../../catalog-buying/public";
import { logo } from "../logo";
import { switchesFor, type PageSwitch } from "../popup/match";
import { remote } from "../popup/remote";
import { KEYS } from "../view/app-css";

const CSS = `header,footer,.pr{display:flex;align-items:center;gap:12px}
header{padding:14px 16px 6px;font-size:20px;line-height:26px;font-weight:700;color:var(--rx-text-strong)}
.pr{justify-content:space-between;padding:8px 16px}.pr>div{min-width:0}.pr .k-ck{flex:none}
h2{padding:14px 16px 4px}h3{margin:14px 0 4px}
#here{max-height:264px;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;padding-bottom:6px}#here .pr{padding:4px 16px}
#here .k-em{padding:12px 24px 20px}
#keys{display:flex;gap:4px}${KEYS}
#save-error{padding:4px 16px;color:var(--rx-neg)}
#more{padding:0 16px;border-top:1px solid var(--rx-line)}#mcp{padding-bottom:12px}#mcp-st{margin-bottom:8px}
#mcp-log-list{max-height:180px;overflow-y:auto;scrollbar-width:thin}.lg{padding:6px 0;border-top:1px solid var(--rx-line);overflow-wrap:anywhere}.r-error{color:var(--rx-neg)}
footer{padding:12px 16px;border-top:1px solid var(--rx-line)}footer>:first-child{flex:1}`;
ownPage();
const host = h("div");
document.body.append(host);
const { box, signal } = mount(host, { css: CSS });
const masks: Record<Part, string> = {
  robux: "Robux balance", ownName: "your name and avatar", friends: "other players", chat: "chat", groups: "communities",
  amounts: "transaction amounts", trades: "trade details", servers: "server links", personal: "account details", roxtra: "RoExtra details",
};

async function main(): Promise<void> {
  const [, list] = await Promise.all([settingsReady(), fetch("popup.json").then((r) => r.json() as Promise<PageSwitch[]>)]);
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const error = h("p", { id: "save-error", role: "alert", hidden: true }), reload = button({ label: "Reload the page", onPress: () => void again() });
  /** The page does it itself, so the browser can fade over (look/again.feature.ts). One without our script: a plain reload. */
  async function again() {
    if (tab?.id !== undefined) try { open(await chrome.tabs.sendMessage(tab.id, { type: "rx-again" }, { frameId: 0 })); } catch { await chrome.tabs.reload(tab.id); }
    close();
  }
  // What was changed since the page loaded, as it was then: the button is still there when the popup is opened again. It belongs to one load of the page.
  const KEY = `rx.popup.${tab?.id}`, loadOf = async () => (await chrome.webNavigation.getFrame({ tabId: tab!.id!, frameId: 0 }))?.documentId;
  let was: Record<string, boolean> = {};
  try {
    const kept = (await chrome.storage.session.get(KEY))[KEY] as { load: string; was: typeof was } | undefined;
    if (kept && kept.load === await loadOf()) was = kept.was;
  } catch { /* then it lasts as long as the popup */ }
  const owes = () => Object.keys(was).length > 0;
  async function changed(id: string, on: boolean) {
    if (was[id] === on) delete was[id]; else was[id] ??= !on;
    if (!owes()) reload.el.hidden = true; else if (reload.el.hidden) void enter(reload.el, { from: "fade" });
    try { const load = await loadOf(); if (load) await chrome.storage.session.set({ [KEY]: { load, was } }); } catch { /* as above */ }
  }
  reload.el.id = "reload"; reload.el.hidden = !owes();
  /** Rejects after saying so: the switch goes back by itself. */
  const keep = async (save: Promise<void>) => {
    error.hidden = true;
    try { await save; } catch (e) { error.textContent = "Couldn't save. Try again."; void enter(error, { from: "up" }); throw e; }
  };
  const row = (title: string, sub: string | Node | null, right: Node) => h("div", { class: "pr" }, h("div", null, sub ? h("b", null, title) : title, sub && h("p", { class: "muted small" }, sub)), right);

  const status = h("span"), scope = h("span"), coverage = h("span", { id: "coverage", role: "status" }, status, scope);
  let saving = false;
  const change = async () => {
    const now = setting("streamer.preset"), next = togglePreset(now, now === "off" ? (await readStored())["streamer.last"] : null);
    await saveSettings({ "streamer.preset": next, ...(now === "off" ? {} : { "streamer.last": now }) }, { "streamer.preset": now });
  };
  const streamer = toggle({ label: "Streamer mode", hideLabel: true, onChange: () => {
    // A restored Custom preset may be empty: show the saved state, not the press. Disabling the switch here would drop the keyboard focus.
    drawStreamer();
    if (saving) return;
    saving = true;
    void keep(change()).then(finish, finish);
    function finish() { saving = false; drawStreamer(); }
  } });
  streamer.el.id = "streamer";
  streamer.el.setAttribute("aria-describedby", "coverage");
  function drawStreamer() {
    const preset = setting("streamer.preset"), parts = hiddenParts(setting), empty = preset === "custom" && !parts.length;
    streamer.set({ checked: !!parts.length, disabled: empty });
    if (empty) status.replaceChildren("Custom · Nothing hidden. ", h("a", { href: "options.html#privacy/streamer-mode", target: "_blank", rel: "noopener" }, "Choose masks"));
    else if (!parts.length) status.textContent = "Off · Nothing hidden";
    else status.textContent = (preset === "custom" ? "Custom" : preset === "recording" ? "Recording" : "Streaming") + " · " +
      (parts.length === PARTS.length ? `All ${parts.length} masks on` : "Masks " + parts.map((p) => masks[p]).join(", "));
  }
  drawStreamer();

  const combo = String(setting("search.shortcut"));
  const search = setting("search.enabled") && combo !== "off" ? row("Power Search", "People, games, items and your games", h("span", { id: "keys" }, keyNames(combo).map((k) => h("kbd", null, k)))) : null;
  const heading = h("h2", { id: "here-h" });
  const here = h("div", { id: "here", role: "group", "aria-labelledby": "here-h" }), draws: (() => void)[] = [];
  function showPage(url: string) {
    const mine = switchesFor(url, list);
    const www = url.startsWith("https://www.roblox.com/"), creator = url.startsWith("https://create.roblox.com/");
    if (search) search.hidden = !www;
    scope.textContent = creator ? " Creator Hub pages are not masked." : "";
    heading.textContent = creator ? "Creator Hub" : "For this page";
    draws.length = 0;
    here.replaceChildren();
    if (!mine.length) here.append(emptyState(www || creator ? { title: "No quick switches here", text: "See all options in Settings." } : { title: "No Roblox page open", text: "Open one to see its features here." }));
    for (const { id, title } of mine) {
      const t = toggle({ label: title, hideLabel: true, checked: setting(id as SettingId) === true, onChange: (on) => keep(saveSettings({ [id]: on })).then(() => { if (t.el.isConnected) void changed(id, on); }) });
      t.el.dataset["id"] = id;
      draws.push(() => t.set({ checked: setting(id as SettingId) === true }));
      here.append(row(title, null, t.el));
    }
  }
  showPage(tab?.url ?? "");
  const updated = (id: number, info: { url?: string; status?: string }, current: chrome.tabs.Tab) => {
    if (id !== tab?.id || (info.url === undefined && info.status !== "loading")) return;
    if (info.status === "loading") was = {};
    reload.el.hidden = !owes();
    showPage(info.url ?? current.url ?? "");
  };
  chrome.tabs.onUpdated.addListener(updated);
  signal.addEventListener("abort", () => chrome.tabs.onUpdated.removeListener(updated));
  signal.addEventListener("abort", watchSettings((changed) => {
    if (changed("streamer.preset") || PARTS.some((p) => changed(`streamer.p.${p}`))) drawStreamer();
    for (const draw of draws) draw();
  }));

  const all = button({ label: "Settings", kind: "primary", onPress: () => { void chrome.runtime.openOptionsPage(); close(); } });
  all.el.id = "all";
  const more = mcpSupported() ? disclosure({ label: "Remote control (MCP)", body: remote }).el : null;
  box.append(h("header", null, logo(24), "RoExtra"), row("Streamer mode", coverage, streamer.el), ...(search ? [search] : []),
    heading, here, error,
    ...(more ? [h("div", { id: "more" }, more)] : []), h("footer", null, all.el, reload.el));
}
main().catch(() => {
  box.append(emptyState({ title: "Couldn't load the popup", text: "The settings page may still open.", action: button({ label: "Settings", kind: "primary", onPress: () => void chrome.runtime.openOptionsPage() }).el }));
});
