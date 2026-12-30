// Your eight emote slots. Pick a slot or an emote to preview it on the 3D avatar. Nothing is sent until you explicitly assign or empty a slot.
import { h } from "../../../../../core";
import { button } from "../../../../../ui";
import { emptyState, skeleton } from "../../../../../ui/flow.shared";
import { textField } from "../../../../../ui/forms.shared";
import { item as itemRow, text } from "../../../../../core/lookups";
import { send } from "../../../api/avatar.shared";
import { diffEmotes, emoteStep, emptyEmoteSlots, EMOTE_ASSET_TYPE, readEmotes, setEmoteSlot, type Emote, type EmoteSlots } from "../../../look/emotes";
import { inventoryUrl } from "../../../look/owned";
import { parseRefs } from "../../../look/refs";
import { AVATAR_URL } from "../../../look/steps";
import { read, sleep, type Life } from "../../../net";
import { moreEmotes, type Emotes } from "../../../tools/ownedPage";
import { failed, picture } from "../../../view.shared";
import type { Screen } from "../app";
import type { Play } from "../engine";
import { cardEl, mark } from "../cards";
import { COVERED, sawIt, watchBar } from "../visible";

const slotsNow = (life: Life): Promise<EmoteSlots> => read(life, AVATAR_URL, { parse: readEmotes, fresh: true, private: true, retry: false, hidden: true });
const EARLY = "Your slots are not here yet. Try again in a moment.";
const IDLE_NOTE = "Pick a slot and an emote to preview, then assign it.";
/** One explicit slot write at a time across panel reopens: reopening waits for an in-flight save before reading slots. */
let line: Promise<void> = Promise.resolve();
export const screen: Screen = (e, ctx) => {
  const slots = h("div", { class: "slots", role: "group", "aria-label": "Emote slots" }, skeleton("box", { height: 90 }));
  const note = h("p", { class: "small muted", role: "status" }, IDLE_NOTE), grid = h("div", { class: "items" }), foot = h("div");
  const owned: Emotes = { rows: [], next: "" }, cards = new Map<number, HTMLElement>();
  /** `have`: what Roblox has. `picked`: emote selected for explicit assignment. `previewing`: whether a non-idle preview is active on the stage. */
  let have: EmoteSlots | null = null, picked: Emote | null = null, previewing = false, activePlay: Play | null = null, previewSlot: { slot: number; name: string } | null = null, at = 1, saving = false, activeOp: "assign" | "empty" | null = null, lookSeq = 0;

  const samePlay = (a: Play | null | undefined, b: Play | null | undefined): boolean =>
    a === b || (!!a && !!b && (("emote" in a && "emote" in b && a.emote === b.emote) || ("move" in a && "move" in b && a.move === b.move) || ("file" in a && "file" in b && a.file === b.file)));
  const sameSlot = (): boolean => !!have && !!picked && have[at - 1]?.assetId === picked.assetId;
  const assign = button({ label: "Assign to slot 1", size: "s", disabled: true, onPress: () => { if (!picked) return; void commit(picked, at); } });
  const stop = button({ label: "Stop preview", kind: "quiet", size: "s", disabled: true, onPress: () => stopPreview() });
  const empty = button({ label: "Empty slot 1", kind: "quiet", size: "s", disabled: true, onPress: () => { if (!have?.[at - 1]) return; void commit(null, at); } });
  const bar = watchBar(h("div", { class: "actions" }, assign.el, stop.el, empty.el), ctx.signal);

  const playStage = (what: Play): boolean => {
    try { activePlay = e.stage.act(what, e.store.look.type) ?? what; return true; }
    catch { activePlay = null; return false; }
  };
  const pickedLine = (slotNo: number) => `${previewing ? "Previewing" : "Picked"}${slotNo ? ` · Slot ${slotNo}` : ""}`;
  const describePreview = () => {
    if (saving) return;
    if (picked) {
      const seen = previewing ? `Previewing ${picked.name}.` : `Couldn't preview ${picked.name}.`;
      note.textContent = !have ? `${seen} ${EARLY}`
        : sameSlot() ? `${picked.name} is already in slot ${at}. Pick another slot to move it.`
        : `${seen} Press "Assign to slot ${at}" to save${previewing ? "" : " it anyway"}.`;
    } else if (previewing && have?.[at - 1]) {
      note.textContent = `Previewing slot ${at}: ${have[at - 1]!.name}.`;
    } else {
      note.textContent = IDLE_NOTE;
    }
  };
  const select = (x: Emote) => {
    lookSeq++;
    previewSlot = null;
    previewing = playStage({ emote: x.assetId });
    picked = x;
    draw();
    describePreview();
  };
  const stopPreview = () => {
    lookSeq++;
    picked = null;
    previewSlot = null;
    previewing = false;
    activePlay = null;
    playStage({ move: "idle" });
    draw();
    if (!saving) note.textContent = IDLE_NOTE;
  };

  const cells = emptyEmoteSlots().map(() => h("div")), picks: HTMLElement[] = [], drawn: string[] = [];
  const draw = () => {
    if (have) {
      if (cells[0]!.parentElement !== slots) slots.replaceChildren(...cells);
      have.forEach((x, i) => {
        const key = `${x?.assetId} ${x?.name}`, had = cells[i]!.matches(":focus-within");
        if (drawn[i] === key) return picks[i]!.setAttribute("aria-pressed", String(at === i + 1)); // the slot that was pressed keeps the focus
        drawn[i] = key;
        const pick = picks[i] = h("button", { type: "button", class: "slot", "aria-pressed": String(at === i + 1), "aria-label": `Slot ${i + 1}: ${x?.name ?? "empty"}`, title: x?.name ?? "Empty" }, x ? picture(ctx, "assets", x.assetId) : h("span", { class: "pic" }), h("span", { class: "small" }, String(i + 1)));
        pick.addEventListener("click", (ev) => {
          if (!ev.isTrusted) return;
          at = i + 1;
          if (!picked) {
            lookSeq++;
            if (x) { previewSlot = { slot: i + 1, name: x.name }; previewing = playStage({ emote: x.assetId }); if (!previewing) previewSlot = null; }
            else if (previewing) { previewSlot = null; previewing = false; playStage({ move: "idle" }); }
          }
          draw();
          describePreview();
        });
        cells[i]!.replaceChildren(pick);
        if (had) pick.focus();
      });
    }
    for (const [id, c] of cards) {
      const slotNo = (have?.findIndex((s) => s?.assetId === id) ?? -1) + 1;
      const isPicked = picked?.assetId === id;
      mark(c, slotNo > 0);
      if (isPicked) c.setAttribute("data-preview", "true"); else c.removeAttribute("data-preview");
      const sub = c.querySelector(".sub");
      if (sub) sub.textContent = isPicked ? pickedLine(slotNo) : slotNo ? `Slot ${slotNo}` : "\u00a0";
    }
    assign.set({ label: `Assign to slot ${at}`, disabled: saving || !have || !picked || sameSlot(), busy: saving && activeOp === "assign" });
    stop.set({ disabled: !previewing && !picked });
    empty.set({ label: `Empty slot ${at}`, disabled: saving || !have || !have[at - 1], busy: saving && activeOp === "empty" });
  };
  /** What came of a press. It is saved also when the panel is gone by then, so the user still hears it. */
  const tell = (text: string, kind: "good" | "bad" = "bad") => { note.textContent = text; if (ctx.signal.aborted) e.say(text, kind); };
  /** Explicit single-slot write (`x` = emote, `null` = empty). Guarded so duplicate rapid clicks or delayed responses never write twice. */
  function commit(x: Emote | null, slot: number): Promise<void> {
    if (saving) return Promise.resolve();
    if (!have) { tell(EARLY); return Promise.resolve(); }
    if (x ? have[slot - 1]?.assetId === x.assetId : !have[slot - 1]) return Promise.resolve();
    const seen = sawIt(bar); // could it be seen: a question for now, not for when its turn comes
    saving = true;
    activeOp = x ? "assign" : "empty";
    draw();
    const run = line.then(async () => {
      try { await save(x, slot, seen); }
      finally { saving = false; activeOp = null; draw(); }
    });
    line = run.catch(() => {});
    return run;
  }
  const finish = (next: EmoteSlots, x: Emote | null, slot: number) => {
    have = next;
    if (x) {
      if (picked?.assetId === x.assetId) picked = null;
      const free = have.findIndex((s) => !s);
      if (at === slot && free >= 0) at = free + 1;
    }
    draw();
    tell(x ? `${x.name} is in slot ${slot}` : `Slot ${slot} is empty`, "good");
  };
  /** False: it is not saved, and the note says why. */
  async function save(x: Emote | null, slot: number, seen: Promise<boolean>): Promise<boolean> {
    const before = have!, want = setEmoteSlot(before, slot, x);
    try {
      if (!await seen) { tell(COVERED); return false; }
      note.textContent = "Saving…";
      let other: EmoteSlots | null = null;
      const r = await send(e.ctx, e.me, async () => {
        let now = await slotsNow(e.ctx);
        if (diffEmotes(before, now).length) { await sleep(e.ctx, 2000); now = await slotsNow(e.ctx); } // Roblox can be a moment behind itself
        if (diffEmotes(before, now).length) { other = now; return { error: "Your slots were changed somewhere else, so nothing was sent. They are up to date now: press again." }; }
        if (!diffEmotes(now, want).length) { other = now; return { error: x ? `${x.name} is already in slot ${slot}.` : `Slot ${slot} is already empty.` }; }
        return emoteStep(want);
      }, (id) => x?.assetId === id ? x.name : `#${id}`);
      if (r.state !== "refused") e.host({ rxEditor: "saved" });
      if (r.state === "done") { finish(want, x, slot); return true; }
      if (r.state === "unknown") {
        const now = await slotsNow(e.ctx).catch(() => null);
        if (now) {
          have = now;
          if (!diffEmotes(now, want).length) { finish(now, x, slot); return true; }
        }
        tell(r.why);
        return false;
      }
      tell(r.why);
      have = other ?? await slotsNow(e.ctx).catch(() => before);
    } catch (err) { tell(err instanceof Error ? err.message : "Nothing was sent. Try again."); }
    return false;
  }
  const card = (x: Emote) => {
    const slotNo = (have?.findIndex((s) => s?.assetId === x.assetId) ?? -1) + 1;
    const isPicked = picked?.assetId === x.assetId;
    const c = cardEl(e, {
      name: x.name,
      line: isPicked ? pickedLine(slotNo) : slotNo ? `Slot ${slotNo}` : "",
      pic: picture(ctx, "assets", x.assetId),
      on: slotNo > 0,
      press: () => select(x),
    });
    if (isPicked) c.setAttribute("data-preview", "true");
    cards.set(x.assetId, c);
    return c;
  };
  const load = (): Promise<void> => line.then(() => slotsNow(ctx)).then((s) => {
    if (ctx.signal.aborted) return;
    have = s;
    const free = s.findIndex((x) => !x);
    at = free < 0 ? 1 : free + 1;
    draw();
    if (picked) describePreview();
  }, (x: unknown) => { if (!ctx.signal.aborted) slots.replaceChildren(failed("Couldn't load your emote slots.", x, () => void load())); });
  const unseen = (l: Emotes) => l.rows.filter((x) => !cards.has(x.assetId)).map(card);
  const more = async (): Promise<void> => {
    foot.replaceChildren(skeleton("box", { height: 120 }));
    try {
      await moreEmotes(ctx, owned);
      grid.append(...unseen(owned));
      foot.replaceChildren(...(owned.next ? [button({ label: "Load more", onPress: () => void more() }).el] : owned.rows.length ? [] : [emptyState({ title: "No emotes yet", text: "Emotes you own show up here." })]));
    } catch (x) { if (!ctx.signal.aborted) foot.replaceChildren(failed("Couldn't load your emotes.", x, () => void more())); }
  };
  /** One may have been bought in another tab: the newest are on the first page. What failed is read at the next return. */
  const newer = async (): Promise<void> => {
    if (owned.next === "") return; // the first page is on its way, or its failure is shown
    const now: Emotes = { rows: [], next: "" };
    try { await read(ctx, inventoryUrl(EMOTE_ASSET_TYPE, null), { parse: (x) => x, private: true, maxAge: 0, retry: false }); await moreEmotes(ctx, now); } catch { return; } // asks Roblox whatever is kept; moreEmotes then finds that answer
    if (ctx.signal.aborted) return;
    const els = unseen(now);
    grid.prepend(...els);
    if (els.length && owned.next === null) foot.replaceChildren(); // "No emotes yet"
  };
  const byLink = async (v: string) => {
    const mine = ++lookSeq;
    const ref = parseRefs(v)[0];
    if (!ref || ref.kind !== "asset") return link.set({ error: "That is not an emote" });
    let row: Awaited<ReturnType<typeof itemRow>> = null;
    try { row = await itemRow(ctx, `Asset:${ref.id}`); }
    catch {
      if (ctx.signal.aborted || mine !== lookSeq) return;
      return link.set({ error: "That couldn't be looked up. Try again." });
    }
    if (ctx.signal.aborted || mine !== lookSeq) return;
    if (!row || row["assetType"] !== EMOTE_ASSET_TYPE) return link.set({ error: "That is not an emote" });
    link.set({ error: null, ...(link.input.value === v ? { value: "" } : {}) });
    select({ assetId: ref.id, name: text(row["name"]) ?? `#${ref.id}` });
  };
  const link = textField({ label: "Emote by link or ID", placeholder: "roblox.com/catalog/…", onSubmit: (v) => void byLink(v) });
  const previewLink = button({ label: "Preview", size: "s", onPress: () => void byLink(link.input.value) });
  e.stage.onUnmoved?.((failedPlay) => {
    if (!previewing && !picked) return false;
    if (failedPlay !== undefined && !samePlay(failedPlay, activePlay)) return false;
    const failedName = previewSlot?.name ?? "that emote";
    previewSlot = null;
    previewing = false;
    activePlay = null;
    draw();
    if (picked) describePreview(); // it can still be assigned: only the picture of it is missing
    else if (!saving) note.textContent = `Couldn't preview ${failedName}. No slot was changed.`;
    return true;
  }, ctx.signal);
  void load(); void more();
  ctx.back(65_000, () => void newer());
  ctx.undo(() => { lookSeq++; activePlay = null; playStage({ move: "idle" }); });
  return h("div", { class: "form", style: { maxWidth: "none" } },
    h("div", { style: { position: "sticky", top: "calc(-1 * var(--rx-s3))", zIndex: "2", background: "var(--rx-surface-1)", paddingBlock: "var(--rx-s2)", display: "grid", gap: "var(--rx-s2)" } }, slots, bar, note),
    grid, foot, h("div", { class: "under", style: { alignItems: "end" } }, h("div", { style: { flex: "1", minWidth: "0" } }, link.el), previewLink.el));
};
