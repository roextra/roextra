import assert from "node:assert/strict";
import { test } from "node:test";
import { pageCosts } from "../../build/budget.mjs";

test("Creator starts without the site theme and includes shared files missing from its pack", () => {
  const out = new Map([["content/core.js", "abc"], ["content/theme.css", "skip"], ["f/pack-all.js", "skip"], ["f/pack-create.js", "xy"]]);
  const parts = new Map([["creator", { bytes: 1 }], ["shared", { bytes: 4 }]]);
  const packs = { all: { files: ["shared"] }, create: { files: ["page-create", "creator"] } };
  const features = [{ name: "creator", pages: ["create"], on: "always", when: "dom" }];
  const costs = pageCosts({ out, parts, features, early: [], pages: [], settings: [], needs: () => ["shared"], packs });
  assert.equal(costs.create.bytes, 3 + 2 + 4);
});
