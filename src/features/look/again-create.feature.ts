// again.feature.ts on create.roblox.com: "*" means www.roblox.com only.
import type { Feature } from "../../core";
export { start } from "./again.feature";
export const feature: Feature = { on: "always", pages: ["create"], when: { message: "rx-again" } };
