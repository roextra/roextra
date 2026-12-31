/** False before a passphrase was set. Checks for setup or recovery without bringing saved logins into the page. */
export async function isSetUp(): Promise<boolean> {
  const local = chrome.storage.local, keys = ["rx.accounts", "rx.accounts.restore"];
  return local.getBytesInUse ? await local.getBytesInUse(keys) > 0 : (await local.getKeys()).some((k) => keys.includes(k));
}
/** What opens the window (window.ts), or null. */
export const load = async () => await isSetUp() ? (await import("./window")).open : null;
