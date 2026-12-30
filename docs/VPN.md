# A VPN location per account (Windows)

On the Accounts page each saved account gets a choice: **No VPN**, or one of your locations. When you switch, RoExtra takes the old login out, changes the connection, checks that Roblox is reached through it, and only then puts the new login in. If any of that fails, you stay on the account you had.

It is a real VPN connection, so the Roblox app and Studio go through it as well, not only the browser. Everything else on the PC keeps your normal connection.

## Set it up once

1. Install WireGuard: `winget install WireGuard.WireGuard`
2. Get one WireGuard file per location from your VPN. Proton VPN: account.protonvpn.com, Downloads, WireGuard configuration. Name each file after its location, like `Canada.conf`, and put them in one folder.
3. Connect MCP in the RoExtra panel ([how](CHAT.md)), with the helper of this version.
4. Run `.\scripts\vpn.ps1 -From C:\path\to\folder` and say yes to Windows. Then delete your copies of the files: they hold private keys.

`.\scripts\vpn.ps1 -Remove` takes it all away.

## Good to know

- One location at a time, for the whole PC. If Studio is open with another account, that account goes through the same location.
- Quit the Roblox app before you switch to an account with another location, also its icon beside the clock. It has its own login.
- An appeal as another saved account (from a chat) goes through that account's connection too, and back afterwards. So the Roblox app must be closed for it when the two differ.
- If the VPN server stops answering, Roblox stops loading. It does not fall back to your own address. Switching to an account with another location, or with No VPN, still works then. After a restart of the PC the last location connects again.
- A page that is open during a switch keeps the live connection it has until it reloads. RoExtra reloads the www.roblox.com tabs; other programs, like Studio, keep theirs until they are closed.
- Use **Log in to another** on the Accounts page to log in to a new account through its location from the first moment.
- A few of Roblox's addresses are on networks shared with other companies and stay outside: create.roblox.com (its data does go through), pictures, downloads, and now and then a game server.
- It changes your address and nothing else. Roblox can still tell that accounts belong together in other ways, such as the same PC.
