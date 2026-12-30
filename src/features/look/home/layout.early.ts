// Start the one layout read alongside settings. Hand it to watchLayout in our isolated world.
import { readKeys, watchKeys, type Early, type Items } from "../../../core";

export const early: Early = { pages: ["home"] };
export type HomeStart = { __rxHomeLayout?: () => Promise<Items> };

export function run(): void {
  const keys = ["roxtra.layout"], here = globalThis as HomeStart;
  let first = readKeys(keys);
  void first.catch(() => {}); // watchLayout handles a failed read
  const stop = watchKeys(keys, (latest) => { first = Promise.resolve(latest); });
  here.__rxHomeLayout = () => { stop(); delete here.__rxHomeLayout; return first; };
}
