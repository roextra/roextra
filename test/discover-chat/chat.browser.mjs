// The chat's "Mark all as read", and Roblox's own Messages page. See world.mjs for how to run it.
// Breaks if: something of ours stands on the Messages page (owner, 2026-12-22: only Roblox's own), or the chat button marks more than what is unread or can't be stopped.
import { doc, run, until } from "./world.mjs";

const chat = `<div id="chat-container" style="position:fixed;right:0;bottom:0;width:360px"><div class="min-height-[48px]" style="display:flex;height:48px;background:#333" onclick="window.toggled=(window.toggled||0)+1"><div><span class="text-title-medium">Chat</span><span class="foundation-web-badge">25</span></div><button class="own">x</button></div></div>`;

await run("chat", {}, async (b, check, step) => {
  const ids = Array.from({ length: 25 }, (_, i) => `c${i}`), marked = [];
  let let20 = () => {}; const held = new Promise((r) => { let20 = r; }); // the first batch: Roblox answers when the script says so
  const page = await b.page("/my/messages", doc(`<main><div class="private-message-page" style="max-width:1000px;margin:0 auto"><h1 style="margin:0;font-size:28px;line-height:34px">Messages</h1><div id="own">Roblox's own messages</div></div></main>${chat}`), {
    "https://users.roblox.com/v1/users/authenticated": { id: 10 }, "https://thumbnails.roblox.com/*": { data: [] },
    "https://apis.roblox.com/platform-chat-api/v1/get-conversation-metadata": { global_unread_message_count: 25 },
    "https://apis.roblox.com/platform-chat-api/v1/get-user-conversations*": (q) => { const second = q.url().includes("cursor=two"); return { json: { conversations: ids.slice(second ? 20 : 0, second ? 25 : 20).map((id) => ({ id, unread_message_count: 1 })), next_cursor: second ? "" : "two" } }; },
    "https://apis.roblox.com/platform-chat-api/v1/mark-conversations": async (q) => { marked.push(q.postDataJSON().conversation_ids); if (marked.length === 1) await held; return { json: {} }; },
  });
  const all = page.getByRole("button", { name: "Mark all as read" }), ours = page.locator("#chat-container button:not(.own)"); // `ours`: whatever it says
  await step("Messages", async () => {
    await all.waitFor(); await page.waitForTimeout(500);
    check("the Messages page is Roblox's own: one title, one list, nothing of ours", await page.getByRole("heading", { name: "Messages" }).count() === 1 && await page.locator("#own").isVisible()
      && await page.evaluate(() => document.querySelector(".private-message-page").children.length === 2 && document.querySelector("main").children.length === 1));
  });

  // chat
  await step("chat: Stop", async () => {
    await all.evaluate((e) => e.click()); await page.waitForTimeout(300); check("a script's click marks nothing", marked.length === 0);
    await all.click(); await until("the first batch is on its way", () => marked.length === 1);
    await ours.click(); let20(); // pressed while Roblox still thinks, however slow this PC is
    await until("it says how many of the 25", async () => new RegExp(`\\b${marked[0].length}\\b.*\\b25\\b`).test(await ours.textContent())); await page.waitForTimeout(800); check("Stop: no second request", marked.length === 1 && marked[0].length <= 20, marked);
    check("the chat itself did not open or close", await page.evaluate(() => window.toggled) === undefined);
  });
  let20();
  await step("chat: all", async () => {
    await all.waitFor(); const before = marked.length; await all.click(); await until("all 25 are sent", () => marked.slice(before).flat().length >= 25); await all.waitFor();
    check("all unread chats, each once, never more than a page of the list at a time", marked.slice(before).flat().join() === ids.join() && marked.slice(before).every((m) => m.length <= 20), marked.map((m) => m.length));
  });
  await step("chat: badges", async () => { await b.set({ "chat.noBadges": true }); await page.locator(".foundation-web-badge").waitFor({ state: "hidden" }); check("badges hidden without a reload", true); });
});

// The enlarge button fills the page but never covers the top bar or the left menu, and the next page does not start covered.
const big = `<div id="header" style="position:fixed;inset:0 0 auto;height:40px"></div><div class="left-nav" style="position:fixed;top:40px;bottom:0;left:0;width:289px"></div><button id="slim" style="position:fixed;top:5px;left:5px;z-index:2000" onclick="document.querySelector('.left-nav').style.width='73px'">slim</button><button id="shut" style="position:fixed;top:5px;left:80px;z-index:2000" onclick="document.querySelector('.left-nav').style.visibility='hidden'">shut</button><div class="react-chat-root" style="position:fixed;right:12px;bottom:0;z-index:1050"><section class="react-chat-window" style="display:flex"><button id="grow">grow</button></section></div><style>.react-chat-window{width:720px;height:560px}.react-chat-window-expanded{width:1000px;height:85vh}</style>
<script>{ const K = "reactChatOpenDialogs", w = document.querySelector(".react-chat-window"), s = JSON.parse(localStorage.getItem(K) || '{"10":{"version":1,"isCollapsed":false,"isExpanded":false}}'), draw = () => w.classList.toggle("react-chat-window-expanded", s[10].isExpanded); draw(); document.getElementById("grow").onclick = () => { s[10].isExpanded = !s[10].isExpanded; localStorage.setItem(K, JSON.stringify(s)); draw(); }; }</script>`;
await run("chat: enlarge", {}, async (b, check) => {
  const page = await b.page("/my/messages", doc(big), { "https://users.roblox.com/v1/users/authenticated": { id: 10 } });
  const size = () => page.evaluate(() => { const r = document.querySelector(".react-chat-window").getBoundingClientRect(); return r.right === document.documentElement.clientWidth && r.bottom === innerHeight ? `from ${r.x},${r.y}` : `${r.width}x${r.height}`; });
  check("small at first", await size() === "720x560", await size()); await page.waitForTimeout(1500);
  await page.click("#grow"); check("enlarged: beside the bars", await size() === "from 289,40", await size());
  await page.click("#slim"); await page.waitForTimeout(600); check("a narrow menu", await size() === "from 73,40", await size());
  await page.click("#shut"); await page.waitForTimeout(600); check("a closed menu", await size() === "from 0,40", await size());
  await page.click("#grow"); check("and back", await size() === "720x560", await size());
  await page.click("#grow"); await page.reload();
  check("the next page starts small, the rest of the note is kept", await size() === "720x560" && await page.evaluate(() => localStorage.reactChatOpenDialogs) === '{"10":{"version":1,"isCollapsed":false,"isExpanded":false}}', await size());
});
