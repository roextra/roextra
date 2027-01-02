import type { Feature, Start } from "../../core";

export const feature: Feature = { on: "profile.rolimons", pages: ["profile"], when: "now" };
export const start: Start = (ctx) => { ctx.style(".user-profile-header-info :has(>[data-rx-slot='profile/rolimons']){align-self:stretch;&::before{content:'';flex:1 0 20px}}"); };
