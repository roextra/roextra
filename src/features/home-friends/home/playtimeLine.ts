// One quiet line under the friends row: how long you played today, this week and this month, and your top games. Only numbers kept on this device.
import { h, type Ctx } from "../../../core";
import { send } from "../../../core/messages";
import { button, mask, mount, tip } from "../../../ui";
import { rollingNumber } from "../../../ui/flow.shared";
import { toast } from "../../../ui/toast.shared";
import { openPage } from "../../foundation/public";
import { formatDuration } from "../../servers/public";
import { games } from "../data/api.shared";
import { homeBox } from "./box";
import type { PlaytimeSummary } from "./playtime-model";

const CSS = `:host{min-width:0;container-type:inline-size}.line{display:flex;flex-wrap:wrap;align-items:center;gap:4px 20px;min-height:40px;color:var(--rx-text-muted)}
.top{flex:1 1 200px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.end{margin-left:auto;margin-right:-10px}
@container(max-width:740px){
.line{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:4px 8px;overflow-wrap:anywhere}
.line>span{grid-column:span 2}.line>b{grid-column:1/4}.line>.end{grid-area:1/4/2/-1;margin:0;justify-self:end;min-width:0;max-width:100%}
.line .end .k-btn{max-width:100%;white-space:normal;height:auto;min-height:32px;padding:4px}
.line .num{display:block}.line .k-roll{flex-wrap:wrap;white-space:pre-wrap}
.line>.top{grid-column:1/-1;min-height:20px}
}`;

/** Puts the line there. The result takes newer numbers. */
export function playtimeLine(ctx: Ctx, sum: PlaytimeSummary): (sum: PlaytimeSummary | null) => void {
  let seen = false, latest: PlaytimeSummary | null = sum;
  const host = h("section", { "data-rx": "playtime", "aria-label": "Your playtime" }), root = mount(host, { signal: ctx.signal, css: CSS });
  const spans = (["today", "week", "month"] as const).map((k) => ({ k, n: rollingNumber(sum[k], formatDuration) })), top = h("span", { class: "top" });
  root.box.append(mask(h("div", { class: "line" }, h("b", null, "Your playtime"),
    spans.map(({ k, n }) => h("span", null, { today: "Today ", week: "7 days ", month: "30 days " }[k], h("b", { class: "num" }, n.el))), top,
    h("span", { class: "end" }, button({ label: "Open Playtime", kind: "quiet", size: "s", onPress: () => send(openPage, { page: "playtime" }).catch((e: Error) => { toast({ text: e.message, kind: "bad" }); }) }).el)), "roxtra"));
  const names = () => {
    const s = latest;
    if (!s?.top.length) return;
    void ctx.again(() => games(ctx, s.top.map((t) => Number(t.u))).then((g) => { // names are extra: without them the line just ends earlier
      if (s !== latest || ctx.signal.aborted) return;
      const best = s.top.flatMap((t) => { const name = g.get(Number(t.u))?.name; return name ? [`${name} ${formatDuration(t.minutes)}`] : []; });
      top.textContent = best.length ? `Most played: ${best.join(", ")}` : ""; tip(top, "roxtra", top.textContent);
    }));
  };
  void homeBox(ctx, host);
  ctx.near(host, () => { seen = true; names(); });
  return (s) => {
    latest = s;
    host.hidden = !s;
    top.textContent = ""; top.removeAttribute("title"); tip(top, "roxtra", "");
    for (const { k, n } of spans) n.set({ value: s?.[k] ?? 0 });
    if (seen) names();
  };
}
