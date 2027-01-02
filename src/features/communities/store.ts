import { rows, text } from "../../core/lookups";
import type { Life } from "../../core/net";
import { currentPrice, itemKey, parseDetails, type ItemRef } from "../items/public";

export type Item = ItemRef & { readonly key: string; readonly name: string; readonly price: number | null; readonly sort: string; readonly kinds: readonly string[] };
export type StorePage = { readonly items: readonly Item[]; readonly next: string | null };
export type Tab = { readonly id: string; readonly label: string; has(item: Item): boolean; readonly asks: readonly string[]; readonly subs: readonly Tab[] };
type Group = { readonly id: string; readonly label: string; readonly root: string; readonly types: string; readonly kinds: readonly (readonly [id: string, label: string])[] };

const CLOTHING: Group = { id: "clothing", label: "3D clothing", root: "5G3bZScC9Hxp2D2EUtGSNm", types: "64 65 66 67 68 69 72 B3", kinds: [
  ["pJ71PxerdfEuarTNRtSZYs", "Shirts"], ["fLRqNzGqjX7MzcqeMro9hc", "T-shirts"], ["31M6WgEMmyq9TTfk3pUUpZ", "Sweaters"], ["kPZpEVNdProGcqMbj1jDKJ", "Jackets"], ["1MvRtnnsy2FJWmkErSBxBa", "Pants"],
  ["etAPg889P243JyjdbZCXhw", "Shorts"], ["oSSCBSqkQPZu6HataAUAxB", "Dresses & skirts"], ["u5jaNLyf2ZhvR95GS37ui5", "Bodysuits"], ["uLRgNoJ1awZkhpVw9WyvKo", "Shoes"],
] };
const flat = (name: string, label: string, root: string, types: string): Group => ({ id: name, label, root, types, kinds: [[root, label]] });
const SHIRTS = flat("shirts", "Shirts", "2a2rf9qyeTd8W5iegK2Prc", "11"), PANTS = flat("pants", "Pants", "49cFNAJWuwiJJVUSADG6DR", "12"), TSHIRTS = flat("tshirts", "T-shirts", "43H35nJKHzCQM63q3wPaJG", "2"), FLAT_CLOTHES = [SHIRTS, PANTS, TSHIRTS];
const ACCESSORIES: Group = { id: "accessories", label: "Accessories", root: "wNYJso48d1XnhMyFWT3oX3", types: "8 19 42 43 44 45 46 47", kinds: [
  ["thukPQUFe5EHxRrtsgq43u", "Head"], ["b5rkQhGSfwhfTK177y6ERa", "Face"], ["pdftcazVqwGjmgpC29ELFY", "Full masks"], ["tvckLAbtDAGwF9Y2sph2Ce", "Neck"], ["8i1sggNTrxoN799hpRrR1S", "Shoulder"],
  ["gFxqvTwUAxkggrRJz3NPZg", "Hand & arm"], ["kj535RzJxHTCnXPBLo5KaE", "Front"], ["7yGywzp5JeDsNjhXWJqSw3", "Back"], ["6jYQPDtkVwQZcKtvVpyYAN", "Waist"], ["gUtxkR951g3VPgRkb5ay8u", "Gear"],
] };
const BODY: Group = { id: "body", label: "Hair & body", root: "mwkR3QvDBVzYk4o9RAVVa2", types: "17 18 41 B1 B4", kinds: [["d6a7M7r9MMrpf7z7VxW9ZS", "Hair"], ["s5NLP7BS9PRLKvUVca4XKg", "Heads"], ["kfHzJwaNYM8s2CWRqYUhRa", "Full bodies"]] };
const GROUPS: readonly Group[] = [
  ACCESSORIES, ...FLAT_CLOTHES, CLOTHING, BODY,
  { id: "animations", label: "Animations", root: "9fPpW3SJ6UkieQU5jJ4dgP", types: "61 B2", kinds: [["ioNxAT977DFP2hMnAJbsbF", "Emotes"], ["whf6kUVBwk2xdwKUmRYN6G", "Bundles"]] },
  { id: "makeup", label: "Makeup", root: "dBM565GC3YYTdi9UKvr87Z", types: "", kinds: [["1e7vNivWk2To6BdYJt5RGF", "Eyes"], ["c3PEmGVddwsc6bKqtuR7rC", "Lips"], ["tm9VSS61JdHJGtKvbjKa4D", "Face"], ["4zqsNnG4Tp7xZThAEpv2dN", "Eyelashes"], ["1cMbsG373EMD4ncRqGhtyZ", "Eyebrows"]] },
  flat("backgrounds", "Backgrounds", "ijFKKMZq6jV4gkJQC4v7L1", "92"),
];
const KNOWN = new Set(GROUPS.flatMap((g) => g.kinds.map(([kind]) => kind)));
const belongs = (group: Group) => {
  const kinds = new Set(group.kinds.map(([kind]) => kind)), types = group.types.split(" ");
  return (item: Item): boolean => item.kinds.some((kind) => KNOWN.has(kind)) ? item.kinds.some((kind) => kinds.has(kind)) : types.includes(item.sort);
};

export function tabsOf(items: readonly Item[], alsoSold: readonly string[] = []): readonly Tab[] {
  const sellsFlatClothes = FLAT_CLOTHES.some((g) => alsoSold.includes(g.id) || items.some(belongs(g)));
  const tabs = GROUPS.flatMap((g): Tab[] => {
    const has = belongs(g);
    if (!alsoSold.includes(g.id) && !items.some(has)) return [];
    const subs = g.kinds.map(([kind, label]): Tab => ({ id: kind, label, has: (item) => item.kinds.includes(kind), asks: [kind], subs: [] })).filter((t) => items.some(t.has));
    const asks = g === CLOTHING && sellsFlatClothes && subs.length ? subs.flatMap((t) => t.asks) : [g.root];
    return [{ id: g.id, label: g.label, has, asks, subs: subs.length > 1 ? subs : [] }];
  });
  return tabs.length === 1 ? tabs[0]!.subs : tabs;
}

const SEARCH = "https://catalog.roblox.com", NEWEST = "3", DEAREST = "5";
const searchUrl = (path: string, community: number, rest: Readonly<Record<string, string>>): string => `${SEARCH}/${path}?${new URLSearchParams({ creatorTargetId: `${community}`, creatorType: "Group", ...rest })}`;
export const storeUrl = (community: number, kind = "", cursor = ""): string =>
  searchUrl("v2/search/items/details", community, { limit: "120", sortType: NEWEST, ...(kind && { taxonomy: kind }), ...(cursor && { cursor }) });
const PROBES: readonly (readonly [Group, Readonly<Record<string, string>>])[] = [
  [ACCESSORIES, { category: "Accessories", sortType: NEWEST }], [SHIRTS, { category: "Clothing", subcategory: "ClassicShirts", sortType: NEWEST }], [PANTS, { category: "Clothing", subcategory: "ClassicPants", sortType: NEWEST }],
  [TSHIRTS, { category: "Clothing", subcategory: "ClassicTShirts", sortType: NEWEST }], [CLOTHING, { category: "Clothing", sortType: DEAREST }], [BODY, { category: "Body", sortType: NEWEST }],
];
export const probes = (community: number, items: readonly Item[]): { readonly id: string; readonly url: string; found(page: StorePage): Item[] }[] =>
  PROBES.filter(([group]) => !items.some(belongs(group))).map(([group, query]) => ({ id: group.id, url: searchUrl("v1/search/items/details", community, { limit: "30", ...query }), found: (page) => page.items.filter(belongs(group)) }));

export function parseStore(answer: unknown): StorePage {
  const next = text((answer as { nextPageCursor?: unknown } | null)?.nextPageCursor, 4000);
  return { next, items: rows(answer).flatMap((r): Item[] => {
    const details = parseDetails(r), name = text(r["name"]), taxonomy = r["taxonomy"];
    if (!details || !name) return [];
    const ref: ItemRef = { type: details.itemType === "Bundle" ? "Bundle" : "Asset", id: details.id };
    return [{ ...ref, key: itemKey(ref), name, price: currentPrice(details), sort: ref.type === "Bundle" ? `B${details.bundleType}` : `${details.assetType}`,
      kinds: Array.isArray(taxonomy) ? taxonomy.flatMap((t) => text((t as { taxonomyId?: unknown } | null)?.taxonomyId) ?? []) : [] }];
  }) };
}

export type Feed = { readonly items: readonly Item[]; readonly done: boolean; more(life: Life): Promise<void> };
export const fixedFeed = (items: readonly Item[]): Feed => ({ items, done: true, more: async () => {} });
export function pagedFeed(tab: Tab, ask: (life: Life, kind: string, cursor: string) => Promise<StorePage>): Feed {
  const found = new Map<string, Item>(), left = [...tab.asks];
  let cursor = "";
  return {
    get items() { return [...found.values()]; },
    get done() { return !left.length; },
    async more(life) {
      const kind = left[0];
      if (!kind) return;
      const page = await ask(life, kind, cursor);
      for (const item of page.items) if (tab.has(item)) found.set(item.key, item);
      if (page.next && page.next !== cursor) cursor = page.next; else { left.shift(); cursor = ""; }
    },
  };
}
