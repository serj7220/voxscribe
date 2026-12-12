import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { Button } from './Button';
import { Dialog } from './Dialog';

/** A page with a button that opens the dialog, like the real callers. */
function Page({ onClose = () => undefined }: { onClose?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        onClick={() => {
          setOpen(true);
        }}
      >
        Clear history
      </Button>
      <Dialog
        open={open}
        onClose={() => {
          onClose();
          setOpen(false);
        }}
        title="Clear history?"
        description="This removes every saved result from this browser."
        actions={
          <>
            <Button
              onClick={() => {
                setOpen(false);
              }}
            >
              Cancel
            </Button>
            <Button variant="danger">Clear</Button>
          </>
        }
      />
    </>
  );
}

function dialogElement(): HTMLDialogElement {
  const dialog = document.querySelector('dialog');
  if (!dialog) {
    throw new Error('No <dialog> rendered');
  }
  return dialog;
}

function openDialog() {
  const opener = screen.getByRole('button', { name: 'Clear history' });
  opener.focus();
  fireEvent.click(opener);
  return opener;
}

describe('Dialog', () => {
  it('opens as a modal dialog named by its title and described by its text', () => {
    const showModal = vi.spyOn(HTMLDialogElement.prototype, 'showModal');
    render(<Page />);
    expect(showModal).not.toHaveBeenCalled();

    openDialog();

    expect(showModal).toHaveBeenCalledOnce();
    const dialog = screen.getByRole('dialog', { name: 'Clear history?' });
    expect(dialog.getAttribute('aria-describedby')).toBe(
      screen.getByText('This removes every saved result from this browser.').id,
    );
  });

  it('reports a close by the browser (Escape) to the caller', () => {
    const onClose = vi.fn();
    render(<Page onClose={onClose} />);
    openDialog();

    // On Escape the browser closes the dialog itself and fires `close`.
    dialogElement().close();

    expect(onClose).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes on a click on the backdrop, not on its content', () => {
    const onClose = vi.fn();
    render(<Page onClose={onClose} />);
    openDialog();

    fireEvent.click(screen.getByText('Clear history?'));
    expect(onClose).not.toHaveBeenCalled();

    // A click outside the content box lands on the <dialog> element itself.
    fireEvent.click(dialogElement());
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('does not report its own closing when the caller closes it', () => {
    const onClose = vi.fn();
    render(<Page onClose={onClose} />);
    openDialog();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(dialogElement().open).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('gives the focus back to the button that opened it', () => {
    render(<Page />);
    const opener = openDialog();
    screen.getByRole('button', { name: 'Cancel' }).focus();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(document.activeElement).toBe(opener);
  });
});
