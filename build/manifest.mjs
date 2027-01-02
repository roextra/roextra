import { packMatches } from "./packs.mjs";
// The manifest. Permissions, name, icons, ids and page addresses are the same as 0.8.0: the updater refuses a release that asks for more,
// and an unpacked install keeps its id and data only while its folder and shape stay the same.
const SITE = "https://www.roblox.com/*", CREATE = "https://create.roblox.com/*";
const HOSTS = ["presence", "users", "games", "thumbnails"].map((h) => `https://${h}.roblox.com/*`);

/** A page's globs as match patterns, with and without a language in front. Slightly too wide: the script itself checks the exact path. */
const matchPage = (globs) => ({ matches: [...new Set(globs.map((g) => g.replace(/[#*].*$/, "") + "*").flatMap((p) => [`https://www.roblox.com${p}`, `https://www.roblox.com/*${p}`]))] });

export function manifest(target, { version, f, early, pages, has, shared, clips, packs, workerParts }) {
  const at = (globs, create) => globs === "*" ? { matches: create ? [SITE, CREATE] : [SITE] } : matchPage(globs);
  const offer = (resources, matches) => resources.length ? [{ resources, matches, ...open }] : [];
  const open = target === "chrome" ? { use_dynamic_url: true } : {};
  return {
    manifest_version: 3,
    name: "RoExtra",
    version,
    description: "Free tools for the Roblox website: accounts, friends, avatar, servers, trades and themes. Not made by Roblox.",
    icons: { 16: "icons/16.png", 32: "icons/32.png", 48: "icons/48.png", 128: "icons/128.png" },
    permissions: ["storage", "webNavigation", "alarms", "notifications", "cookies", "contextMenus", "clipboardWrite", "declarativeNetRequestWithHostAccess"],
    host_permissions: [...HOSTS, "https://api.rolimons.com/*", "https://trades.roblox.com/*", "https://catalog.roblox.com/*", "https://friends.roblox.com/*",
      "https://devforum.roblox.com/*", SITE, "https://gamejoin.roblox.com/*", "https://privatemessages.roblox.com/*", "https://*.roblox.com/*", "https://*.rbxcdn.com/*"],
    declarative_net_request: { rule_resources: has("rules/region.json") ? [{ id: "region", enabled: true, path: "rules/region.json" }] : [] },
    action: { default_title: "RoExtra", default_popup: "options/popup.html", default_icon: { 16: "icons/16.png", 32: "icons/32.png" } },
    options_ui: { page: "options/options.html", open_in_tab: true },
    content_security_policy: { extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'" },
    web_accessible_resources: [
      ...offer(shared, [SITE, CREATE]),
      ...offer(["options/switcher.html"].filter(has), [SITE, CREATE]),
      ...offer([...["avatar/page/index.html", "options/playtime.html"].filter(has), ...clips], [SITE]),
    ],
    content_scripts: [
      { matches: [SITE], js: ["content/core.js", `${f}/pack-all.js`], ...(has("content/theme.css") ? { css: ["content/theme.css"] } : {}), run_at: "document_start" },
      ...Object.keys(pages).filter((p) => packs.includes(p)).map((p) => ({ matches: packMatches(pages[p]), js: [`${f}/pack-${p}.js`], run_at: "document_start" })),
      { matches: [CREATE], js: ["content/core.js"], run_at: "document_idle" },
      ...early.map((e) => ({ ...at(e.pages === "*" ? "*" : e.pages.flatMap((p) => pages[p]), e.create), js: [e.out], run_at: "document_start", ...(e.world ? { world: e.world } : {}) })),
    ],
    ...(target === "firefox"
      ? { background: { scripts: ["background.js", ...workerParts] }, browser_specific_settings: { gecko: { id: "roxtra@localhost", strict_min_version: "147.0" } } }
      : { background: { service_worker: "background.js" }, optional_permissions: ["nativeMessaging"] }),
  };
}
