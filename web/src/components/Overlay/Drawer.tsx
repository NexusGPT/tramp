import { useId, type ReactNode } from "react";
import { Avatar } from "../Avatar/Avatar";
import { IconButton } from "../Button/Button";
import { useModal } from "./useModal";
import "./Overlay.css";

export interface DrawerProps {
  open: boolean;
  /** Called on Escape, on a click on the darkened page, and by the close button. */
  onClose: () => void;
  title: string;
  /** Facts under the title, as one grey line: "Bill DT-2026-118 · Aurore · Due 12 Dec". */
  subtitle?: ReactNode;
  initials?: string;
  /** m = 448 px (a form, a view editor); wide = 960 px (a bill beside its document). */
  width?: "m" | "wide";
  children?: ReactNode;
  /** The foot: Close at the left, the decision at the right (Reject, then the one primary). */
  footer?: ReactNode;
}

/** A panel that slides in at the right, over the darkened, blurred page (look-ramp.css .scrim2, .drawer). */
export function Drawer({ open, onClose, title, subtitle, initials, width = "m", children, footer }: DrawerProps) {
  const { ref, onBackdropClick } = useModal(open, onClose);
  const titleId = useId();
  return (
    <dialog ref={ref} className="tk-drawer" data-width={width} aria-labelledby={titleId} onClick={onBackdropClick}>
      {open && (
        <div className="tk-drawer-box">
          <div className="tk-drawer-head">
            <div className="tk-drawer-titles">
              {initials && <Avatar initials={initials} size="l" />}
              <div className="tk-drawer-text">
                <h2 id={titleId} className="tk-overlay-title">
                  {title}
                </h2>
                {subtitle && <p className="tk-overlay-desc">{subtitle}</p>}
              </div>
            </div>
            <IconButton icon="x" variant="plain" label="Close" onClick={onClose} />
          </div>
          <div className="tk-drawer-body">{children}</div>
          {footer && <div className="tk-drawer-foot">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}
