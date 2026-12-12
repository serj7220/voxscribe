/**
 * jsdom has no `<dialog>` methods. This stand-in covers what our code relies on — the `open`
 * attribute and the `close` event — and nothing of the browser's own part (inert page, top
 * layer, Escape, initial focus): that is checked in a real browser.
 */
export function installDialogStub(): void {
  const proto = HTMLDialogElement.prototype;
  if (typeof proto.showModal === 'function') {
    return;
  }
  function open(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  }
  proto.show = open;
  proto.showModal = open;
  proto.close = function close(this: HTMLDialogElement) {
    if (!this.hasAttribute('open')) {
      return;
    }
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
}
