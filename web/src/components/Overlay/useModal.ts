import { useEffect, useRef, type MouseEvent, type RefObject } from "react";

export interface ModalHandle {
  ref: RefObject<HTMLDialogElement | null>;
  /** Closes on a click on the darkened page around the box (the dialog element itself, not its content). */
  onBackdropClick: (e: MouseEvent<HTMLDialogElement>) => void;
}

/** Keeps a native <dialog> in step with `open`. The browser then darkens and blurs the page behind it,
 *  keeps the keyboard inside it, closes it on Escape (we report that through onClose) and puts the
 *  focus back on the control that opened it. */
export function useModal(open: boolean, onClose: () => void): ModalHandle {
  const ref = useRef<HTMLDialogElement | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const d = ref.current;
    if (!d) return undefined;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
    const onCancel = (e: Event) => {
      e.preventDefault();
      closeRef.current();
    };
    d.addEventListener("cancel", onCancel);
    return () => d.removeEventListener("cancel", onCancel);
  }, [open]);

  const onBackdropClick = (e: MouseEvent<HTMLDialogElement>) => {
    if (e.target === e.currentTarget) closeRef.current();
  };

  return { ref, onBackdropClick };
}
