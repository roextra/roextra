// "Reload the page" in the popup (settings-ui/pages/popup.ts): keeps your place on the page and the steps of the Back button.
import type { Feature, Start } from "../../core";
import { pageAgain } from "./messages";
import { stepAgain } from "./step";

export const feature: Feature = { on: "always", pages: "*", when: { message: "rx-again" } };
export const start: Start = (ctx) => ctx.receive(pageAgain, () => {
  setTimeout(() => { // the answer goes out first
    if (!("onpagereveal" in window) || matchMedia("(prefers-reduced-motion:reduce)").matches) return location.reload();
    stepAgain(scrollY);
  });
});
