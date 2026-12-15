// Loopfolio B01: the modal primitive. It uses the browser's own <dialog>, so the page behind is inert, focus stays inside,
// Escape closes only the top dialog, and focus goes back to the control that opened it.
// Escape, the backdrop and the close button all ask the owner to close; the owner decides how (here: browser Back).
import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';

export function Dialog({ open, labelledBy, onClose, className, children }:
  { open: boolean; labelledBy: string; onClose: () => void; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog ref={ref} className={className} aria-labelledby={labelledBy}
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      {open ? <div className="dialog-body">{children}</div> : null}
    </dialog>
  );
}
