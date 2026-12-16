import { Bell, Search } from "lucide-react";

/**
 * The bar above every page (drawing: `.bar2`): the search field and the notifications button.
 * Neither has its area built yet (no spec part owns the global search or the notification list), so both are
 * drawn as in the picked look and marked unavailable; the lead's handoff names the gap.
 */
export function TopBar() {
  return (
    <header className="fr-bar">
      <div className="fr-find" role="search" aria-disabled="true" title="Search is not built yet">
        <Search className="fr-i" size={20} strokeWidth={1.8} aria-hidden="true" />
        <span>Search payments, bills and suppliers</span>
        <kbd>⌘K</kbd>
      </div>
      <div className="fr-util">
        <button type="button" className="fr-rb" aria-label="Notifications" aria-disabled="true" title="Notifications are not built yet">
          <Bell className="fr-i" size={20} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}
