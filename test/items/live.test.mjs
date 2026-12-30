import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import { live } from "./old.mjs";

function fixture(t) {
  // The live runner reports failures again at process exit. Keep the deliberate failure inside this test.
  const existing = new Set(process.listeners("exit"));
  t.mock.method(console, "log", () => {});
  const ctx = new EventEmitter(), blank = { locator: () => Object.create({}) };
  const opened = new Set();
  ctx.pages = () => [blank, ...opened];
  t.after(() => assert.equal(opened.size, 0, "close the tabs from every attempt"));
  ctx.newPage = async () => {
    const page = new EventEmitter();
    page.close = async () => { opened.delete(page); };
    opened.add(page);
    ctx.emit("page", page);
    return page;
  };
  const runner = live(ctx, { rest: 0 });
  for (const listener of process.listeners("exit")) if (!existing.has(listener)) process.off("exit", listener);
  return runner;
}

test("a rate limit on another request cannot erase a broken link", async (t) => {
  const { check, part, results } = fixture(t);
  let attempts = 0;
  await part("item", async (page) => {
    page.emit("response", { url: () => "https://games.roblox.com/unrelated", status: () => 429, request: () => ({}) });
    check("right link", ++attempts > 1);
  });
  assert.deepEqual(results, [false]);
  assert.equal(attempts, 1);
});

test("retry a blocked navigation before checks begin", async (t) => {
  const { check, go, part, results } = fixture(t);
  let attempts = 0;
  await part("item", async (page) => {
    if (++attempts === 1) {
      page.goto = async () => ({ status: () => 429 });
      await go(page, "/catalog");
    }
    check("loaded", true);
  });
  assert.equal(attempts, 2);
  assert.deepEqual(results, [true]);
});

for (const why of ["429", "redirect", "timeout"]) test(`retry a blocked first step (${why}) before using its page`, async (t) => {
  const { check, step, go, part, results } = fixture(t);
  const timeout = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (fn, ms) => timeout(fn, ms === 29_000 ? 0 : ms));
  let attempts = 0, laterSteps = 0;
  await part("item", async (page) => {
    attempts++;
    await step("owned ticks", async () => {
      if (attempts > 1) return;
      page.goto = async () => {
        if (why === "timeout") {
          page.emit("request", { resourceType: () => "script", url: () => "https://www.roblox.com/assets.js" });
          await new Promise((done) => setTimeout(done, 1));
          throw Object.assign(new Error("timeout"), { name: "TimeoutError" });
        }
        return { status: () => why === "429" ? 429 : 200, url: () => "https://www.roblox.com/request-error?code=429" };
      };
      await go(page, "/catalog");
    });
    laterSteps++;
    check("loaded", true);
  });
  assert.equal(attempts, 2);
  assert.equal(laterSteps, 1);
  assert.deepEqual(results, [true]);
});

test("a blocked step cannot discard earlier checks or continue on a broken page", async (t) => {
  const { check, step, go, part, results } = fixture(t);
  let attempts = 0;
  await part("item", async (page) => {
    attempts++;
    check("wrong link", false);
    page.goto = async () => ({ status: () => 429 });
    await step("another page", () => go(page, "/catalog"));
    check("ran after a blocked visit", true);
  });
  assert.equal(attempts, 1);
  assert.deepEqual(results, [false, false]);
});
