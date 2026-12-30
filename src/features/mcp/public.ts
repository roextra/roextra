// What other areas may use of Remote control (MCP). Nothing runs on import. Chromium only: `mcpSupported()` is false in Firefox.
// communities: `shareSnapshot(snapshot)` behind a real press on "Share with MCP".
// settings-ui draws the popup row and the activity list: `mcpCall`, `MCP_PERM` and `MCP_LOG_KEY`.
import { send } from "../../core/messages";
import { mcpAsk, mcpShare, type McpStatus, type RoleSnapshot, toStatus } from "./messages";
export { MCP_LOG_KEY, MCP_PERM } from "./messages";
export type { McpLogEntry, McpStatus, RoleSnapshot, SnapshotRole } from "./messages";

export const mcpSupported = (): boolean => !!chrome.runtime.getManifest().optional_permissions?.includes("nativeMessaging");

async function ask(run: () => Promise<McpStatus>, refused: string): Promise<McpStatus> {
  if (!mcpSupported()) return { ok: false, error: "MCP is not available yet. Reopen the RoExtra panel and try again." };
  try { return toStatus(await run(), refused); } catch { return { ok: false, error: "The MCP helper is not installed or did not answer." }; }
}
/** From RoExtra's own pages only. */
export const mcpCall = (op: "connect" | "status" | "disconnect" | "clearLog"): Promise<McpStatus> => ask(() => send(mcpAsk, { op }), "The MCP helper did not accept the request.");
/** Hand the report on two roles to the helper on this computer. Only from the Configure page of that same community, and only on a real press.
 *  Errors come back as fixed text that can be shown as it is. */
export const shareSnapshot = (snapshot: RoleSnapshot): Promise<McpStatus> => ask(() => send(mcpShare, { snapshot }), "The MCP helper did not accept this report.");

// ── the VPN on this computer, for the worker part of saved accounts. Never usable from a page ──
/** `on`: the location Roblox is reached through now, "" for none. `game`: the Roblox app is open. */
export type Vpn = { locations: string[]; on: string; game: boolean };
type UseVpn = (use?: string) => Promise<Vpn>;
// On the worker's own global, which no page can reach: a part of the worker that loads on demand has its own copy of this file.
const here = globalThis as { __rxVpn?: UseVpn };
/** For Remote control's own worker part. */
export const provideVpn = (f: UseVpn): void => { here.__rxVpn = f; };
/** Without `use` it only looks. With it: connects that location, or none for "". Throws when the helper is not connected, or could not do it. */
export const useVpn: UseVpn = async (use) => { if (!here.__rxVpn) throw new Error("not connected"); return here.__rxVpn(use); };
