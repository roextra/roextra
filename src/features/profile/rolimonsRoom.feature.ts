import type { Feature, Start } from "../../core";

export const feature: Feature = { on: "profile.rolimons", pages: ["profile"], when: "now" };
export const start: Start = (ctx) => { ctx.style("div:has(>[data-rx-slot='profile/rolimons']){align-self:stretch;&::before{content:'';min-height:20px}&::before,>[data-rx-slot]{flex:1 0 0}}"); };
