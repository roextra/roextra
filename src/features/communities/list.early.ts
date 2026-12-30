// Keeps the place of the bar above the Communities list free before Roblox draws it, so the list does not move down when the bar comes.
// Only when the bar stood there on the last visit: nobody without one sees a gap. list.feature.ts takes it over.
import { setting, settingsReady, watchSettings, type Early } from "../../core";
import { freeRoom, holdRoom, keepRoom } from "./list-box";
import { groupIn, isHome, keep, STYLE } from "./layout";

export const early: Early = { pages: ["communities"] };
export function run(): void {
  if (/\/(communities|groups)\/configure\b/i.test(location.pathname)) return;
  holdRoom();
  // Either early style can outlive a missing header or sidebar. Watch until the first route change.
  const id = groupIn(location.pathname);
  const clear = () => {
    document.getElementById(STYLE)?.remove();
    document.documentElement.removeAttribute("data-rx-cab");
  };
  const moved = () => {
    if (id && groupIn(location.pathname) === id) {
      document.documentElement.toggleAttribute("data-rx-cab", !!document.getElementById(STYLE) && isHome(location.hash));
      return;
    }
    clear(); freeRoom(); stop();
    navigation.removeEventListener("currententrychange", moved);
  };
  const check = () => {
    if (!setting("groups.listTools")) { freeRoom(); keepRoom(0); }
    if (id && !setting("groups.layout")) { clear(); keep(false, null); }
  };
  const stop = watchSettings(check);
  navigation.addEventListener("currententrychange", moved);
  void settingsReady().then(check, freeRoom);
}
