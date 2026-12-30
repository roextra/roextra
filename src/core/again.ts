// Asking again after a lost answer: for a feature that could not start, and for a part of one.
export const report = (who: string, e: unknown): void => { if ((e as Error | null)?.name !== "AbortError") console.warn(`[RoExtra] ${who}`, e); };

export const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
export const AGAIN = [15_000, 60_000];
/** No answer, a busy Roblox or a file that did not come: mostly over a moment later. A clear no (4xx) stays a no. */
export const passes = (e: unknown): boolean => {
  const { name, status = 0 } = e as { name?: string; status?: number };
  return name !== "AbortError" && !(status > 399 && status < 500 && status !== 429);
};
/** What Roblox says of a picture or model it is still drawing: ask again. */
export const isDrawing = (state: unknown): boolean => state === "Pending" || state === "TemporarilyUnavailable";
export const listen = (target: EventTarget, type: string, run: EventListener, capture = false) => {
  const opts = { capture };
  target.addEventListener(type, run, opts);
  return () => target.removeEventListener(type, run, opts);
};
/** A listener on the document that comes before Roblox's. */
export const doc = <K extends keyof DocumentEventMap>(type: K, run: (e: DocumentEventMap[K]) => void) => listen(document, type, run as EventListener, true);
/** Now, or when this tab is looked at again. */
export const shown = (run: () => void): (() => void) => {
  if (!document.hidden) { run(); return () => {}; }
  const off = doc("visibilitychange", () => { if (!document.hidden) { off(); run(); } });
  return off;
};
/** Cancelling must also work after the timer fired while the tab was hidden. */
export const later = (ms: number, run: () => void) => {
  let off: (() => void) | undefined;
  const id = setTimeout(() => { off = shown(run); }, ms);
  return () => { clearTimeout(id); off?.(); };
};
/** The user comes back to this page, from another tab or from a window or game in front of it: a good moment to ask again. Once, unless `run` gives true.
 *  Not within `ms` of the last time: then when that is over, because what changed out there must not stay unseen. */
export const back = (run: () => unknown, signal?: AbortSignal, ms = 60_000): void => {
  if (signal?.aborted) return;
  let from = Date.now() + ms, away = document.hidden || !document.hasFocus(), soon: ReturnType<typeof setTimeout> | undefined;
  const end = () => { for (const off of undo) off(); clearTimeout(soon); };
  const look = () => {
    clearTimeout(soon);
    const left = from - Date.now();
    if (document.hidden) return; // the next return
    if (left > 0) { soon = setTimeout(look, left); return; }
    from = Date.now() + ms; if (!run()) end();
  };
  const here = (e: Event) => { if (document.hidden || e.type === "blur") away = true; else if (away) { away = false; look(); } }; // one return says it twice: the tab is seen, the window has the focus
  const undo = ["focus", "blur", "visibilitychange"].map((type) => listen(window, type, here));
  if (signal) undo.push(listen(signal, "abort", end));
};
/** See Ctx.again. */
export async function again({ signal }: { signal: AbortSignal }, name: string, go: () => Promise<unknown>): Promise<void> {
  for (const ms of [...AGAIN, 0]) {
    try { await go(); return; } catch (e) {
      if (signal.aborted) return;
      const over = !passes(e);
      if (over || !ms) { report(name, e); if (!over) back(() => void again({ signal }, name, go), signal); return; }
    }
    await new Promise<void>((next) => {
      const done = () => { off(); cancel(); next(); };
      const off = later(ms, done), cancel = listen(signal, "abort", done);
    });
    if (signal.aborted) return;
  }
}
