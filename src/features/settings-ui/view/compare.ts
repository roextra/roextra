import { iBothWays } from "./icons";
import { button, h, icon, isStill } from "./kit";
import { beforePicture, afterPicture } from "./parts";
import type { Show } from "./stage";

const ALL_BEFORE = 100, ALL_AFTER = 0, LOOK_AT_BEFORE_MS = 900;

export function compare(id: string, title: string, onPlay?: () => void): Show {
  const before = h("img", { alt: "", decoding: "async", draggable: false }), after = h("img", { alt: "", decoding: "async", draggable: false });
  const divider = h("input", { type: "range", min: 0, max: 100, step: 1, "aria-label": `${title}: before on the left, after on the right` });
  const sides = { before: button({ label: "Before", kind: "quiet", onPress: () => choose(ALL_BEFORE) }), after: button({ label: "After", kind: "quiet", onPress: () => choose(ALL_AFTER) }) };
  const picture = h("div", { class: "film" }, before, h("div", { class: "cover" }, after), h("div", { class: "divider", "aria-hidden": "true" }, icon(iBothWays, 24)), divider);
  const el = h("div", { class: "show compare" }, picture, h("div", { class: "sides", role: "group", "aria-label": `${title}: before or after` }, h("i"), sides.before.el, sides.after.el));
  let turn = 0;

  const move = (at: number, glide: boolean) => {
    el.classList.toggle("drag", !glide);
    el.style.setProperty("--at", `${at}%`);
    divider.value = String(at);
    sides.before.set({ pressed: at === ALL_BEFORE }); sides.after.set({ pressed: at === ALL_AFTER });
  };
  const rest = () => { clearTimeout(turn); turn = 0; };
  const choose = (at: number) => { rest(); move(at, true); };
  const load = () => { if (before.hasAttribute("src")) return; before.setAttribute("src", beforePicture(id)); after.setAttribute("src", afterPicture(id)); };
  const stop = () => { if (turn) choose(ALL_AFTER); };
  divider.addEventListener("input", () => { rest(); move(Number(divider.value), false); });
  move(ALL_AFTER, false);

  return {
    el, load, stop,
    play() {
      onPlay?.();
      load();
      if (isStill()) return;
      rest();
      move(ALL_BEFORE, false);
      turn = window.setTimeout(() => choose(ALL_AFTER), LOOK_AT_BEFORE_MS);
    },
    release() { stop(); before.removeAttribute("src"); after.removeAttribute("src"); },
    get ready() { return Promise.race([Promise.allSettled([before.decode(), after.decode()]).then(() => {}), new Promise<void>((go) => setTimeout(go, 600))]); },
    get playing() { return turn > 0; },
    pinned: false,
  };
}
