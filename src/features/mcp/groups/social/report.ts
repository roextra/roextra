// roxtra_report: one report to Roblox's moderators, in the form roblox.com/report-abuse sends it. The action is the kind of target.
import { host } from "../../worker/host";
import { type Fetch, notSent, refusal, requestError } from "../../worker/roblox";
import { isObj, type Obj } from "../../worker/value";
import { oneOf, text, wordId } from "../args";
import { get, idOf, me, type Req, req, stop, type Tools, transmit, twoStep, unsent, wrong } from "../kit";

const API = "https://apis.roblox.com/abuse-reporting", DAY = 86_400_000;
/** Roblox's list: its number, its words in a tagged report, its word in a chat report. */
const REASONS = {
  profanity: [1, "inappropriate language - profanity & adult content", "SWEARING"], private_info: [2, "asking for or giving private information", "PERSONAL_QUESTION"],
  bullying: [3, "bullying, harassment, hate speech", "BULLYING"], dating: [4, "dating", "DATING_OR_SEXUAL_CONTENT"], cheating_scamming: [5, "exploiting, cheating, scamming", "CHEATING"],
  account_theft: [6, "account theft - phishing, hacking, trading", "SCAMMING"], inappropriate_content: [7, "inappropriate content - place, image, model", "OTHER"],
  threats: [8, "real life threats & suicide threats", "REAL_LIFE_THREATS_AND_SUICIDE_THREATS"], wrong_maturity: [12, "inaccurate age guidelines - blood, violence", "VIOLENCE_OR_TERRORISM"],
  other: [9, "other rule violation", "OTHER"],
} as const;
type Reason = (typeof REASONS)[keyof typeof REASONS];
/** The names the report page knows. An emote goes as 3d_accessory there. */
const TYPES: Readonly<Record<number, string>> = {
  1: "image", 2: "tshirt", 3: "audio", 8: "hat", 10: "model", 11: "shirt", 12: "pants", 13: "decal", 17: "head", 18: "face", 19: "gear", 24: "animation", 27: "torso", 28: "rightarm", 29: "leftarm", 30: "leftleg", 31: "rightleg",
  38: "plugin", 40: "meshpart", 41: "hairaccessory", 42: "faceaccessory", 43: "neckaccessory", 44: "shoulderaccessory", 45: "frontaccessory", 46: "backaccessory", 47: "waistaccessory", 48: "climbanimation", 49: "deathanimation",
  50: "fallanimation", 51: "idleanimation", 52: "jumpanimation", 53: "runanimation", 54: "swimanimation", 55: "walkanimation", 56: "poseanimation", 61: "3d_accessory", 62: "video", 64: "tshirtaccessory", 65: "shirtaccessory",
  66: "pantsaccessory", 67: "jacketaccessory", 68: "sweateraccessory", 69: "shortsaccessory", 70: "leftshoeaccessory", 71: "rightshoeaccessory", 72: "dressskirtaccessory", 73: "fontfamily", 76: "eyebrowaccessory",
  77: "eyelashaccessory", 78: "moodanimation", 79: "dynamichead", 88: "facemakeup", 89: "lipmakeup", 90: "eyemakeup", 92: "profilebackground", 97: "avatarspawneffect",
};

type Said = { uid: number; reason: Reason; comment: string };
/** The three ways the page sends: tags, one flat object, and the old address for every kind the first two do not know. */
const tagged = (vector: string, tag: string, id: number) => ({ uid, reason, comment }: Said): Req => req("POST", `${API}/v2/abuse-report`, { tags: Object.fromEntries(Object.entries({
  ENTRY_POINT: "website", REPORTED_ABUSE_CATEGORY: reason[1], REPORTED_ABUSE_VECTOR: vector, REPORTER_COMMENT: comment, SUBMITTER_USER_ID: String(uid), [tag]: String(id),
}).map(([k, data]) => [k, { valueList: [{ data }] }])) });
const flat = (vector: string, targetType: string, id: string, custom: Obj, category?: (r: Reason) => string) => ({ uid, reason, comment }: Said): Req =>
  req("POST", `${API}/v1/abuse-report`, { abuseVector: vector, category: category?.(reason) ?? String(reason[0]), comment, submitterId: uid, targetType, targetIdStr: id, custom });
const older = (vector: string, id: number, more: Obj = {}) => ({ reason, comment }: Said): Req => req("POST", `https://www.roblox.com/abusereport/api/${vector}`,
  { Comment: comment, Id: String(id), StringId: "", ReportCategory: String(reason[0]), RedirectUrl: "https://www.roblox.com", ConversationId: "", ForumPostId: "", AssetType: "", AssetTypeId: "", AssetVersion: "", ...more });

/** `about`: who or what it is, so a wrong id shows. */
type Target = { id: string | number; about?: Obj; make: (s: Said) => Req };
const read = async (url: string, f: Fetch): Promise<Obj> => { const d = await get(url, f); return isObj(d) ? d : {}; };
const details = (id: number, f: Fetch) => read(`https://economy.roblox.com/v2/assets/${id}/details`, f);
const plain = (key: string, vector: string, tag: string) => (p: Obj): Target => { const id = idOf(p, key); return { id, make: tagged(vector, tag, id) }; };
async function user(p: Obj, f: Fetch, uid: number): Promise<{ id: number; about: Obj }> {
  const id = idOf(p, "userId"); if (id === uid) wrong("userId is the account that would send the report.");
  const d = await read(`https://users.roblox.com/v1/users/${id}`, f);
  return { id, about: { name: d.name ?? null, displayName: d.displayName ?? null, isBanned: d.isBanned ?? null } };
}
const TARGETS: Readonly<Record<string, (p: Obj, f: Fetch, uid: number) => Target | Promise<Target>>> = {
  async player(p, f, uid) { const u = await user(p, f, uid); return { ...u, make: tagged("user_profile", "REPORT_TARGET_USER_ID", u.id) }; },
  async asset(p, f) {
    const id = idOf(p, "assetId"), d = await details(id, f), t = Number(d.AssetTypeId), type = TYPES[t];
    if (t === 9 || t === 21) wrong(`${id} is a ${t === 9 ? "place" : "badge"}: use action ${t === 9 ? "place with placeId" : "badge with badgeId"}.`);
    return { id, about: { name: d.Name ?? null, type: type ?? null, creator: isObj(d.Creator) ? d.Creator.Name ?? null : null }, make: type ? tagged(type, "REPORT_TARGET_ASSET_ID", id) : older("asset", id) };
  },
  async place(p, f) {
    const id = idOf(p, "placeId"), d = await details(id, f); if (d.AssetTypeId !== 9) wrong(`placeId ${id} is not a place.`);
    return { id, about: { name: d.Name ?? null, creator: isObj(d.Creator) ? d.Creator.Name ?? null : null }, make: tagged("place", "REPORT_TARGET_ASSET_ID", id) };
  },
  badge: plain("badgeId", "badge", "REPORT_TARGET_BADGE_ID"), bundle: plain("bundleId", "ugc_bundle", "UGC_BUNDLE_ID"), look: plain("lookId", "looks", "REPORT_TARGET_LOOK_ID"),
  developer_product: plain("productId", "developer_product", "REPORT_TARGET_DEVELOPER_PRODUCT_ID"),
  community(p) { const id = idOf(p, "groupId"); return { id, make: older("group", id) }; },
  shout(p) { const id = idOf(p, "groupId"); return { id, make: older("communitygroupstatus", id) }; },
  announcement(p) { const id = wordId(p, "announcementId"); return { id, make: flat("group_announcement", "group_announcement", id, { REPORT_TARGET_GROUP_ID: String(idOf(p, "groupId")) }) }; },
  forum(p) {
    const id = wordId(p, "commentId"), post = wordId(p, "postId");
    return { id, make: older("groupforumcomment", idOf(p, "groupId"), { StringId: id, ForumPostId: post, ConversationId: p.threadId === undefined ? post : wordId(p, "threadId") }) };
  },
  async chat(p, f, uid) {
    const u = await user(p, f, uid), chat = text(p, "conversationId", 200);
    return { id: `${chat}/${u.id}`, about: u.about, make: flat("web_chat", "user", String(u.id), { COMMUNICATION_CHANNEL_ID: chat }, (r) => `ABUSE_CATEGORY_${r[2]}`) };
  },
};

async function report(p: Obj, f: Fetch, action: string): Promise<Obj> {
  const reason = REASONS[oneOf(p, "reason", Object.keys(REASONS) as (keyof typeof REASONS)[])], comment = text(p, "comment", 1000), code = twoStep(p), uid = await me(f);
  const t = await TARGETS[action]!(p, f, uid), r = t.make({ uid, reason, comment }), about = { reporting: { kind: action, id: t.id, ...t.about } }, target = `${action}:${t.id}`;
  // Whoever sends it: the same thing reported from several accounts is one report, and Roblox acts against false and repeated ones.
  const before = await host().findJob((j) => j.kind === "report" && j.ids?.target === target && j.state !== "failed" && Date.now() - j.at < DAY);
  if (before) stop("already_reported", `This was reported already ${new Date(before.at).toISOString()}. Nothing was sent. More reports, or reports from other accounts, do not speed Roblox up.`);
  if (p.dryRun === true) return unsent(r, about);
  const job = await host().saveJob({ kind: "report", state: "sent", creator: `user:${uid}`, ids: { target } }); // before sending: a lost answer must not send it twice
  const failed = () => host().saveJob({ id: job.id, kind: "report", state: "failed" });
  const a = await transmit(r, f, code).catch(async (e: unknown) => { if (notSent(e)) await failed(); throw requestError(e); });
  if (!a.ok) { if (a.status < 500) await failed(); throw refusal(a); }
  return { sent: true, ...about };
}
export const reports: Tools[string] = Object.fromEntries(Object.keys(TARGETS).map((k) => [k, report]));
