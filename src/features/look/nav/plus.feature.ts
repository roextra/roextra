import type { Feature, Start } from "../../../core";
import { LISTS, rowKeys } from "../layout/live";
import { isPlus } from "../layout/model";

export const feature: Feature = { on: "bar.hidePlus", pages: "*", when: "now" };

export const start: Start = (ctx) => ctx.each(LISTS.sidebar, (menu) => {
  const mark = () => { for (const { li, key } of rowKeys(menu)) li.toggleAttribute("data-rx-plus", isPlus(key)); };
  mark();
  const observer = new MutationObserver(mark);
  observer.observe(menu, { subtree: true, childList: true, attributeFilter: ["href"] });
  return () => { observer.disconnect(); for (const li of menu.children) li.removeAttribute("data-rx-plus"); };
});
