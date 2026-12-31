// A button of ours in Roblox's row of Favorite and Notify: Playlist, Play in Browser.
import { h } from "../../core";
import { MUTED, STRONG } from "./words";

export const ROW = "ul.favorite-follow-vote-share";
/** More than three things do not fit in Roblox's 300 px row: the icons get one line, the votes the next. */
export const rowCss = (id: string): string => `${ROW}{row-gap:8px}${ROW}>.voting-panel{flex-basis:100%}
#${id}{display:flex;flex-direction:column;align-items:center;gap:4px;padding:0;border:0;background:none;color:inherit;font:inherit;font-weight:400;font-size:12px;cursor:pointer}
#${id} svg{width:28px;height:28px;fill:none;stroke:${MUTED};stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}#${id}:hover svg{stroke:${STRONG}}#${id}:focus-visible{outline:2px solid;outline-offset:2px;border-radius:6px}`;

/** `failed` says so on the button; call `ready` to have its name back. */
export function rowButton(id: string, name: string, d: string, attrs: Record<string, string> = {}) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"), path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("aria-hidden", "true"); path.setAttribute("d", d); svg.append(path);
  const word = h("span", null, name), el = h("button", { id, type: "button", ...attrs }, svg, word);
  return { el, failed(why: unknown) { word.textContent = "Try again"; el.title = why instanceof Error ? why.message : ""; }, ready() { word.textContent = name; el.title = ""; } };
}
