// What the old item page scripts in test/ share on the real extension: a page, an answer for all of Roblox, and a way to hold an answer back.
import { chromium } from "playwright";
import { openBrowser } from "../browser.mjs";

export const ME = 42;
/** A whole document. `me: null`: signed out. */
export const doc = (body, { me = ME, title = "Demo", css = "" } = {}) => `<!doctype html><html><head><title>${title} - Roblox</title>${me ? `<meta name="user-data" data-userid="${me}" data-name="me" data-displayname="Me">` : ""}<meta name="csrf-token" data-token="t">
<style>body{margin:0;font:14px/20px Arial,sans-serif;background:#fff;color:#202227}${css}</style></head><body class="rbx-body light-theme">${body}</body></html>`;
/** `await gate.shut` waits until somebody calls `gate.open()`. */
export const gate = () => { let open; const shut = new Promise((go) => { open = go; }); return { shut, open }; };
/** `reply(path, query, request)` answers for every Roblox API; what it returns is the JSON, `status(403)` is a refusal. `calls` lists what was asked. */
export const status = (code, json = { errors: [] }) => ({ refused: { status: code, json } });
export const roblox = (reply, calls = []) => ({ "https://*.roblox.com/*": async (q) => { const u = new URL(q.url()); calls.push(`${q.method()} ${u.pathname}${u.search}`); const a = await reply(u.pathname, decodeURIComponent(u.search), q); return a?.refused ?? { json: a ?? {} }; } });
/** Holds every answer whose address matches until `wait` ends; `asked` lists those addresses. */
export const held = (routes, match, wait, asked = []) => Object.fromEntries(Object.entries(routes).map(([glob, a]) => [glob, async (q) => { if (match.test(q.url())) { asked.push(q.url()); await wait; } return typeof a === "function" ? a(q) : { json: a }; }]));

/** What someone can read, also inside open roots and in the order of the slots. */
export const words = (page, selector = "body") => page.locator(selector).first().evaluate((top) => {
  const out = [];
  const go = (n) => {
    if (n.nodeType === 3) return void out.push(n.data);
    if (n.nodeType === 1) {
      if (/^(STYLE|SCRIPT|TEMPLATE)$/.test(n.tagName)) return;
      if (n.tagName === "SLOT" && n.assignedNodes().length) return n.assignedNodes().forEach(go);
      if (getComputedStyle(n).display !== "contents" && !n.checkVisibility()) return;
    }
    (n.shadowRoot ?? n).childNodes.forEach(go);
  };
  go(top);
  return out.join(" ").replace(/\s+/g, " ");
});
/** Runs text as code where the content scripts live: the page's own world has another `navigator.clipboard`, `document.hidden` and other prototypes. */
export async function inExtension(page, code) {
  const cdp = await page.context().newCDPSession(page); let id = 0;
  cdp.on("Runtime.executionContextCreated", ({ context }) => { if (context.origin.startsWith("chrome-extension://")) id = context.id; });
  await cdp.send("Runtime.enable");
  const a = await cdp.send("Runtime.evaluate", { expression: code, contextId: id, awaitPromise: true, returnByValue: true });
  await cdp.detach();
  if (a.exceptionDetails) throw new Error(a.exceptionDetails.exception?.description ?? "failed in the extension's world");
  return a.result.value;
}
/** Is the focus inside this element, roots and slots included? */
export const hasFocus = (at) => at.evaluate((el) => { let a = document.activeElement; while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement; for (let x = a; x; x = x.assignedSlot ?? x.parentNode ?? x.host) if (x === el) return true; return false; });
/** true as soon as `test` holds, false when the time is over: for check(), which then says what is missing. */
export const soon = async (test, ms = 10_000) => { for (const end = Date.now() + ms; ;) { if (await test()) return true; if (Date.now() > end) return false; await new Promise((r) => setTimeout(r, 50)); } };

/** A press waits until the control is really to be seen. The kit drops a press on something that is still less than half faded in, on purpose, and
 *  Playwright counts that as visible already. The same limit as in the kit's guard, so a control that stays faint still fails. */
export function patient(ctx) {
  const teach = (page) => {
    const kind = Object.getPrototypeOf(page.locator("html")), click = kind.click;
    if (kind.patient) return;
    kind.patient = true;
    kind.click = async function (o = {}) {
      for (const end = Date.now() + 3000; Date.now() < end; await new Promise((r) => setTimeout(r, 50))) {
        const shown = await this.evaluate((el) => {
          let sum = 1;
          for (let e = el; e; e = e.assignedSlot ?? e.parentElement ?? e.getRootNode().host) { sum *= Number(getComputedStyle(e).opacity); if (e.matches(":modal,:popover-open")) break; }
          return el.isConnected && sum >= 0.5;
        }, null, { timeout: o.timeout }).catch((e) => { if (e.name === "TimeoutError" || /strict mode/.test(e.message)) throw e; return false; });
        if (shown) break;
      }
      return click.call(this, o);
    };
  };
  if (ctx.pages()[0]) teach(ctx.pages()[0]); else ctx.once("page", teach);
}

/** The extension at one window size, with the settings and saved data of one part of a script. Starts from nothing every time. */
export async function browser(viewport) {
  // 3D needs WebGL: a headless browser without a graphics card only has it when it is asked for
  const launch = chromium.launchPersistentContext;
  chromium.launchPersistentContext = (dir, o) => launch.call(chromium, dir, { ...o, args: [...o.args, "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const b = await openBrowser({ viewport }).finally(() => { chromium.launchPersistentContext = launch; }), errors = [];
  b.ctx.on("weberror", (e) => errors.push(String(e.error()?.stack ?? e.error())));
  b.ctx.setDefaultTimeout(10_000); patient(b.ctx);
  const fresh = (settings = {}, data = {}) => b.worker.evaluate(async ([s, d]) => { await chrome.storage.local.clear(); await chrome.storage.local.set({ "roxtra.settings": s, ...d }); }, [settings, data]);
  return { ...b, errors, fresh, stored: (key) => b.worker.evaluate(async (k) => (await chrome.storage.local.get(k))[k], key) };
}

/** Roblox answers 429 to a computer that asks a lot. When its item page gets that for its question about the item, it leaves for Roblox's error page (seen in 1.2.4 too).
 *  So these answers come once, before the first page, with time to ask again, and every page gets them from here. `items`: "1028606?itemType=Asset". */
export async function keepItems(ctx, items) {
  const kept = new Map(), id = (url) => /\/items\/(\d+)\/details/.exec(url)[1];
  for (const item of items) for (let n = 0; n < 18; n++) {
    const url = `https://catalog.roblox.com/v1/catalog/items/${item.replace("?", "/details?")}`, r = await fetch(url).catch(() => null);
    if (r?.ok) { kept.set(id(url), await r.text()); break; }
    console.log(`   Roblox says ${r?.status ?? "nothing"} about ${item}`); await new Promise((ok) => setTimeout(ok, 10_000));
  }
  const headers = { "access-control-allow-origin": "https://www.roblox.com", "access-control-allow-credentials": "true", "content-type": "application/json" };
  await ctx.route(/^https:\/\/catalog\.roblox\.com\/v1\/catalog\/items\/\d+\/details\b/, (r) => { const q = r.request(), body = q.method() === "GET" && kept.get(id(q.url())); return body ? r.fulfill({ headers, body }) : r.fallback(); });
}

/** For the scripts that read the real roblox.com.
 *  Retry a blocked page visit at most twice, only before any assertions. A rate limit on another
 *  request says nothing about a broken control or link. Keep every such failure.
 *  `step(name, run)`: inside a part, for what the rest of the part does not need. `go`: a visit, never two within five seconds. */
export function live(ctx, { rest = 60_000 } = {}) {
  class BlockedVisit extends Error {}
  const results = [], errs = [], blank = ctx.pages()[0]; let last = 0;
  const failed = [];
  process.on("exit", () => { for (const name of failed) console.log(`  FAILED: ${name}`); });
  patient(ctx);
  const waiting = new WeakMap(); // per tab: what the page can't start without and Roblox has not sent yet
  ctx.on("page", (p) => {
    const open = new Set(); waiting.set(p, open);
    p.on("request", (r) => { if (/^(document|script)$/.test(r.resourceType()) && /(^|\.)(roblox|rbxcdn)\.com$/.test(new URL(r.url()).hostname)) open.add(r); });
    p.on("response", (r) => open.delete(r.request())); p.on("requestfailed", (r) => open.delete(r)); // not "requestfinished": a page that hangs never says that
    p.on("pageerror", (e) => { if (!/rbxcdn\.com/.test(e.stack || "") && e.message !== "undefined") errs.push(e.message); }); // Roblox's scripts end promises with nothing when an answer is lost, also without RoExtra
  });
  const check = (name, ok, more = "") => { results.push(!!ok); if (!ok) failed.push(name); console.log(`${ok ? "PASS" : "FAIL"}  ${name} ${more}`); };
  const report = (name, e) => check(`${name}: ran to its end`, false, String(e?.stack ?? e).split("\n").slice(0, 8).join("\n"));
  const step = async (name, run) => {
    try { await run(); } catch (e) {
      if (e instanceof BlockedVisit) throw e; // only part knows whether any checks ran before this visit
      report(name, e);
    }
  };
  const go = async (page, path) => { await new Promise((r) => setTimeout(r, Math.max(0, last + 5000 - Date.now()))); last = Date.now();
    const still = () => [...waiting.get(page) ?? []].map((r) => r.url().split("?")[0]), slow = []; const t = setTimeout(() => slow.push(...still()), 29_000); // read before the timeout: that ends the requests
    try {
      const response = await page.goto(`https://www.roblox.com${path}`, { waitUntil: "domcontentloaded", timeout: 30_000 });
      if (response?.status() === 429) throw new BlockedVisit(`429 for ${path}`);
      if (response && /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?request-error\/?$/i.test(new URL(response.url()).pathname)) {
        throw new BlockedVisit(`Roblox redirected ${path} to its error page`);
      }
    }
    catch (e) { if (e.name === "TimeoutError" && slow.length) throw new BlockedVisit(`no answer for ${slow[0]}`, { cause: e }); throw e; }
    finally { clearTimeout(t); } };
  const part = async (name, run) => {
    for (let left = 2; ; left--) {
      console.log(`── ${name}`);
      const page = await ctx.newPage(), before = results.length;
      try { await run(page); return; }
      catch (e) {
        if (!(e instanceof BlockedVisit) || results.length !== before || !left) {
          report(name, e);
          return;
        }
        console.log(`   Blocked visit (${e.message}). Again in ${rest / 1000} s`);
      } finally {
        for (const p of ctx.pages()) if (p !== blank) await p.close();
      }
      await new Promise((r) => setTimeout(r, rest));
    }
  };
  return { check, step, part, go, results, errs };
}
/** Signed in, for a page of the real site: Roblox writes who you are in the head, before the page itself. The sign-in is made up, so Roblox opens its
 *  login dialog over the page. That goes away, with everything it does to the page behind it: hidden from screen readers, deaf to the mouse. */
export const signIn = (page, id = 10) => page.addInitScript((me) => {
  const add = () => { if (!document.head) return false; if (!document.querySelector('meta[name="user-data"]')) { const m = document.createElement("meta"); m.name = "user-data"; m.setAttribute("data-userid", String(me)); document.head.append(m); } return true; };
  if (!add()) { const o = new MutationObserver(() => { if (add()) o.disconnect(); }); o.observe(document, { childList: true, subtree: true }); }
  const tidy = () => {
    document.querySelectorAll(".foundation-web-dialog-overlay").forEach((e) => e.remove());
    document.querySelectorAll("[data-aria-hidden], body > [aria-hidden=true], body > [inert]").forEach((e) => { for (const a of ["data-aria-hidden", "aria-hidden", "inert"]) e.removeAttribute(a); });
    if (document.body?.style.pointerEvents === "none") document.body.style.pointerEvents = "";
  };
  new MutationObserver(tidy).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-aria-hidden", "aria-hidden", "inert", "style"] });
}, id);
/** Waits for a button of ours. When it does not come: what the card says, and whether something hides it from screen readers (then no role finds it). */
export const shows = async (page, at, card = "#rx-item", timeout = 30_000) => {
  try { await at.waitFor({ timeout }); }
  catch (e) {
    const hidden = await page.evaluate((s) => { const out = []; for (let x = document.querySelector(s); x; x = x.parentElement) if (x.matches("[aria-hidden=true],[inert]")) out.push(`${x.tagName}#${x.id}`); return out; }, card).catch(() => "page gone");
    console.log("   not there on", page.url(), "| hidden by", JSON.stringify(hidden), "| the card says:", await words(page, card).catch(() => "(no card)"));
    throw e;
  }
};
