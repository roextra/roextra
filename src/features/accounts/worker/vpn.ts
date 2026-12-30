// Which way each account reaches Roblox. The connection is the whole computer's, one at a time: the site, the app and Studio go through it.
// So a switch goes: old login out, connection changed, new login in (swap.ts). No login is ever in the browser while the other one's address is used.
import { useVpn, type Vpn } from "../../mcp/public";
import { AcctError, type Vault } from "../vault/format";
import { steady } from "./roblox";

const place = (name: string) => name ? name.replaceAll("_", " ") : "your own address";
/** The connection we made last, until it is taken down again: when the helper is gone, one may still be on. */
const K_ON = "rx.accounts.vpn";
/** Without `use` it only looks. */
export async function vpn(use?: string): Promise<Vpn> {
  try {
    if (use) await chrome.storage.local.set({ [K_ON]: use }); // before it is on, so that it is never on without this
    const r = await useVpn(use);
    if (use !== undefined && !use) await chrome.storage.local.remove(K_ON);
    if (use !== undefined) await steady();
    return r;
  } catch (e) {
    const why = e instanceof Error ? e.message : "";
    throw new AcctError("vpn", why === "no such location" ? `There is no VPN location called ${place(use!)} on this computer any more. Choose another one for this account.`
      : why === "no connection" ? `Roblox can't be reached through ${place(use!)} right now.`
      : why === "still on" ? "Windows did not disconnect the VPN that is on."
      : "The VPN can't be checked, because the RoExtra helper did not answer. Connect MCP in the RoExtra panel, and update the helper if it is older than this version.");
  }
}
/** Back to the connection from before. Once that one is on, a Roblox that does not answer must not keep the old login out: it can only go that way. */
export const goBack = (to: string): Promise<unknown> => vpn(to).catch(async (e) => { if ((await vpn()).on !== to) throw e; });
/** The connection for `wish`, the account's own choice. undefined: nobody uses a VPN and none is on, so there is nothing to look after. */
export async function wayFor(v: Vault, wish = ""): Promise<string | undefined> {
  if (wish || v.accounts.some((a) => a.vpn)) return wish;
  return await onNow() ? "" : undefined;
}
/** Which one is on. Throws when nobody can tell and we did make one. */
export const onNow = (): Promise<string> => vpn().then((n) => n.on, async (e) => { if ((await chrome.storage.local.get(K_ON))[K_ON]) throw e; return ""; });
/** Before a login is touched. Gives the connection to go back to when `to` is another one than now, else undefined. */
export async function leaving(to: string | undefined): Promise<string | undefined> {
  if (to === undefined) return undefined;
  const { on, game, locations } = await vpn();
  if (on === to) { if (on) await vpn(on); return undefined; } // still there, but does it still work?
  if (game) throw new AcctError("vpn", "Quit Roblox first, also its icon beside the clock. It is signed in by itself, so it would show this account at the other address.");
  if (to && !locations.includes(to)) throw new AcctError("vpn", `There is no VPN location called ${place(to)} on this computer any more. Choose another one for this account.`);
  return on;
}
