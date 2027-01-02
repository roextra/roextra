import { h, report, type Feature, type Start } from "../../core";
import { button, enter, exit, mount, isStill } from "../../ui";
import { failed, progress, segments } from "../../ui/flow.shared";
import { openTester } from "../catalog-buying/public";
import { asAvatar3dError, loadViewer, plainNote, playEmote, type ViewerHandle } from "../avatar/public";
import { viewer } from "../../core/net";
import { statusOf } from "./ask";
import { itemOf } from "./page.shared";
import { Cannot, kindOf, sourceOf, type Kind } from "./source";
import { modeOf, stages, type Mode, type Stage } from "./stages";

type Shown = Mode | "picture";
const PICTURE = ".item-details-thumbnail-container", NATIVE = "button.enable-three-dee";
const CSS = `
:host{position:absolute;inset:0;z-index:6;pointer-events:none;border-radius:inherit}
.pick{position:absolute;left:50%;bottom:16px;translate:-50%;pointer-events:auto;background:var(--rx-surface-2);--rx-knob:var(--rx-text-strong)}.pick>button[aria-checked=true]{color:var(--rx-surface-0)}
.busy{position:absolute;left:50%;top:24px;translate:-50%;width:120px;transition:opacity var(--rx-dur-1) var(--rx-ease)}.busy.off{opacity:0}
.view{position:absolute;inset:0;overflow:hidden;pointer-events:auto;border-radius:inherit;background:var(--rx-floor);color:var(--rx-on-floor);--rx-text:var(--rx-on-floor);--rx-text-strong:var(--rx-on-floor);--rx-text-muted:var(--rx-on-floor);--rx-hover:color-mix(in srgb,var(--rx-on-floor) 9%,transparent);--rx-press:color-mix(in srgb,var(--rx-on-floor) 16%,transparent);--color-action-standard-background:var(--rx-press);--rx-surface-3:var(--rx-press)}
.view.behind{opacity:0;pointer-events:none}
.stage{position:absolute;inset:0 0 60px}.stage.behind{opacity:0;pointer-events:none}
.try{position:absolute;left:20px;top:20px}
.say{position:absolute;inset:auto 16px 68px;text-align:center}
.stop{position:absolute;inset:0;display:grid;place-content:center;justify-items:center;gap:12px;padding:56px 24px 0;text-align:center}.stop .k-fa{justify-items:center}.emote{position:absolute;inset:24px 24px 12px}`;

export const feature: Feature = { on: "item3d.enabled", pages: ["item", "bundle"], when: { near: PICTURE } };
export const start: Start = async (ctx) => {
  const item = itemOf(ctx), picture = ctx.hit;
  if (!item || !(picture instanceof HTMLElement)) return;
  let mode: Mode = modeOf(ctx.get("item3d.on")), open = false, pressed = false, twice = false, kind: Kind | null = null;

  const host = h("div", { id: "rx-item-3d" }), root = mount(host, { signal: ctx.signal, css: CSS });
  const pick = segments<Shown>({ label: "Show this item", value: "picture", choices: [{ value: "picture", label: "Item" }, { value: "item", label: "3D" }, { value: "me", label: "On me" }], onChange: (to) => { pressed = true; if (to === "picture") close(); else show(false, to); } });
  pick.el.classList.add("pick");
  const test = button({ label: "Test on avatar", size: "s", onPress: () => { line.textContent = ""; openTester(ctx, [{ id: item.id, kind: item.type === "Bundle" ? "bundle" : "asset" }], test.el).catch(() => { line.textContent = "Couldn't open this. Try again."; }); } });
  test.el.classList.add("try"); test.el.title = "Try this item together with others in the UGC Tester. Nothing is worn or bought"; test.el.hidden = true;
  const paintTest = () => { test.el.hidden = !ctx.get("avatar.ugcTester") || (kind?.is !== "asset" && kind?.is !== "bundle"); };
  ctx.watch(["avatar.ugcTester"], paintTest);
  const busy = h("div", { class: "busy off" }, progress({ label: "Building the 3D model", value: null }).el);
  const line = h("p", { class: "small say", role: "status" }), floor = h("div"), view = h("div", { class: "view", hidden: true }, floor, test.el, line);
  root.box.append(view, busy, pick.el);
  ctx.place(host, { at: () => document.querySelector(PICTURE), where: "last" });
  ctx.style(`${PICTURE}:has(>#rx-item-3d){position:relative}${PICTURE}:has(>#rx-item-3d) ${NATIVE}{display:none!important}`);

  const kindNow = async (signal: AbortSignal): Promise<Kind> => (kind ??= await kindOf({ signal }, item, Number(document.querySelector<HTMLElement>("#asset-resale-data-container[data-is-bundle=false]")?.dataset.assetType) || 0));

  const s = stages();
  const byItself = () => { if (!pressed && ctx.get("item3d.on") !== "click") show(true); };
  async function draw(auto: boolean): Promise<void> {
    const box = h("div", { class: "stage behind" }), stop = new AbortController(), signal = AbortSignal.any([ctx.signal, stop.signal]);
    let v: ViewerHandle | null = null;
    const stage: Stage = { end: (gently) => { stop.abort(); if (gently) void exit(box, { to: "fade" }).then(() => v?.destroy()); else { v?.destroy(); box.remove(); } } };
    s.build(stage);
    floor.append(box); busy.classList.remove("off");
    const live = () => {
      if (!s.ready(stage)) return false;
      box.classList.remove("behind"); busy.classList.add("off"); void enter(box, { from: "fade" });
      if (view.classList.contains("behind")) { view.classList.remove("behind"); view.inert = false; void enter(view, { from: "fade" }); }
      pick.set({ value: mode });
      return true;
    };
    const fail = (text: string, again: unknown = null) => {
      if (signal.aborted) return;
      if (auto && !pressed) {
        close();
        if (again && !twice) { twice = true; ctx.after(((again as { retryAfter?: number }).retryAfter || 15) * 1000, byItself); }
        return;
      }
      line.textContent = "";
      box.replaceChildren(h("div", { class: "stop" }, again ? failed(text, again, () => void draw(false)) : h("p", { role: "alert" }, text)));
      live(); v?.destroy();
    };
    try {
      const k = await kindNow(signal);
      signal.throwIfAborted();
      pick.el.lastElementChild!.toggleAttribute("hidden", k.is === "emote"); paintTest();
      if (k.is === "emote") {
        const e = h("div", { class: "emote" }); box.append(e);
        if (!await playEmote(e, item!.id, signal, isStill())) return fail("This emote has no preview.");
        if (live()) line.textContent = "Emotes play on a stand-in body.";
        return;
      }
      const { src, note } = await sourceOf({ signal }, item!, k, mode, viewer()), api = await loadViewer();
      signal.throwIfAborted();
      const first = (!auto || pressed) && !s.shown();
      v = api.mountViewer({ signal }, box, src, { rateLimitUi: first });
      if (first) live();
      await v.ready;
      signal.throwIfAborted();
      if (!first) live();
      busy.classList.add("off"); line.textContent = note;
    } catch (e) {
      if (signal.aborted) return;
      if (e instanceof Cannot) return fail(e.message);
      const status = statusOf(e), err = asAvatar3dError(e), retryAfter = err.retryAfter || Number((e as { retryAfter?: unknown }).retryAfter) || 0, why = status === 401 || status === 403 ? "login" : status === 429 ? "rate" : err.kind;
      if (why === "error") report(ctx.name, e);
      fail(plainNote(why, retryAfter), why === "rate" ? { retryAfter } : why === "error" ? e : null);
    }
  }
  function show(auto: boolean, to = mode): void {
    if (open && auto) return;
    const behind = open && view.classList.contains("behind"), visible = open && !behind, alreadyBuilds = behind && to === mode;
    mode = to; open = true;
    view.hidden = false; view.inert = auto; view.classList.toggle("behind", auto);
    if (!auto && !visible) void enter(view, { from: "fade" });
    if (!alreadyBuilds) void draw(auto);
  }
  function close(): void {
    if (!open) return;
    open = false; line.textContent = ""; busy.classList.add("off"); pick.set({ value: "picture" });
    if (view.classList.contains("behind")) { view.hidden = true; s.close(false); } else void exit(view, { to: "fade", remove: false }).then((ended) => { if (ended) s.close(false); });
    s.stopBuilding();
  }
  ctx.undo(() => s.close(false));

  if (ctx.get("item3d.on") !== "click" && viewer()) void ctx.again(async () => { if ((await kindNow(ctx.signal)).is !== "none" && !ctx.signal.aborted) byItself(); });
};
