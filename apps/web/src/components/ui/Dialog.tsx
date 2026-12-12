import { type ReactNode, useEffect, useId, useRef } from 'react';

export interface DialogProps {
  open: boolean;
  /** The user closed it: Escape, a click outside, or a button inside that calls it. */
  onClose: () => void;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  /** The buttons at the bottom, e.g. Cancel and Confirm. */
  actions?: ReactNode;
}

/**
 * A modal dialog on the native `<dialog>` element. `showModal()` gives us what a hand-written
 * one has to fake: the rest of the page becomes inert (Tab and screen readers stay inside, clicks
 * don't reach it), Escape closes it, it sits above everything (top layer, no z-index), and focus
 * moves into it. Tab can still leave for the browser's own UI — that is intended, a dialog must
 * not lock the keyboard inside the page. Our code: open/close from the `open` prop, return the
 * focus, close on a click outside.
 */
export function Dialog({ open, onClose, title, description, children, actions }: DialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  // Read inside the native `close` event: whether the user closed it, or we did (prop change).
  const openRef = useRef(open);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    openRef.current = open;
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) {
      return undefined;
    }
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.showModal();
    return () => {
      // We close it: the `close` event that follows is not the user's doing.
      openRef.current = false;
      if (dialog.open) {
        dialog.close();
      }
      // Browsers return the focus from a modal dialog too, but not if it closed by unmounting;
      // either way the keyboard user continues where they opened it.
      if (opener?.isConnected) {
        opener.focus();
      }
    };
  }, [open]);

  return (
    // The click handler below closes on a backdrop click — mouse only by design: Escape is the
    // keyboard way out, built into the element.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={description === undefined ? undefined : descriptionId}
      // Fires for Escape and for `close()`: report only what the user did, not our own closing.
      onClose={() => {
        if (openRef.current) {
          onCloseRef.current();
        }
      }}
      // The backdrop belongs to the <dialog> element; its content sits in the inner <div>.
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          event.currentTarget.close();
        }
      }}
      // `::backdrop` doesn't inherit custom properties in every browser — plain black, not a token.
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-card border border-border bg-surface p-0 text-fg shadow-xl backdrop:bg-black/50"
    >
      <div className="flex flex-col gap-4 p-6">
        <h2 id={titleId} className="text-lg font-semibold">
          {title}
        </h2>
        {description !== undefined && (
          <div id={descriptionId} className="text-sm text-fg-muted">
            {description}
          </div>
        )}
        {children}
        {actions !== undefined && <div className="flex flex-wrap justify-end gap-2">{actions}</div>}
      </div>
    </dialog>
  );
}
