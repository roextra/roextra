// Equip multiple accessories in Roblox's editor. Hold a save for our side for one second at most.
// Before the grid loads, keep recent responses. After an explicit off, leave requests alone.
import type { Early } from "../../../core/types";
export const early: Early = { pages: ["avatar"], world: "MAIN" };
type Call = { k: 1 | 2; u: string; n: number; x: boolean };
export function run(): void {
  const E = "rx-gm-5c1e83", doc = document, X = XMLHttpRequest.prototype, open = X.open, send = X.send, real = window.fetch;
  const waiting = new Map<number, (b?: unknown) => void>(), early: string[] = [], calls = new WeakMap<XMLHttpRequest, Call | undefined>();
  let on: boolean | undefined, n = 0, stopped = 0, gap = false; // undefined until the grid is listening
  const out = (detail: string, type = "-p") => doc.dispatchEvent(new CustomEvent(E + type, { detail }));
  const tell = (c: Call, data: object) => {
    if (c.n <= stopped) return;
    const s = JSON.stringify({ ...c, ...data });
    if (on) out(s); else if (early.push(s) > 30) early.shift();
  };
  const match = (m: string, url: unknown): Call | undefined => {
    if (on === false) return;
    try {
      const { origin, pathname } = new URL(url as string, location.href);
      if (origin !== "https://avatar.roblox.com") return;
      const u = pathname.slice(1), s = m.toUpperCase() + u;
      const k = /^(GETv(1\/avatar(-rules|-inventory)?|2\/avatar\/avatar|4\/avatar)|POSTv\d\/(avatar\/assets|outfits)\/\d+\/(wear|remove))$/.test(s) ? 1 : /^(PATCHv4\/avatar|POSTv\d\/avatar\/set-wearing-assets)$/.test(s) ? 2 : 0;
      if (k) return { k, u, n: ++n, x: false };
    } catch { /* invalid URL: leave it to the browser */ }
  };
  const ask = (c: Call, b: unknown, go: (body: unknown) => void) => {
    if (!on || c.n <= stopped || typeof b !== "string") return go(b);
    const end = (x?: unknown) => {
      if (waiting.delete(c.n)) { c.x = x != null; go(x ?? b); }
    };
    setTimeout(end, 1000);
    waiting.set(c.n, end);
    tell(c, { b });
  };
  doc.addEventListener(E + "-x", (e) => {
    const d = String((e as CustomEvent).detail);
    if (d === "on") { on = true; early.splice(0).forEach((s) => out(s)); if (gap) out("", "-g"); }
    else if (d === "off") { on = false; gap = true; stopped = n; early.length = 0; waiting.forEach((end) => end()); }
    else if (d === "ready") { on ||= undefined; }
    else try { const a = JSON.parse(d); waiting.get(a.n)?.(a.b); } catch { /* not ours */ }
  });
  window.fetch = function (this: unknown, input: RequestInfo | URL, init?: RequestInit) {
    const r = input instanceof Request ? input : null, c = match(init?.method ?? r?.method ?? "GET", r?.url ?? input);
    if (!c) return real(input, init);
    return (async () => {
      let body = init?.body;
      if (c.k === 2 && on) {
        if (body === undefined && r) body = await r.clone().text();
        body = await new Promise<unknown>((go) => ask(c, body, go)) as BodyInit;
      }
      let res: Response;
      try { res = await real(input, c.x ? { ...init, body } : init); } catch (e) { tell(c, { s: 0, t: "" }); throw e; }
      if (c.n > stopped) {
        const s = res.status;
        if (s === 403) tell(c, { s, t: "" }); // before the editor sees it: it tries again at once
        else res.clone().text().catch(() => "").then((t) => tell(c, { s, t }));
      }
      return res;
    })();
  };
  X.open = function (this: XMLHttpRequest, m: string, url: string | URL, ...rest: unknown[]) {
    const c = match(m, url), was = calls.has(this);
    if (c && !was) this.addEventListener("readystatechange", () => {
      const call = calls.get(this);
      if (this.readyState < 4 || !call || call.n <= stopped) return;
      const t: unknown = this.response;
      tell(call, { s: this.status, t: typeof t === "string" ? t : JSON.stringify(t) });
    });
    if (c || was) calls.set(this, c);
    return (open as (...a: unknown[]) => void).call(this, m, url, ...rest);
  } as typeof X.open;
  X.send = function (this: XMLHttpRequest, b?: unknown) {
    const c = calls.get(this), go = (body: unknown) => send.call(this, body as XMLHttpRequestBodyInit);
    if (c?.k === 2) ask(c, b, go); else go(b);
  };
}
