// Loads this page again as a step to the same address: the browser fades over (move.early.ts) only for a real step, never for a reload.
/** `y`: the place on the page to come back to. */
export function stepAgain(y = 0): void {
  // whole, never from the path alone: a path of "//name" would lead to another site
  const at = location.origin + location.pathname + location.search;
  try { sessionStorage.setItem("rx.back", JSON.stringify({ at, y, hash: location.hash })); } catch { return location.reload(); } // storage is blocked: no fade, but the "#" stays
  location.replace(at); // without the "#": a step to an address with one would load nothing
}
