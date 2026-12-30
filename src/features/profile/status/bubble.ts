import { h, type Ctx } from "../../../core";
import { mask } from "../../../ui";
import { enter, MORE, oops, pageCss, real } from "../page.shared";

const CSS = `
[data-rx=bubble]{margin-top:12px}[data-rx=bubble][hidden]{display:none}
.rx-bubble{display:block;width:fit-content;max-width:min(420px,100%);margin:0;padding:8px 14px;border:0;border-radius:4px 16px 16px 16px;background:var(--rx-surface-2);color:var(--rx-text-strong);font:inherit;text-align:start;overflow-wrap:anywhere}
button.rx-bubble{cursor:pointer;transition:background-color var(--rx-dur-1) var(--rx-ease)}button.rx-bubble:hover{background:var(--rx-press)}button.rx-bubble:focus-visible{outline:2px solid var(--rx-focus);outline-offset:2px}
.rx-bubble.rx-empty{color:var(--rx-text-muted)}`;

export function showBubble(ctx: Ctx, uid: number, own: boolean, status: string, save: (now: string) => void): void {
  let placed = false;
  pageCss(CSS);
  const host = mask(h("div", { "data-rx": "bubble" }), "friends");
  const draw = () => {
    const edit = own && ctx.get("profile.statusEdit");
    host.hidden = !status && !edit;
    if (host.hidden) return;
    const el = edit ? h("button", { type: "button", class: `rx-bubble${status ? "" : " rx-empty"}`, title: "Edit your status" }, status || "Add a status") : h("p", { class: "rx-bubble" }, status);
    if (edit) el.addEventListener("click", (e) => {
      if (real(e)) void import("./statusEdit").then((m) => m.editStatus(ctx, uid, (now) => { status = now; save(now); draw(); })).catch(oops);
    });
    host.replaceChildren(el);
    if (placed) return;
    placed = true;
    ctx.place(host, { at: MORE, where: "after" });
    void enter(host);
  };
  draw();
  if (own) ctx.watch(["profile.statusEdit"], draw);
}
