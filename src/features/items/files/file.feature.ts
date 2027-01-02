import { h, type Feature, type Start } from "../../../core";
import { enter, iconButton, mount } from "../../../ui";
import { openMenu } from "../../../ui/float.shared";
import { iDown } from "../../../ui/icons";
import { viewer } from "../../../core/net";
import { asker } from "../ask";
import { economyOf } from "../data";
import { itemOf } from "../page.shared";
import { assetCreator, assetFacts, mayEdit } from "../parse.shared";
import { CSS, fact, iFile } from "../bits";
import { itemRow } from "../card.shared";
import { act, iSave, iTree, jobButton, jobIcon, jobs, note } from "./buttons";
import { VERSIONS_CSS, versions } from "./versions";

const CART = ".item-name-container > .right";
export const feature: Feature = { on: "item.assetTools", pages: ["item"], when: { near: "#item-details .item-info-row-container" } };
export const start: Start = async (ctx) => {
  const item = itemOf(ctx), ask = asker(ctx);
  if (!item) return;
  const facts = await economyOf(ask, item.id), { typeId } = assetFacts(facts), creator = assetCreator(facts), given = (facts as { Name?: unknown }).Name;
  if (!typeId || ctx.signal.aborted) return;
  const name = typeof given === "string" && given.trim() ? given.trim() : `asset-${item.id}`, all = jobs(ctx, { id: item.id, name, typeId }), { el: line, say } = note();

  const [main, ...others] = all, tree = all.find((j) => j.label === "Explorer");
  const more = iconButton({ icon: iDown, label: "More files", size: "s", onPress: () => void openMenu(more.el, { label: "More files", items: others.map((j) => ({ label: j.label, onPress: () => void act(ctx, more, say, j.run) })) }) });
  const row = itemRow(ctx, "file"), box = h("div", null, fact(iFile, "Files", [main && jobButton(ctx, main, say), others.length ? more.el : null], line));
  mount(row, { signal: ctx.signal, css: CSS + VERSIONS_CSS }).box.append(box);

  const icons = h("span", { id: "rx-item-tools" });
  const set = mount(icons, { signal: ctx.signal, css: `:host{flex:none;margin-right:4px}.set{display:inline-flex}.set .k-ic{width:26px;height:26px}` });
  set.box.append(h("span", { class: "set" }, main ? jobIcon(ctx, main, iSave, main.label === "Download" ? main.title : `${main.label}: ${main.title.replace(/^Save /, "save ")}`, say) : null, tree ? jobIcon(ctx, tree, iTree, "Explorer: see what is inside this item's file", say) : null));
  ctx.style(`${CART}:has(#rx-item-tools){display:flex!important;flex-flow:row nowrap!important;align-items:center;width:auto!important;max-width:none!important}`);
  ctx.place(icons, { at: CART, where: "first" });

  let has: { button: HTMLElement; list: HTMLElement } | null = null;
  const own = () => ctx.near(row, () => void ctx.again(async () => {
    if (has || !ctx.get("item.versions") || !creator) return;
    const me = viewer();
    if (!me) return;
    const roles = creator.type === "Group" ? await ask(`https://groups.roblox.com/v1/users/${me}/groups/roles?includeLocked=true`, { parse: (x) => { if (!Array.isArray((x as { data?: unknown } | null)?.data)) throw new Error("No list of communities"); return x; }, private: true, maxAge: 600_000 }) : null;
    if (ctx.signal.aborted || has || !ctx.get("item.versions") || !mayEdit(creator, me, roles)) return;
    has = versions(ctx, item.id, name, say);
    box.querySelector(".v")!.prepend(has.button); box.append(has.list);
    void enter(has.button, { from: "fade" });
  }));
  own();
  ctx.watch(["item.versions"], () => { if (ctx.get("item.versions")) return own(); has?.button.remove(); has?.list.remove(); has = null; });
};
