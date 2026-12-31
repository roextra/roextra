// "Reload the page" in the popup (settings-ui/pages/popup.ts). The browser fades over (move.early.ts) only for a real step, never for a reload,
// so this is a step to the same address that keeps your place on it and the steps of the Back button.
import type { Feature, Start } from "../../core";
import { pageAgain } from "./messages";

export const feature: Feature = { on: "always", pages: "*", when: { message: "rx-again" } };
export const start: Start = (ctx) => ctx.receive(pageAgain, () => {
  setTimeout(() => { // the answer goes out first
    if (!("onpagereveal" in window) || matchMedia("(prefers-reduced-motion:reduce)").matches) return location.reload();
    const at = location.pathname + location.search;
    try { sessionStorage.setItem("rx.again", JSON.stringify([at, location.hash, scrollY])); } catch { return location.reload(); }
    location.replace(location.origin + at); // the origin too: a path can start with "//", which alone would be another site
  });
});
