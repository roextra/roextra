// Friends' pictures that Roblox says are "TemporarilyUnavailable": node build.mjs --test && RX_OUT=dist-test node test/home-friends/faces.browser.mjs
// Breaks if: the white stand-in stays once Roblox has the picture, a picture that was fine or of a banned friend is touched, or each friend is asked for alone.
import assert from "node:assert/strict";
import { openBrowser } from "../browser.mjs";
import { until } from "../look/page.mjs";
import { homePage, homeRoutes } from "./mocks.mjs";

const CDN = "https://tr.rbxcdn.com", GONE = `${CDN}/180DAY-92f0/150/150/UnavailableImage/Webp/noFilter`, BANNED = `${CDN}/180DAY-8724/150/150/UnapprovedImage/Webp/noFilter`, face = (id) => `${CDN}/30DAY-${id}/150/150/AvatarHeadshot/Webp/noFilter`;
const friends = Array.from({ length: 5 }, (_, i) => [200 + i, `user${i}`, `Friend ${i}`]), asked = [];
const b = await openBrowser();
try {
  const p = await b.page("/home", homePage({ friends }), homeRoutes([], {
    "https://thumbnails.roblox.com/*": (q) => {
      const ids = new URL(q.url()).searchParams.get("userIds")?.split(",").map(Number).filter((id) => id >= 200 && id < 205) ?? [];
      if (ids.length) asked.push(ids);
      return { json: { data: ids.map((targetId) => asked.length < 3 ? { targetId, state: "TemporarilyUnavailable", imageUrl: GONE } : { targetId, state: "Completed", imageUrl: face(targetId) }) } };
    },
  }));
  const src = () => p.$$eval(".friends-carousel-tile .avatar-card-image", (l) => l.map((e) => e.querySelector("img")?.src));
  await p.evaluate((pics) => document.querySelectorAll(".friends-carousel-tile .avatar-card-image").forEach((e, i) => { const img = new Image(); img.src = pics[i]; e.replaceChildren(img); }), [GONE, GONE, GONE, BANNED, `${CDN}/fine/AvatarHeadshot/x`]);
  await until(async () => (await src())[0] === face(200), true, "the real picture came");
  assert.deepEqual(await src(), [face(200), face(201), face(202), BANNED, `${CDN}/fine/AvatarHeadshot/x`]);
  assert.deepEqual(asked, [[200, 201, 202], [200, 201, 202], [200, 201, 202]], "together, and only until they are there");
  console.log("friends' pictures: ok");
} finally { await b.close(); }
