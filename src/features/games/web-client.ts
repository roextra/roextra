// Opens Roblox's web client for a game. Loaded when a Play in Browser button is pressed (browser.feature.ts, servers/game/web.ts).
import type { Ctx } from "../../core";
import { whoIs } from "../../core/net";
import type { Game } from "./game.shared";

/** The id Roblox's page makes for the user before it opens the client. */
async function joinId(user: number): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`wasm-hash-v1:${user}`)));
  return "3f" + Array.from(hash.slice(0, 8), (b) => b.toString(16).padStart(2, "0")).join("");
}
type Gpu = { requestAdapter(o: object): Promise<{ features: Set<string>; info?: { architecture?: string; vendor?: string; description?: string } } | null> };
/** The client does not fall back by itself: WebGPU needs a real graphics card with compressed textures. */
async function renderer(): Promise<"webgpu" | "webgl"> {
  const a = await (navigator as { gpu?: Gpu }).gpu?.requestAdapter({ powerPreference: "high-performance" }).catch(() => null);
  return a && (a.features.has("texture-compression-bc") || a.features.has("texture-compression-etc2")) && !/swiftshader/i.test(`${a.info?.architecture} ${a.info?.vendor} ${a.info?.description}`) ? "webgpu" : "webgl";
}

/** What the client reads from its address besides the place (its WasmPlayer.js, 0.751). */
export type Into = { gameInstanceId?: string | null; accessCode?: string | null; privateServerLinkCode?: string | null; launchData?: string | null; eventId?: string | null };
export async function openClient(ctx: Ctx, placeId: number, into: Into): Promise<void> {
  const user = await whoIs(ctx);
  if (!user) throw new Error("Log in to Roblox first.");
  const url = new URL("https://play.roblox.com/games/start");
  for (const [k, v] of Object.entries({ placeId: String(placeId), ...into, joinAttemptId: crypto.randomUUID(), wasmJoinId: await joinId(user), renderer: await renderer() })) if (v) url.searchParams.set(k, v);
  if (!window.open(url.href, "_blank")) location.assign(url.href); // new tabs are blocked
}
/** The game of this page, with what its address asks for. */
export function openPage(ctx: Ctx, game: Game): Promise<void> {
  const here = new URLSearchParams(location.search), gameInstanceId = game.rootPlaceId === game.placeId ? here.get("gameInstanceId") : null;
  return openClient(ctx, game.placeId, { launchData: here.get("launchData"), eventId: here.get("eventId"), gameInstanceId,
    privateServerLinkCode: gameInstanceId ? null : here.get("privateServerLinkCode") || document.getElementById("game-detail-meta-data")?.dataset["privateServerLinkCode"] || null });
}
