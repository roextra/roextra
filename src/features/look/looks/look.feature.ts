// The chosen look on every page: colours, bars, menu and cards. looks.ts has the rules, lookPage.feature.ts what only some pages need.
// The concept, colours and measures: the "Looks" draft (PR #35). Loaded only while a look is chosen.
import { readKeys, watchKeys, type Feature, type Start } from "../../../core";
import { viewer } from "../../../core/net";
import { door } from "../door.shared";
import { PACK_CSS_KEY as PACK } from "../pack/stored";
import { lookMode, MENU } from "../shapes";
import { sheet } from "../sheet";
import { HERE, lookColours, lookShape } from "./looks";

export const feature: Feature = { on: { id: "look.style", not: "off" }, pages: "*", when: "now" };

const plain = (path: string) => path.replace(/^\/[a-z]{2}(-[a-z]{2})?(?=\/)/i, "").replace(/\/$/, "");
export const start: Start = (ctx) => {
  const put = sheet(ctx, "roxtra-look");
  let pack = !!document.getElementById("roxtra-pack"), newer = false; // the early script has put a worn pack there
  const draw = () => {
    const style = ctx.get("look.style"), closed = ctx.get("bar.sidebarToggle") && ctx.get("bar.sidebarHidden"); // a closed menu keeps no room along the top either
    put((pack ? "" : lookColours(style, ctx.get("theme.accentOn") ? "" : ctx.get("look.accent"))) + lookShape(style, ctx.get("look.menu") === "top" && !closed, ctx.get("bar.sidebarTiny")));
    door.look = lookMode(style); door.wear?.();
  };
  draw();
  ctx.watch(["look.style", "look.accent", "look.menu", "theme.accentOn", "bar.sidebarTiny", "bar.sidebarToggle", "bar.sidebarHidden"], draw);
  const worn = (p: unknown) => { if (pack !== !!p) { pack = !!p; draw(); } };
  ctx.undo(watchKeys([PACK], (c) => { newer = true; worn(c[PACK]); }));
  void readKeys([PACK]).then((g) => { if (!newer && !ctx.signal.aborted) worn(g[PACK]); }, () => {});
  ctx.undo(() => { door.look = ""; door.wear?.(); }); // Roblox's own light or dark comes back

  const links = new Set<HTMLAnchorElement>(), mine = (p: string) => plain(p).replace(new RegExp(`^/users/(${viewer() ?? 0}/)?profile$`), "/profile"); // the menu says /users/profile
  // Keep a second way there until the identical native link is fully in view.
  const visible = new Set<HTMLAnchorElement>();
  const repeat = (a: HTMLAnchorElement) => {
    const li = a.parentElement;
    if (!li || li.hasAttribute("data-rx-custom")) return;
    li.toggleAttribute("data-rx-repeat", li.childElementCount === 1 && [...visible].some((b) => b.href === a.href));
  };
  const header = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const a = e.target as HTMLAnchorElement;
      if (e.intersectionRatio === 1 && a.checkVisibility({ visibilityProperty: true, opacityProperty: true })) visible.add(a);
      else visible.delete(a);
    }
    links.forEach(repeat);
  }, { threshold: 1 });
  ctx.undo(() => header.disconnect());
  ctx.each<HTMLAnchorElement>("#header .rbx-navbar>li:not([data-rx-custom])>a", (a) => {
    if (a.origin !== location.origin || !["/charts", "/catalog"].includes(plain(a.pathname))) return;
    header.observe(a);
    return () => { header.unobserve(a); visible.delete(a); links.forEach(repeat); };
  }, { attrs: ["href"] });
  const here = (a: HTMLAnchorElement) => { if (mine(new URL(a.href).pathname) === mine(location.pathname)) a.setAttribute(HERE, ""); else a.removeAttribute(HERE); };
  ctx.each<HTMLAnchorElement>(`${MENU} nav>ul>li:not(:first-child)>a[href]`, (a) => {
    links.add(a); here(a);
    const li = a.parentElement;
    repeat(a);
    return () => { links.delete(a); a.removeAttribute(HERE); li?.removeAttribute("data-rx-repeat"); };
  }, { attrs: ["href"] });
  ctx.url(() => links.forEach(here));
};
