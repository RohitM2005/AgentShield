import { useLayoutEffect, useRef } from 'react';

type Dialog = { overlay: HTMLElement; panel: HTMLElement };
const stack: Dialog[] = [];
const originalInert = new Map<HTMLElement, boolean>();

function updateBackground() {
  const active = stack.at(-1);
  for (const [element, inert] of originalInert) element.inert = inert;
  if (!active) {
    originalInert.clear();
    return;
  }
  for (const child of document.body.children) {
    if (!(child instanceof HTMLElement) || child === active.overlay) continue;
    if (!originalInert.has(child)) originalInert.set(child, child.inert);
    child.inert = true;
  }
}

const selector = 'a[href], button, input, select, textarea, [tabindex], [contenteditable="true"]';
const visible = (element: HTMLElement) =>
  element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden';
const available = (element: HTMLElement) =>
  element.isConnected && !element.matches(':disabled') && !element.closest('[inert]') && visible(element);
const tabStops = (panel: HTMLElement) =>
  Array.from(panel.querySelectorAll<HTMLElement>(selector)).filter(element => element.tabIndex >= 0 && available(element));

function focusFirst(panel: HTMLElement) {
  const stops = tabStops(panel);
  (stops.find(element => element.hasAttribute('data-dialog-initial')) ?? stops[0] ?? panel).focus();
}

function restoreFocus(trigger: HTMLElement | null) {
  if (trigger && available(trigger)) {
    trigger.focus();
    return;
  }
  const active = stack.at(-1);
  if (active) return focusFirst(active.panel);
  const fallback = document.querySelector<HTMLElement>('main') ?? document.body;
  const original = fallback.getAttribute('tabindex');
  fallback.setAttribute('tabindex', '-1');
  fallback.focus();
  const restoreTabIndex = () => {
    if (fallback.getAttribute('tabindex') !== '-1') return;
    if (original === null) fallback.removeAttribute('tabindex');
    else fallback.setAttribute('tabindex', original);
  };
  if (document.activeElement === fallback) {
    fallback.addEventListener('blur', restoreTabIndex, { once: true });
  } else {
    restoreTabIndex();
  }
}

/** The overlay is portaled directly into body, separate from the inert application root. */
export function useDialogFocus(open: boolean, onClose: () => void) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useLayoutEffect(() => { close.current = onClose; }, [onClose]);

  useLayoutEffect(() => {
    const overlay = overlayRef.current;
    const panel = overlay?.querySelector<HTMLElement>('[data-dialog-panel]');
    if (!open || !overlay || !panel) return;
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = { overlay, panel };
    stack.push(dialog);
    updateBackground();
    focusFirst(panel);

    function handleKey(event: KeyboardEvent) {
      if (stack.at(-1) !== dialog) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        close.current();
      }
      if (event.key !== 'Tab') return;
      const stops = tabStops(dialog.panel);
      const current = stops.indexOf(document.activeElement as HTMLElement);
      const boundary = event.shiftKey ? 0 : stops.length - 1;
      if (current === -1 || current === boundary) {
        event.preventDefault();
        (event.shiftKey ? stops.at(-1) ?? dialog.panel : stops[0] ?? dialog.panel).focus();
      }
    }

    function containFocus(event: FocusEvent) {
      if (stack.at(-1) === dialog && event.target instanceof Node && !dialog.panel.contains(event.target)) {
        focusFirst(dialog.panel);
      }
    }

    document.addEventListener('keydown', handleKey, true);
    document.addEventListener('focusin', containFocus, true);
    return () => {
      document.removeEventListener('keydown', handleKey, true);
      document.removeEventListener('focusin', containFocus, true);
      const wasActive = stack.at(-1) === dialog;
      stack.splice(stack.indexOf(dialog), 1);
      updateBackground();
      if (wasActive) restoreFocus(trigger);
    };
  }, [open]);

  return overlayRef;
}
