export const LONGEST_HOLD_MS = 20_000;
const SITES: readonly unknown[] = ["https://www.roblox.com", "https://create.roblox.com"];
type Place = { parent: unknown; top: unknown; self: unknown; ancestors?: ArrayLike<string>; listen(run: (e: { source: unknown; origin: string; data: unknown }) => void): void };

export function frameToken(p: Place, got: (token: string) => void): boolean {
  if (p.parent === p.self || p.parent !== p.top || (p.ancestors && (p.ancestors.length !== 1 || !SITES.includes(p.ancestors[0])))) return false;
  let done = false;
  p.listen((e) => {
    const d = e.data as { rxFrame?: unknown; token?: unknown } | null;
    if (done || e.source !== p.parent || !SITES.includes(e.origin) || d?.rxFrame !== 1 || typeof d.token !== "string" || !/^[0-9a-f]{32}$/.test(d.token)) return;
    done = true; got(d.token);
  });
  return true;
}
