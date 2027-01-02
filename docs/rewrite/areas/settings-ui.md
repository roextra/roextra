# Settings, popup and activity pages (`settings-ui`)

The plan from before the rewrite, with its measurements of 0.8.0, is in version 1.1.0 (not in this repository). In the tables below **S** = `test/e2e-settings.mjs`, **R** = `test/e2e-rxsettings.mjs`, **N** = `test/e2e-notify.mjs`.

## The settings page

One page with every setting. The same code (`view/app.ts`) draws it on our own page (`pages/options.ts`) and on the RoExtra side of Roblox's settings (`panel/panel.ts`, a header with a switch and one search for both sides).

- **Left:** where to start (Highlights), Your changes, 11 sections, Presets & backup. Its rows never move.
- **Above the cards:** the open section's groups in one line that stays in view; the one you are at is marked while you scroll.
- **Middle:** a card per group with one plain sentence, then one line per setting: name, "n options", control. Options are folded under their setting. A group of more than 9 shows 7 and "n more".
- **Right (from 1000 px of page width):** the stage. What the setting under the pointer or the keyboard does: its before and after pictures or a big clip, one sentence, warnings, and the small print behind "Details". Narrower: the same under the row, behind a small "i".
- **Highlights:** the best settings as cards with their clip and switch.

| File | What |
|---|---|
| `sections.ts` | where every setting stands, and which ones are Highlights. A new setting without a place fails `sections.test.mjs` |
| `text/` | names, one sentence, small print, warnings |
| `view/cards.ts`, `row.ts` | groups and lines; rows are made when first shown |
| `view/stage.ts`, `compare.ts`, `gallery.ts` | clips and words; before and after; Highlights |
| `view/nav.ts`, `pick.ts` | the list at the left and the groups above the cards; what a search and Your changes show |
| `view/manage.ts` | presets, backup, reset, about: its own file, loaded when opened |
| `clips/<setting id>.webm` | the clip of a setting you do something with: point, press, type |
| `clips/<setting id>.off.avif`, `.on.avif` | the same page before and after, of a setting that only changes what is there |
| `clips/pack-<id>.webp` | Home in each theme pack of ours, on its card |

**Addresses:** `options.html#people`, `#people/alerts` (a group), `#changed`, `#manage`, `#about`, `?q=words`. Roblox's own hash is never written.

### Clips

Films of the built extension on Roblox's real pages (kept copies, no account, no network), with made-up people: `scripts/clips/`. No drawn examples: when a feature changes its look, film it again.

- `node scripts/clips/record.mjs home home.usernames` films one into `masters/` in `RX_CLIPS`, the folder with the kept pages (outside the repo). `RX_OUT` is the build. A scene that never uses the pointer after the switch becomes two pictures, by itself.
- What a scene in `scripts/clips/scenes/` may say:
  - `page`: the address, like "/home". `settings`: stored before the page opens; everything else is at its default. `store`: other things in `chrome.storage.local`.
  - `answers`: `{ "https://host/path*": JSON or ({ url, method, body }) => JSON }`, asked before `answers.mjs`. `css`: extra styles for the page.
  - `see`: what the clip shows, a selector or `{ x, y, width, height }` in page pixels, widened to 16:10. `wide`: how many page pixels wide; 640 to 900 reads well. `at`: where `see` sits in the picture, `[0.5, 0.5]` is the middle.
  - `spot`: the part everybody should look at; the rest gets darker. Films only: two pictures are compared as they are. `off: false`: the setting is not switched during the clip. `ownWindow`: the scene sets its own window size in `before`, and all of that is filmed. `inFrame`: what the scene presses is in a frame of another site. Presses do not reach it while the picture is zoomed in, so the whole window is filmed and cut afterwards.
  - `before(s)`: open menus, scroll, wait for pictures. Not filmed. `play(s)`: filmed, 3 to 7 seconds.
- A page that scrolls while it is filmed is filmed a second time, whole window and then cut, because the sharper close-up cannot follow it. A scene with `screen: { bars: true }` always goes that way: a close-up leaves the scrollbar out.
- `node scripts/clips/encode.mjs home.usernames` makes the files in `clips/` from it. `PICTURE_CRF` and `FILM_CRF` set the size against the quality. All clips together stay under 28 MB, which makes a zip of about 30 MB: the updater refuses a release over 32 MB.
- `node scripts/clips/packs.mjs` puts each theme pack on and takes its picture.
- A setting without a clip of its own shows the clip of the setting it hangs on.
- A clip plays three times, then rests on its last picture. With reduced motion only that picture shows.
- Before and after lie on top of each other. It opens on Before and wipes to After once; the two big buttons do the same, and the divider can be dragged or moved with the arrow keys. With reduced motion it opens on After.
- They must hold no real player, account name or private amount: look at each one before it is committed.

## Data

### 2.1 Storage (`chrome.storage.local`; no shape changes)

| Key | Shape | Used by |
|---|---|---|
| `roxtra.settings` | `{ [id]: boolean / string / number }`, changed values only, plus `streamer.last` | read and write |
| `roxtra.friends.pins@<uid>`, `roxtra.tags.cats@<uid>` | shapes owned by `home-friends` | export reads, import merges |
| `rx.nt.log@<uid>` | `{t,id,n,u,k:"online"/"game",g,rp}[]` | activity: read, delete |
| `rx.nt.alerts@<uid>` | `{t,id,type,name,message}[]` | activity: read, delete |
| `rx.nt.friends@<uid>` | `number[]` | activity: read, write |
| `rx.nt.items@<uid>` | `{id,type,name,target:number/null,added}[]` | activity: read, write; `watch.ts` writes it too |
| `rx.nt.creators@<uid>` | `{id,type:"User"/"Group",name,added}[]` | activity: read, write |
| `rx.nt.names` | `{[id]:{n,u}}`, shared by all accounts | activity: read, write |
| `rx.us.last`, `rx.us.names`, `rx.us.mig.*` | user scope helpers | read, through helpers |
| `mcp.log` | `{t,tool,target,result,code?,undo?,ms}[]` | popup: read |
| `rx.popup.<tab>` (session) | `{load, was}`: that load of the page, and each switch changed since as it was | popup: read, write. Shows Reload the page again |
| `roxtra.themePack`, `roxtra.themeCss` | owned by `look` | hosted block |

**Export file:** `roextra-settings.json`. Every setting id at its current value, plus `roxtra.friendData: {v:1, accounts}`. It must stay readable both ways: 0.8.0 files import here, and new files import in 0.8.0. Files with old ids (`retro.corners`, `retro.font`, `perf.lowPowerThumbs`, `store.psRegen`) still import.

The file includes friend pins, categories and titles for up to 50 accounts. Older pins stored as digits export as numbers. A partial export requires confirmation and shows how many accounts would be left out. Private notes, saved logins and unscoped lists stay out.

An import never enables a risky setting or turns an existing opt-in off when the file requests On. Each changed setting must still have its previous value when saved. A Custom mask also checks the previous Streamer preset, even when the file omits the preset. Friend details merge separately. Inside Roblox, each batch covers up to 32 accounts to fit the worker’s 64-key limit. Retrying a partial merge keeps prior additions.

### 2.2 Messages

| Message | Direction | Note |
|---|---|---|
| `rx-save-settings {patch, expected?}` | panel to worker | from Roblox's page or ours; the worker refuses unknown ids and bad values |
| `rx-reset-settings` | panel to worker | `{ids?}`: these, or everything |
| `rx-open-page {page, q?}` | content to worker | our settings (`q`: a search, at most 80 characters), Activity or Accounts; rate limited. Playtime opens as a window (servers) |
| `rx-mcp {op}` | popup to worker | `status`, `connect`, `disconnect`, `clearLog` |
| `rx-again` | popup to the page (`look/again.feature.ts`) | load again with a fade; no answer: `tabs.reload` |

Roblox is asked only by the Activity page: who is signed in, names (`users/v1/users`, up to 100 ids), and the friend list (since 2026-12 without names).

## Rules

### Saving
| Rule | Proof |
|---|---|
| Only changed keys are stored, never all defaults | `settingscore.test` |
| Saves run one at a time across pages; two edits at once both survive | `settingscore.test`, `settingslock.test`, R "overlapping edits" |
| One storage read and one listener per tab | `settingsmemo.test` |
| A late save reply cannot bring back an older value | R "a late save reply" |
| Undo and import never overwrite a newer edit | S "queued Undo", S "a queued import cannot raise" |
| A later edit cancels the earlier Undo | S "a later edit invalidates" |
| A failed save says so and shows the stored value | untested |
| A failed text save keeps the draft and offers Try again | untested |
| Turning Streamer mode off remembers the preset | S "the shortcut remembers" |

### Controls
| Rule | Proof |
|---|---|
| A storage update never interrupts a slider drag | S "does not interrupt a slider drag" |
| A focused slider follows another tab and keeps focus | S "a focused slider follows" |
| A cancelled drag goes back to the stored value | untested |
| The greeting and custom CSS boxes save 500 ms after typing stops, or on blur | S "keeps CSS edits", "survives blur" |
| In Your changes, a row at its default stays until you leave it | S "keeps focus across a slider default" and "dropdown default" |
| Children, grandchildren and list-dependent children disable correctly | S "child disabled", "grandchild", "enabled after choosing Custom"; `optionsearch.test` |
| `search.navPower` also needs `search.enabled` | S "search footer points to" |

### Search and navigation
| Rule | Proof |
|---|---|
| Every setting stands in one group and can be reached | `sections.test`, `pages.browser` |
| Everyday words, old labels, list choices, section and group names match | `search.test`, `sections.test` |
| A child match also shows its parent, marked as context | `views.test` |
| A found setting says why: the sentence or the choice with the word | `views.test` |
| Reload keeps the section; Back and Forward change it | `pages.browser` |
| No layout shift on load (under 0.02) | `pages.browser` |

### Safety
| Rule | Proof |
|---|---|
| The worker saves only real settings with valid values, all or nothing | `settings-write.test` |
| On Roblox's page, what acts on the account and custom CSS take a press in plain sight (95 %, elsewhere 50 %) | `panel.browser` |
| Script-made clicks, changes, files and key presses save nothing | `panel.browser` |
| A file cannot turn on account actions, background work or anything that launches Roblox | `import.test` |
| A file cannot weaken a confirmation or raise the Robux limit | `settings-write.test` |
| CSS from a file is shown, then applied only by its own press | `import.test`, `pages.browser` |
| Presets never turn on a risky setting; they leave the account switcher and safety settings alone | `presets.test` |
| Names from Roblox are shown as text, never as HTML | `pages.browser` |

### Inside Roblox's settings
| Rule | Proof |
|---|---|
| Nothing but the header loads until RoExtra is opened | `panel.browser` |
| Roblox's form is hidden, not removed; what was typed stays | `panel.browser` |
| Roblox replacing its menu or the whole layout keeps the panel open | `panel.browser` |
| `?roxtra=settings` opens it, then is removed | `panel.browser` |
| Turning `settings.inRoblox` off removes everything at once | `panel.browser` |
| Both sides have their menu, title and content at the same place | `panel.browser` |
| On a wide window Roblox's own forms stand in two columns (CSS only, `panel/account-css.ts`) | looked at |

### Popup
| Rule | Proof |
|---|---|
| Language prefix, `/groups`, `/discover` and `/users/<id>` count as the main page | untested in any browser script (**ran** by hand here) |
| A failed save flips the switch back and says so | untested |
| MCP: a failed disconnect keeps the permission and the button | untested in the popup |

### Activity
| Rule | Proof |
|---|---|
| Each account sees only its own data; choosing friends needs the signed-in account | N "account 2" checks |
| Delete all asks first and removes one account's log only | N "Delete all" |
| Typing keeps focus across a redraw | N "typing keeps focus" |
| Follows the signed-in account until you pick another; looks again at most once a minute | untested |
| Old data without an account moves to the signed-in account once | `userscope` and `notify` unit tests (other areas) |

## Private parts (streamer mode)

| Where | Part |
|---|---|
| Activity: names and games in the log, watched friends, the friend picker | `friends` |
| Account picker (Activity, Playtime): names become "Account 1", "Account 2" | `ownName` |
| Popup: targets and undo text in the remote control list | `roxtra` |
| Examples: samples only while any part is hidden | all |

Watched items and creators stay readable: they are public. The clips show made-up people only.
