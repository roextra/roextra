// What the Accounts page, the Switch Accounts window and MCP can do with saved accounts.
// Everything runs in one queue (login.ts): a check puts another login in the browser for a moment, so two must never overlap.
// Lists, errors and answers never carry a login. The one exception is the export the user asked for.
import { forget as forgetViewer, readSettings } from "../../../core/worker";
import type { AccountsForMcp, AccountPick } from "../public";
import { loginOf, makeLock, passphraseProblem, relock, seal, toB64, unlockKey, unseal } from "../vault/crypto";
import {
  type Account, AcctError, checkCookie, cleanVpn, Damaged, dropAccount, makeAccount, MAX_ACCOUNTS, moveAccount, packVault, patchAccount, type Profile, type PublicAccount, putAccount, redact, scrub, type Sealed, setAccountVpn, type Vault, type Who,
} from "../vault/format";
import { exportJson, parseImport } from "../vault/transfer";
import { alone, changed, digest, endSwap, getLive, isSwapping, K_BACK, K_MARKER, type Live, loginMark, mustBe, removeLive, together, useState, WWW } from "./login";
import { headshot, headshots, unsure, whoAmI } from "./roblox";
import { isOurWindow, mayAsk, ownUrl, PAGE, windowMoved } from "./senders";
import {
  answerQuestion, dropQuestion, K_KEY, K_OPEN, K_PENDING, K_VAULT, keyFor, lookAtMarker, namesShown, openKey, type Question, rawVault, readMarker, readVault, recover, renewedFor, savedLogin, signOut, tryLogin, unfinished, writeVault,
} from "./swap";
import { leaving, onNow, vpn, wayFor } from "./vpn";

type Sender = chrome.runtime.MessageSender;
type Input = Record<string, unknown>;
const isOn = async (): Promise<boolean> => (await readSettings()).get("accounts.enabled") === true;
const off = () => new AcctError("off", "The account switcher is turned off in RoExtra settings.");
const bad = () => new AcctError("bad", "Bad request.");
const list = (v: Vault): PublicAccount[] => v.accounts.map(redact);
const isUnlocked = (v: Vault): Promise<boolean> => keyFor(v).then(() => true, (e) => { if (e instanceof AcctError && e.code === "locked") return false; throw e; });
/** The vault with its key. No login is saved before a passphrase was set once; the user can remove it afterwards. */
async function opened(): Promise<{ v: Vault; key: string }> {
  const v = await readVault();
  if (!v.lock) throw new AcctError("needpass", "Set a passphrase first. Saved logins are never stored without one.");
  return { v, key: await keyFor(v) };
}
/** Undoes what a check or an appeal that was cut off left behind, or stops here. */
async function settle(): Promise<void> {
  if (isSwapping()) await recover();
  if (isSwapping()) throw unfinished();
  await goBack().catch(() => undefined); // the next operation tries again
}

/** Another account may be signed in from here on. The switch itself is done, so this never fails it. */
const forget = (): Promise<void> => forgetViewer().catch(() => undefined);

// ── saving ──
async function sealed(v: Vault, p: Profile, cookie: string, key: string): Promise<Account> {
  const a = makeAccount(p, {}, v.accounts.length), id = v.accounts.find((x) => x.userId === p.userId)?.id ?? a.id;
  return { ...a, id, enc: await seal(key, cookie, id) };
}
async function put(v: Vault, a: Account): Promise<Saved> {
  const r = putAccount(v, a);
  if (!r.ok) throw new AcctError("full", r.why);
  await writeVault(r.vault);
  return { action: r.action, account: redact(r.account) };
}
type Saved = { action: "added" | "updated"; account: PublicAccount };
/** Saves the login in the browser. `who` must come from a check of exactly this login. `asked`: the user saw this name and pressed Save or Update. */
async function saveLogin(v: Vault, key: string, live: Live, who: Who, picture = true, asked = false): Promise<Saved> {
  await mustBe(live.value);
  const had = who.byNotice && !asked && v.accounts.find((a) => a.userId === who.userId);
  if (had && (await loginOf(had, key).catch(() => null))?.reveal() !== live.value)
    throw new AcctError("unsaved", `Roblox's notice says you are logged in as ${who.displayName} (@${who.name}), who has another login saved. Press Update on the Accounts page to replace that one.`, who, true);
  const c = checkCookie(live.value);
  if (!c.ok) throw new AcctError("format", "The current session has an unexpected format, so it was not saved.");
  const a = await sealed(v, picture ? { ...who, avatar: await headshot(who.userId) } : who, c.value, key);
  // A new account stays with the connection it was logged in through.
  const on = v.accounts.some((x) => x.userId === who.userId) ? "" : await onNow();
  await mustBe(live.value);
  const saved = await put(v, on ? { ...a, vpn: on } : a);
  if (picture && !saved.account.avatar) refreshPictures([who.userId]);
  return saved;
}
async function saveCurrent(m: Input): Promise<Saved> {
  const { v, key } = await opened(), live = await getLive();
  if (!live) throw new AcctError("signedout", "You are not logged in to Roblox in this browser.");
  const who = await whoAmI("current", known(v, key, live));
  if (!who) throw new AcctError("invalid", "Roblox did not accept the current session (logged out or expired).");
  if (m.from !== undefined && who.userId !== m.from) throw changed();
  return saveLogin(v, key, live, who, true, m.from !== undefined);
}
/** Afterwards and on its own: nobody waits for a picture. */
function refreshPictures(ids: readonly number[]): void {
  if (ids.length) void headshots(ids, 5000).then((got) => !got.size ? undefined : alone(async () => {
    const v = await readVault(), accounts = v.accounts.map((a) => { const avatar = got.get(a.userId) ?? a.avatar; return avatar === a.avatar ? a : { ...a, avatar }; });
    if (accounts.some((a, i) => a !== v.accounts[i])) await writeVault({ ...v, accounts });
  })).catch(() => undefined);
}
const asked = new Set<number>();
/** For the list: Roblox was still drawing these when they were saved. Each is asked for once more while the worker lives. */
function morePictures({ accounts }: Vault): void {
  const bare = accounts.flatMap((a) => a.avatar || asked.has(a.userId) ? [] : [a.userId]);
  for (const id of bare) asked.add(id);
  refreshPictures(bare);
}

// ── who is signed in ──
/** The saved account whose login is, byte for byte, the one in the browser. No request. Only a guess to show at once: a record can carry
 *  the wrong name, so whether a login is safe to replace is asked at Roblox (nothingToLose). Roblox names no banned account there: then a
 *  login that was checked before is enough (ownerOf). */
async function exactly(v: Vault, key: string, live: Live | null): Promise<Account | undefined> {
  for (const a of live ? v.accounts : []) if ((await loginOf(a, key).catch(() => null))?.reveal() === live!.value) return a;
  return undefined;
}
const known = (v: Vault, key: string, live: Live | null) => async () => { const a = await exactly(v, key, live); return a?.unverified ? undefined : a; };
/** Roblox was not reached and a VPN is on: its server may have died, and that must not hold anybody there. Plain offline stays an error. */
const stranded = async (e: unknown): Promise<boolean> => !(e instanceof AcctError) && !!await onNow().catch(() => "");
/** Who the login in the browser is. */
async function ownerOf(v: Vault, key: string, live: Live | null, mode: "current" | "protect"): Promise<Who | null> {
  try { return await whoAmI(mode, known(v, key, live)); } catch (e) {
    // A login saved byte for byte and checked before is safe to leave.
    if (mode === "protect" && await stranded(e)) { const a = await known(v, key, live)(); if (a) return a; throw unsure(); }
    if (!(e instanceof AcctError) || e.code !== "moderated") throw e;
    if (mode === "protect") throw unsure();
    return null;
  }
}
async function checkNow(v: Vault, unlocked: boolean): Promise<{ signedIn: boolean; current: Who | null }> {
  const live = await getLive(), current = live && await ownerOf(v, unlocked ? await keyFor(v) : "", live, "current");
  // Roblox renews logins while you browse. The saved copy follows, or it would be dead the next time.
  const a = current && v.lock && unlocked ? v.accounts.find((x) => x.userId === current.userId && !x.unverified) : undefined;
  if (a) try {
    const key = await keyFor(v), saved = await loginOf(a, key).catch(() => null);
    if (saved?.reveal() !== live!.value) await saveLogin(v, key, live!, current!, false);
  } catch { /* only a stale copy: leaving this login saves it again */ }
  return { signedIn: !!live, current };
}
export type State = {
  enabled: boolean; accounts: PublicAccount[]; locked: boolean; unlocked: boolean; signedIn: boolean; current: Who | null; max: number;
  /** The user removed the passphrase: never locked. */
  open?: true;
  /** Without a check: the saved account that is signed in, as far as we can tell by ourselves. */
  likely?: number;
  /** Records in the vault we can't read. They are kept until the user drops them. */
  unreadable?: number;
  /** A check was cut off and we are locked. `resetTicket`: only for the Accounts page. */
  pendingRecovery?: true; resetTicket?: string;
  recovery?: Question;
};
let reset: { ticket: string; digest: string } | undefined;
async function resetDigest(): Promise<string> {
  const m = await readMarker();
  if (m === undefined) throw unfinished();
  const sorted = (_: string, x: unknown) => x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a < b ? -1 : 1)) : x;
  return digest(JSON.stringify([await rawVault(), m], sorted));
}
async function state(m: Input, sender: Sender): Promise<State> {
  const none = { enabled: true, accounts: [], locked: false, unlocked: true, signedIn: false, current: null, max: MAX_ACCOUNTS };
  if (!await isOn()) return { ...none, enabled: false };
  const v = await readVault().catch((e) => { if (e instanceof Damaged && isSwapping() && !sender.frameId) return null; throw e; });
  const unlocked = !!v && await isUnlocked(v), open = v && await openKey(v) ? { open: true as const } : {};
  if (isSwapping() && !unlocked) {
    if (sender.frameId) return { ...none, locked: true, unlocked, pendingRecovery: true };
    reset = { ticket: crypto.randomUUID(), digest: await resetDigest().catch((e) => { if (e instanceof AcctError && !v) throw new Damaged(); throw e; }) };
    return { ...none, locked: true, unlocked, pendingRecovery: true, resetTicket: reset.ticket };
  }
  if (isSwapping()) {
    const recovery = await recover(!sender.frameId);
    if (isSwapping()) {
      if (!recovery) throw unfinished();
      return { ...none, ...open, locked: !!v!.lock, recovery };
    }
  }
  morePictures(v!);
  const base = { ...none, ...open, locked: !!v!.lock, unlocked, ...(v!.kept.length ? { unreadable: v!.kept.length } : {}) };
  if (m.check === false) {
    const live = await getLive(), a = unlocked ? await exactly(v!, await keyFor(v!), live) : undefined;
    return { ...base, accounts: list(v!), signedIn: !!live, ...(a ? { likely: a.userId } : {}) };
  }
  const now = await checkNow(v!, unlocked);
  return { ...base, ...now, accounts: list(await readVault()) };
}

// ── switching ──
/** Stops unless replacing the login in the browser loses nothing: signed out, or it is saved. Asked here and not by the page, because
 *  the page may be older than a sign-in in another tab. `confirmed`: the user pressed "Switch without saving" for this user id,
 *  or for null, somebody we could not identify. */
async function nothingToLose(v: Vault, key: string, confirmed?: unknown): Promise<{ live: Live | null; who?: Who }> {
  const live = await getLive();
  if (!live) return { live };
  const who = await ownerOf(v, key, live, confirmed === null ? "current" : "protect").catch(async (e) => { if (confirmed !== null || !await stranded(e)) throw e; return null; });
  if (!who || who.userId === confirmed) return { live };
  const still = (await getLive())?.value === live.value, saved = v.accounts.find((a) => a.userId === who.userId);
  if (saved && still && (await loginOf(saved, key).catch(() => null))?.reveal() === live.value) return { live, who };
  // Roblox renewed a saved account's login, while browsing or while answering just now: save the newer one, then leave it.
  const now = saved && !saved.unverified && v.lock ? await renewedFor(who.userId) : null;
  if (now) { await saveLogin(v, key, now, who, false); return { live: now, who }; }
  if (!still) throw changed();
  throw new AcctError("unsaved", `You are logged in as ${who.displayName} (@${who.name}) and this login is not saved, so nothing was changed.`, who, true);
}
/** Reloads the Roblox tabs of the normal windows. For a banned account one of them, `here` if it can be, opens Roblox's notice. */
async function reloadTabs(moderated?: boolean, here?: number): Promise<{ reloaded: number; of: number }> {
  const tabs = (await chrome.tabs.query({ url: WWW + "*" })).filter((t) => t.id != null && !t.incognito), notice = WWW + "not-approved";
  if (!tabs.length) await chrome.tabs.create({ url: moderated ? notice : WWW + "home" });
  const at = moderated ? tabs.find((t) => t.id === here) ?? tabs[0] : undefined;
  const done = await Promise.allSettled(tabs.map((t) => t === at ? chrome.tabs.update(t.id!, { url: notice }) : chrome.tabs.reload(t.id!)));
  return { reloaded: done.filter((r) => r.status === "fulfilled").length, of: tabs.length };
}
async function swapTo(a: Account, live: Live | null, key: string): Promise<Who> {
  const way = await wayFor(await readVault(), a.vpn);
  const who = (await tryLogin(await savedLogin(a.id, key), live, key, a, way)).who!; // read again: leaving may just have saved a renewed copy
  await forget();
  refreshPictures([who.userId]);
  return who;
}
/** Signs out in this browser only, and changes to the connection `way`. */
async function leave(live: Live | null, key: string, way: string | undefined): Promise<void> {
  const from = await leaving(way);
  await mustBe(live?.value);
  if (from === undefined) await removeLive(live?.value); else await signOut(live, key, from, way!);
  await forget();
}
/** X or Escape while Roblox was asked: that is a no. */
async function stillOpen(m: Input, sender: Sender): Promise<void> { if (sender.frameId && !await isOurWindow(sender, m.token)) throw new AcctError("sender", "Not allowed."); }
async function switchTo(m: Input, sender: Sender) {
  const v = await readVault(), key = await keyFor(v), a = v.accounts.find((x) => x.id === m.id);
  if (!a) throw new AcctError("missing", "That account is not saved any more.");
  const { live } = await nothingToLose(v, key, m.force === true ? m.from : undefined);
  await stillOpen(m, sender);
  const { userId, name, displayName, moderated } = await swapTo(a, live, key);
  await stayHere();
  const { reloaded } = await reloadTabs(moderated, sender.tab?.id).catch(() => ({ reloaded: 0 })); // the switch itself is done
  return { reloaded, userId, name, displayName, ...(moderated ? { moderated } : {}) };
}
/** Which VPN an account uses, "" for none. Is it the one signed in now, its connection changes first, and the choice is saved only when that worked. */
async function chooseVpn(m: Input) {
  const { v, key } = await opened(), a = v.accounts.find((x) => x.id === m.id), way = cleanVpn(m.vpn);
  if (!a) throw new AcctError("missing", "That account is not saved any more.");
  if (way !== m.vpn) throw bad();
  if (way && !(await vpn()).locations.includes(way)) throw new AcctError("vpn", "That VPN location is not on this computer any more.");
  const live = await getLive(), here = live && (await exactly(v, key, live) ?? await ownerOf(v, key, live, "current"));
  if (live && here?.userId === a.userId) {
    await tryLogin(live.value, live, key, a, way);
    await reloadTabs().catch(() => undefined);
  }
  await writeVault(setAccountVpn(await readVault(), a.id, way));
  return {};
}
/** "Add an account" in the window, and "Log in to another account" on the Accounts page: save who is signed in, sign out in this browser only (Roblox is not told, so the saved login stays
 *  good) and open the sign-in page in that tab. When saving fails nothing is signed out. */
async function addAnother(m: Input, sender: Sender) {
  const { v, key } = await opened(), live = await getLive(), who = live && await ownerOf(v, key, live, "protect");
  if (live && who) await saveLogin(v, key, live, who);
  await stillOpen(m, sender);
  await mustBe(live?.value);
  // `id`: to log in to that saved account again, so through its own location
  const now = await readVault(), way = await wayFor(now, cleanVpn(m.vpn) || now.accounts.find((a) => a.id === m.id)?.vpn);
  await leave(live, key, way); // no sign-in page before the right connection is there
  await stayHere();
  if (sender.frameId) await chrome.tabs.update(sender.tab!.id!, { url: WWW + "login" });
  else await chrome.tabs.create({ url: WWW + "login" });
  return {};
}

// ── add by cookie: first a check that shows whose it is, then a separate yes ──
type Pending = { ticket: string; enc: Sealed; info: Profile; t: number; vpn?: string };
async function preview(m: Input) {
  const { v, key } = await opened(), c = checkCookie(m.cookie);
  if (!c.ok) throw new AcctError("format", c.why);
  const way = cleanVpn(m.vpn), { who, value } = await tryLogin(c.value, await getLive(), key, undefined, await wayFor(v, way));
  if (!who) throw new AcctError("invalid", "Roblox couldn't verify this login. Log in on Roblox to check the account.");
  const info: Profile = { ...who, avatar: await headshot(who.userId) }, ticket = crypto.randomUUID();
  await chrome.storage.session.set({ [K_PENDING]: { ticket, enc: await seal(key, value, "preview:" + ticket), info, t: Date.now(), ...(typeof m.vpn === "string" ? { vpn: way } : {}) } satisfies Pending });
  const already = v.accounts.some((a) => a.userId === info.userId);
  return { ticket, info, already, full: !already && v.accounts.length >= MAX_ACCOUNTS };
}
/** Two Accounts tabs may each show a question: only the one asked last counts. */
async function takePending(ticket: unknown): Promise<Pending | undefined> {
  const p = (await chrome.storage.session.get(K_PENDING))[K_PENDING] as Pending | undefined;
  if (!p || typeof ticket !== "string" || ticket !== p.ticket) return undefined;
  await chrome.storage.session.remove(K_PENDING);
  return Date.now() - p.t <= 5 * 60_000 ? p : undefined;
}
async function confirmAdd(m: Input): Promise<Saved> {
  const p = await takePending(m.ticket), expired = () => new AcctError("expired", "That check has expired. Paste the cookie and check it again.");
  if (!p) throw expired();
  const { v, key } = await opened(), cookie = await unseal(key, p.enc, "preview:" + p.ticket).catch(() => { throw expired(); });
  const had = v.accounts.some((a) => a.userId === p.info.userId); // then its own location stays until the new one worked
  const saved = await put(v, { ...await sealed(v, p.info, cookie, key), ...(p.vpn && !had ? { vpn: p.vpn } : {}) });
  if (p.vpn !== undefined) await chooseVpn({ id: saved.account.id, vpn: p.vpn }); // it may be the one signed in
  return saved;
}

// ── the list. Labels and order are no secret, so these work while locked ──
async function edit(m: Input, change: (v: Vault, id: string) => Vault) {
  const v = await readVault();
  if (typeof m.id !== "string") throw bad();
  const next = change(v, m.id);
  await writeVault(next);
  return { accounts: list(next) };
}
const move = (m: Input) => {
  const { dir, to } = m, step = dir === -1 || dir === 1 ? (i: number) => i + dir : Number.isSafeInteger(to) ? () => to as number : null;
  if (!step) throw bad();
  return edit(m, (v, id) => moveAccount(v, id, step));
};
async function dropUnreadable() {
  const v = await readVault();
  await writeVault({ ...v, kept: [] });
  return { accounts: list(v) };
}

// ── the passphrase ──
const checkPass = (pass: unknown): string => { const why = passphraseProblem(pass); if (why) throw new AcctError("pass", why); return pass as string; };
/** `open`: nobody types this one, so its key is saved with the vault, in one write: either both are there or the old passphrase still counts. */
async function newLock(v: Vault, pass: string, old: string | null, open = false) {
  const { lock, key } = await makeLock(pass), { vault, stuck } = await relock(v, lock, key, old);
  if (stuck.length) {
    const names = await namesShown();
    throw new AcctError("damaged", `These saved logins can't be opened, so the passphrase was not changed: ${names ? stuck.join(", ") : `${stuck.length} of them`}. Remove them first.`, null, names);
  }
  await (open ? chrome.storage.local.set({ [K_VAULT]: packVault(vault), [K_OPEN]: key }) : writeVault(vault));
  // The new passphrase counts from here. If the browser refuses the rest we are only locked, and must not say that it failed.
  await chrome.storage.session.remove(K_PENDING).catch(() => undefined); // sealed with the old key
  if (open) { await chrome.storage.session.remove(K_KEY).catch(() => undefined); return {}; }
  await chrome.storage.local.remove(K_OPEN).catch(() => undefined); // it opens nothing any more
  await chrome.storage.session.set({ [K_KEY]: key }).catch(() => chrome.storage.session.remove(K_KEY)).catch(() => undefined);
  return {};
}
async function setLock(m: Input) {
  const v = await readVault(), open = await openKey(v);
  if (v.lock && !open) throw new AcctError("bad", "A passphrase is already set. Use change instead.");
  return newLock(v, checkPass(m.pass), open);
}
/** The vault and its key, for somebody who knows the passphrase. */
async function proven(m: Input): Promise<{ v: Vault; old: string }> {
  const v = await readVault();
  if (!v.lock || await openKey(v)) throw new AcctError("bad", "No passphrase is set.");
  const old = typeof m.old === "string" ? await unlockKey(v.lock, m.old) : null;
  if (!old) throw new AcctError("wrong", "Wrong passphrase.");
  return { v, old };
}
async function changeLock(m: Input) {
  const { v, old } = await proven(m);
  return newLock(v, checkPass(m.pass), old);
}
async function removeLock(m: Input) {
  const { v, old } = await proven(m);
  return newLock(v, toB64(crypto.getRandomValues(new Uint8Array(32))), old, true);
}
async function unlock(m: Input) {
  const v = await readVault();
  if (!v.lock || await openKey(v)) return {};
  const key = typeof m.pass === "string" ? await unlockKey(v.lock, m.pass) : null;
  if (!key) { await new Promise((r) => setTimeout(r, 500)); throw new AcctError("wrong", "Wrong passphrase."); }
  await chrome.storage.session.set({ [K_KEY]: key });
  reset = undefined;
  return {};
}
async function lockNow() {
  reset = undefined; dropQuestion();
  await chrome.storage.session.remove([K_KEY, K_PENDING]);
  return {};
}

// ── erase ──
/** Works on a vault we can't read too. Not while the way back to a login is still in storage: that is resetRecovery. */
async function wipe() {
  if (isSwapping() || await readMarker() !== undefined) throw unfinished();
  await chrome.storage.local.remove([K_VAULT, K_OPEN, K_BACK]);
  await chrome.storage.session.remove([K_KEY, K_PENDING]);
  return {};
}
/** Locked, passphrase forgotten, and a check was cut off: erase both. The login in the browser is not looked at or touched. */
async function resetRecovery(m: Input) {
  if (!isSwapping() || !reset || reset.ticket !== m.ticket) throw changed();
  const asked = reset.digest;
  reset = undefined;
  if (await readVault().then(isUnlocked, () => false) || await resetDigest() !== asked) throw changed();
  await chrome.storage.session.remove([K_KEY, K_PENDING]); // first what is only temporary
  await chrome.storage.local.remove([K_MARKER, K_VAULT, K_OPEN, K_BACK]);
  dropQuestion();
  endSwap();
  return {};
}

// ── backup ──
async function logins(): Promise<{ all: { account: Account; cookie: string }[]; skipped: string[] }> {
  const v = await readVault(), key = await keyFor(v), all: { account: Account; cookie: string }[] = [], skipped: string[] = [];
  for (const account of v.accounts) {
    const s = await loginOf(account, key).catch(() => null);
    if (s) all.push({ account, cookie: s.reveal() }); else skipped.push(account.displayName || account.name);
  }
  return { all, skipped };
}
async function exportAll() {
  const { all, skipped } = await logins();
  if (!all.length) throw skipped.length ? new AcctError("damaged", "None of the saved logins can be opened.") : new AcctError("empty", "There are no saved accounts to export.");
  return { text: exportJson(all), count: all.length, skipped };
}
async function importAll(m: Input) {
  let { v, key } = await opened();
  const p = parseImport(m.text);
  if (!p.ok) throw new AcctError("file", p.why);
  let added = 0, duplicates = 0, skipped = p.skipped;
  for (const it of p.items) {
    // A file can claim any name for any login, so it never replaces one we have.
    if (v.accounts.some((a) => a.userId === it.profile.userId)) { duplicates++; continue; }
    if (v.accounts.length >= MAX_ACCOUNTS) { skipped++; continue; }
    v = { ...v, accounts: [...v.accounts, { ...await sealed(v, it.profile, it.cookie, key), label: it.label, color: it.color, ...(it.vpn ? { vpn: it.vpn } : {}), unverified: true }] };
    added++;
  }
  if (added) await writeVault(v);
  return { added, duplicates, skipped };
}

// ── who asks, and what comes back ──
export const OPS: Record<string, (m: Input, sender: Sender) => Promise<object>> = {
  state, switch: switchTo, unlock, saveCurrent, addAnother, preview, confirmAdd, cancelPending: async (m) => { await takePending(m.ticket); return {}; },
  vpn: () => vpn(), chooseVpn,
  patch: (m) => edit(m, (v, id) => patchAccount(v, id, m)), move: async (m) => move(m), remove: (m) => edit(m, dropAccount), dropUnreadable,
  setLock, changeLock, removeLock, lockNow, wipe, exportAll, importAll, resetRecovery,
  resolveRecovery: async (m) => { await answerQuestion(m.ticket, m.action); await forget(); return {}; },
};
/** These work while a cut-off check is unfinished. Everything else tidies up first, or stops. */
const DURING = new Set(["state", "unlock", "lockNow", "cancelPending", "resolveRecovery", "resetRecovery", "wipe"]);
export type Reply = { ok: true; [k: string]: unknown } | { ok: false; code: string; error: string; current: Who | null; namesAccount: boolean };
const no = (code: string, error: string, current: Who | null = null, namesAccount = false): Reply => ({ ok: false, code, error, current, namesAccount });
const refused = () => no("sender", "Not allowed.");

export async function handle(m: Input, sender: Sender): Promise<Reply> {
  const op = typeof m.op === "string" && Object.hasOwn(OPS, m.op) ? m.op : "";
  if (sender.id !== chrome.runtime.id || !mayAsk(sender, op || "?")) return refused();
  if (sender.tab?.incognito) return no("private", "Saved accounts work in normal windows only.");
  if (!op) return no("bad", "Unknown request.");
  try {
    return await alone(async () => {
      if (sender.frameId && !await isOurWindow(sender, m.token)) return refused();
      if (op !== "state" && !await isOn()) throw off();
      if (!DURING.has(op)) await settle();
      return { ok: true, ...await OPS[op]!(m, sender) };
    });
  } catch (e) {
    return e instanceof AcctError ? no(e.code, e.message, e.current, e.namesAccount) : no("error", "Something went wrong: " + String(scrub(e)).slice(0, 160));
  }
}
/** Our script on www.roblox.com says that its window opened or closed. */
export const handleWindow = (m: Input, sender: Sender): Promise<boolean> => sender.id === chrome.runtime.id ? windowMoved(m, sender) : Promise.resolve(false);
/** "Manage accounts": opens our own page, or shows the tab that has it. */
export async function openPage(): Promise<void> {
  if (!await isOn()) return;
  const url = ownUrl(PAGE), [t] = await chrome.tabs.query({ url });
  if (t?.id == null) { await chrome.tabs.create({ url }); return; }
  await chrome.tabs.update(t.id, { active: true });
  await chrome.windows.update(t.windowId, { focused: true }).catch(() => undefined);
}
/** After a start of the worker that finds a marker. Until it is done loginMark() answers null. */
export const start = (): Promise<unknown> => alone(settle).catch(() => undefined); // the next operation tries again
export { useState };

// ── MCP ──
const needOn = async (): Promise<void> => { if (!await isOn()) throw off(); };
/** The same rule for the preview and for the switch: id, then user id, then name or label. */
function pick(v: Vault, o: AccountPick | undefined): Account | undefined {
  const q = typeof o?.name === "string" ? o.name.trim().toLowerCase() : "";
  return (typeof o?.id === "string" ? v.accounts.find((a) => a.id === o.id) : undefined)
    ?? (typeof o?.userId === "number" ? v.accounts.find((a) => a.userId === o.userId) : undefined)
    ?? (q ? named(v, q) : undefined);
}
/** A label can spell another account's name. Then neither is picked. */
function named(v: Vault, q: string): Account | undefined {
  const [a, more] = v.accounts.filter((x) => x.name.toLowerCase() === q || x.label.toLowerCase() === q);
  if (more) throw new AcctError("ambiguous", "More than one saved account matches that name. Use its id.");
  return a;
}
/** The switch for MCP, inside `alone`. `here`: who was signed in before, if anybody was. */
async function enter(o: AccountPick & { force?: boolean }, forNow = false): Promise<{ a: Account; who: Who; here?: Who }> {
  const v = await readVault(), key = await keyFor(v), a = pick(v, o);
  if (!a) throw new AcctError("missing", "That account is not saved any more.");
  // force: an unsaved login may be lost. One that Roblox renewed for a saved account is still kept, and "changed" still stops.
  const { live, who: here } = await nothingToLose(v, key).catch(async (e) => {
    if (o.force !== true || (e instanceof AcctError && e.code === "changed")) throw e;
    return { live: await getLive(), who: undefined };
  });
  // Already there: writing the saved copy again could undo a renewal.
  const way = await wayFor(v, a.vpn), on = way === undefined ? undefined : await onNow();
  const stay = here?.userId === a.userId && !a.unverified && on === way;
  if (stay) await mustBe(live?.value);
  const away = forNow && here?.userId !== a.userId;
  if (away) await chrome.storage.local.set({ [K_BACK]: { from: a.userId, to: here?.userId ?? null, t: Date.now(), ...(on === undefined ? {} : { vpn: on }) } satisfies Back });
  const who = stay ? here : await swapTo(a, live, key).catch(async (e) => { if (away) await stayHere(); throw e; });
  return { a, who, ...(here ? { here } : {}) };
}
/** `vpn`: the connection from before, for when nobody was signed in. A saved account comes back through its own. */
type Back = { from: number; to: number | null; t: number; vpn?: string };
const stayHere = (): Promise<void> => chrome.storage.local.remove(K_BACK).catch(() => undefined);
/** Ends acting as another account: who was there before comes back, or nobody. It is written down before the switch, so that a worker that dies in
 *  between does it at its next start. Not when somebody else has signed in since, and not after an hour: by then it is the login the user knows. */
async function goBack(): Promise<void> {
  const b = (await chrome.storage.local.get(K_BACK))[K_BACK] as Back | undefined;
  if (!b) return;
  const v = await readVault(), key = await keyFor(v), live = await getLive();
  const who = live && (await known(v, key, live)() ?? await ownerOf(v, key, live, "current")); // its own VPN may have died: then Roblox can't say it
  if (Date.now() - b.t < 3_600_000 && (!who || who.userId === b.from)) {
    if (b.to) await enter({ userId: b.to });
    else { const { live: now } = await nothingToLose(v, key); await leave(now, key, b.vpn); }
  }
  await stayHere();
}
export const mcp: AccountsForMcp = {
  alone, together, loginMark,
  savedUserIds: async () => { await needOn(); return (await readVault()).accounts.map((a) => a.userId); },
  resolve: async (o) => {
    await needOn();
    const a = pick(await readVault(), o);
    return a ? { id: a.id, userId: a.userId, name: a.name, displayName: a.displayName, label: a.label, ...(a.unverified ? { unverified: true } : {}) } : null;
  },
  list: (o) => alone(async () => {
    const none = { enabled: false, accounts: [], locked: false, unlocked: false, signedIn: false, current: null, max: MAX_ACCOUNTS };
    if (!await isOn()) return { ...none, pendingRecovery: isSwapping() };
    const v = await readVault(), unlocked = await isUnlocked(v);
    if (isSwapping() && unlocked) await recover().catch(() => undefined); // told as pendingRecovery
    let now: { signedIn: boolean; current: Who | null; checkError?: string } = { signedIn: false, current: null };
    if (o?.check !== false && !isSwapping()) try {
      const live = await getLive(); now.signedIn = !!live;
      if (live) now.current = await ownerOf(v, unlocked ? await keyFor(v) : "", live, "current");
    } catch (e) { now = { ...now, checkError: e instanceof AcctError ? e.message : "Check failed: " + String(scrub(e)).slice(0, 160) }; }
    return { enabled: true, accounts: list(v), locked: !!v.lock, unlocked, ...now, pendingRecovery: isSwapping(), max: MAX_ACCOUNTS };
  }),
  unlock: (pass) => alone(async () => { await needOn(); await unlock({ pass }); return { unlocked: true as const }; }),
  switchTo: (o) => alone(async () => {
    await needOn(); await settle();
    const { a, who } = await enter(o);
    await stayHere();
    const done = { userId: who.userId, name: who.name, displayName: who.displayName, id: a.id, reloaded: 0, ...(who.moderated ? { warning: "Roblox has restricted this account, so most requests will fail." } : {}) };
    if (o.reloadTabs !== true) return done;
    const also = (text: string) => ({ warning: done.warning ? `${done.warning} ${text}` : text });
    try {
      const t = await reloadTabs(who.moderated);
      return { ...done, reloaded: t.reloaded, ...(t.reloaded === t.of ? {} : also("Some tabs did not reload.")) };
    } catch { return { ...done, ...also("Couldn't reload Roblox tabs.") }; }
  }),
  actAs: (o, run) => alone(async () => {
    await needOn(); await settle();
    const { who, here } = await enter(o, true);
    if (here?.userId === who.userId) return { value: await run(who), who };
    let note: string | undefined;
    const value = await run(who).finally(() => goBack().catch((e) => {
      note = `Switching back to ${here ? here.name : "nobody"} failed, so the browser may still be logged in as ${who.name}: ${e instanceof AcctError ? e.message : "try roxtra_account_switch."}`;
    }));
    return { value, who, ...(note ? { note } : {}) };
  }),
  saveCurrent: () => alone(() => mcp.saveCurrentQueued()),
  saveCurrentQueued: async () => { await needOn(); await settle(); return saveCurrent({}); },
  exportAll: (o) => alone(async () => {
    await needOn();
    if (o?.includeCookies === false) { const v = await readVault(); return { count: v.accounts.length, accounts: list(v) }; }
    await settle();
    const { all, skipped } = await logins();
    return {
      count: all.length, ...(skipped.length ? { skipped } : {}),
      accounts: all.map(({ account: a, cookie }) => ({ id: a.id, userId: a.userId, name: a.name, displayName: a.displayName, label: a.label, ...(a.unverified ? { unverified: true } : {}), cookie })),
    };
  }),
  recovery: (action) => alone(async () => {
    if (action === "status") {
      const v = await readVault().catch(() => null), unlocked = !!v && await isUnlocked(v), recovering = isSwapping();
      if (recovering && unlocked) return { recovering, unlocked, ...await lookAtMarker(await keyFor(v)) };
      return { recovering, unlocked, hasBackup: await readMarker() !== undefined };
    }
    if (action !== "restore" && action !== "discard") throw bad();
    await needOn();
    if (!isSwapping()) return { resolved: false, recovering: false };
    const q = await recover(true);
    if (!isSwapping()) return { resolved: true, action: "auto" };
    if (!q) throw unfinished();
    await answerQuestion(q.ticket, action);
    await forget();
    return { resolved: true, action };
  }),
};
