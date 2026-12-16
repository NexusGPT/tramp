import { useCallback, useEffect, useState } from "react";
import { readPref, writePref } from "../app/local-pref";

const KEY = "tramp.menu.folded";
/** Below this width the menu always shows folded, so the page keeps its room (ux-canon mobile floor). */
const NARROW = "(max-width: 760px)";

function narrowNow(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(NARROW).matches;
}

/** The side menu is open or folded to its icons; the choice is kept in this browser. */
export function useFold(): [boolean, (folded: boolean) => void] {
  const [chosen, setChosen] = useState(() => readPref("local", KEY) === "1");
  const [narrow, setNarrow] = useState(narrowNow);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(NARROW);
    const on = () => setNarrow(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);

  const set = useCallback((next: boolean) => {
    setChosen(next);
    writePref("local", KEY, next ? "1" : null);
  }, []);
  return [chosen || narrow, set];
}
