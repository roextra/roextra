// Somebody's status message in a bubble under their bio. On your own profile it is a button when editing is on.
import { type Feature, type Start } from "../../../core";
import { viewer } from "../../../core/net";
import { MORE } from "../page.shared";
import { readStatus } from "../statusText";

export const feature: Feature = { on: "profile.status", pages: ["profile"], when: "now" }; // it pushes the page: asked long before Roblox draws it

/** Your own, as you saved it: the answer read before that is kept for five minutes, and Roblox's public copy can be older too. */
let saved = { uid: 0, status: "", at: 0 };
export const start: Start = async (ctx) => {
  const uid = ctx.page.id;
  if (!uid) return;
  const status = saved.uid === uid && Date.now() - saved.at < 300_000 ? saved.status : await readStatus(ctx, uid);
  if (status) void import("./bubble").catch(() => {}); // fetched while Roblox draws the bio; asked again below if it failed
  if (!await ctx.find(MORE)) return;
  const own = viewer() === uid; // at the start the page did not say yet
  if (!own && !status) return;
  const { showBubble } = await import("./bubble");
  if (!ctx.signal.aborted) showBubble(ctx, uid, own, status, (now) => { saved = { uid, status: now, at: Date.now() }; });
};
