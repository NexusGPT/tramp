import { useId, type ReactNode } from "react";
import { useModal } from "./useModal";
import "./Overlay.css";

export interface DialogProps {
  open: boolean;
  /** Called on Escape, on a click outside the box, and by the dialog's own Cancel. */
  onClose: () => void;
  /** The dialog's name: "Create app", "Copy the secret now". */
  title: string;
  /** One grey sentence under the title. */
  description?: ReactNode;
  children?: ReactNode;
  /** The buttons at the foot, right-aligned: Cancel, then the one primary. */
  actions?: ReactNode;
}

/** A centred box over the darkened, blurred page (rough.css .scrim, .dlg). */
export function Dialog({ open, onClose, title, description, children, actions }: DialogProps) {
  const { ref, onBackdropClick } = useModal(open, onClose);
  const titleId = useId();
  const descId = useId();
  return (
    <dialog
      ref={ref}
      className="tk-dialog"
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onClick={onBackdropClick}
    >
      {open && (
        <div className="tk-dialog-box">
          <div>
            <h2 id={titleId} className="tk-overlay-title">
              {title}
            </h2>
            {description && (
              <p id={descId} className="tk-overlay-desc">
                {description}
              </p>
            )}
          </div>
          {children}
          {actions && <div className="tk-dialog-actions">{actions}</div>}
        </div>
      )}
    </dialog>
  );
}
