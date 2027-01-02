type Say = { close?: boolean; again?: boolean; height?: number; hold?: boolean };
export type OwnFrame = { page: string; tell(token: string): Promise<unknown> };

export function connect(frame: HTMLIFrameElement, { page, tell }: OwnFrame, signal: AbortSignal, on: { loaded?(): void; close(): void; height?(px: number): void; hold?(on: boolean): void; beat?(): void }) {
  const src = chrome.runtime.getURL(page), own = new URL(chrome.runtime.getURL("/")), origin = `${own.protocol}//${own.host}`, o = { signal, capture: true };
  const token = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
  let loads = 0;
  const beat = () => {
    if (signal.aborted) return;
    requestAnimationFrame(beat);
    on.beat?.();
    if (loads) frame.contentWindow?.postMessage({ rxFrame: 1, token }, origin);
  };
  beat();
  frame.addEventListener("load", () => {
    if (!frame.getAttribute("src")) return;
    if (loads++) return on.close();
    on.loaded?.();
  }, o);
  const reloadWithFade = () => {
    on.close();
    const at = location.pathname + location.search;
    try { sessionStorage.setItem("rx.at", [at, location.hash, 0].join("\n")); } catch {}
    location.replace(location.origin + at);
  };
  addEventListener("message", (e) => {
    if (e.source !== frame.contentWindow || e.origin !== origin || e.data?.rxFrame !== 1) return;
    const d = e.data as Say;
    if (d.close === true) on.close(); else if (d.again === true) reloadWithFade(); else if (typeof d.height === "number") on.height?.(d.height); else if (typeof d.hold === "boolean") on.hold?.(d.hold);
  }, o);
  addEventListener("pagehide", () => on.close(), o);
  return {
    async start(ink: Element, more = ""): Promise<boolean> {
      const known = await tell(token);
      if (signal.aborted) return true;
      if (known === undefined) return false;
      const [r = 0, g = 0, b = 0] = getComputedStyle(ink).color.match(/[\d.]+/g)?.map(Number) ?? [];
      frame.src = `${src}?t=${r + g + b > 384 ? "dark" : "light"}${more}`;
      return true;
    },
  };
}
