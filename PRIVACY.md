# RoExtra: privacy

Last changed: 29 December 2026

RoExtra runs inside your own browser. There is no RoExtra server, no account to make and nothing that counts or follows what you do. The people who make RoExtra get no data from it. There are no ads.

## What it reads

RoExtra works on roblox.com with the account you are signed in to. To show a feature it reads what that feature needs: your name and user ID, friends, private messages, items, trades, Robux and transactions, and the games you played.

## What it keeps on your computer

- Your settings, custom CSS and theme packs.
- Your own notes, tags and friend categories.
- How long you played which game.
- Copies of Roblox data for a while, so pages load faster.
- Roblox logins, only of accounts you save in the account switcher.

## Saved Roblox logins

The account switcher needs the login cookie of each account you save. It locks them with AES-256-GCM, with a key made from your passphrase. The passphrase is never written down, so nobody can recover it for you.

You can remove the passphrase on the Accounts page. Then the key is kept next to the logins in your browser: your accounts never lock, and any program on your computer can use them.

- Switching the account switcher off does not erase saved logins. Remove them on the Accounts page.
- An export that includes logins is a plain, readable file. Whoever has that file can use those accounts.

## Who else gets data

| Who | What they get | When |
|---|---|---|
| Roblox | requests from your signed-in account | whenever a feature shows or does something |
| Rolimons (api.rolimons.com) | your IP address; the user ID of a player whose value is shown | while the features with item values are on. You can switch them off |
| Google Fonts | your IP address and the name of the font | only when you pick a Google font |
| Addresses in custom CSS or theme packs | your IP address | only when you add CSS or a pack that loads something from them |
| The chat app you connect (MCP) | what it asks for from your Roblox account | only when you switch Remote control on. It is off at first |

**Remote control** goes through a helper program on your computer. The connected app can act on your account. While your saved accounts are unlocked, it can export their logins too. What it does with the data follows the rules of the company that runs it.

**Disconnect + revoke** ends its access to your browser. A request that is already on its way may still finish, and a chat keeps what it was already given. The helper's own tools and Open Cloud keys you saved go on working until you switch the helper off in your chat app and revoke those keys. More: [helper guide](docs/CHAT.md).

Nobody else gets anything. Your data is not sold, not used for ads and not used to judge credit. RoExtra follows the Chrome Web Store User Data Policy, including its Limited Use requirements.

## Erasing it

Erase saved accounts on the Accounts page. Removing RoExtra from the browser erases everything it kept there. Files you exported and the helper program are yours to delete.

## Questions

Open an issue: https://github.com/roextra/roextra/issues. It is public, so leave out logins and anything private.
