/**
 * Small per-browser conveniences (the folded menu, the company picked in the menu). Never app data: a private
 * window or blocked storage simply falls back to the default.
 */
export function readPref(store: "local" | "session", key: string): string | null {
  try {
    return (store === "local" ? window.localStorage : window.sessionStorage).getItem(key);
  } catch {
    return null;
  }
}

export function writePref(store: "local" | "session", key: string, value: string | null): void {
  try {
    const s = store === "local" ? window.localStorage : window.sessionStorage;
    if (value === null) s.removeItem(key);
    else s.setItem(key, value);
  } catch {
    /* storage blocked: the choice lasts until the page reloads */
  }
}
