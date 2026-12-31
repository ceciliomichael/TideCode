// Modal order follows actual showModal calls, not document order.
const modals: HTMLDialogElement[] = [];
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

export function registerModal(dialog: HTMLDialogElement) {
  const index = modals.indexOf(dialog);
  if (index !== -1) modals.splice(index, 1);
  modals.push(dialog);
  notify();
  return () => {
    const index = modals.indexOf(dialog);
    if (index !== -1) {
      modals.splice(index, 1);
      notify();
    }
  };
}

export function getActiveModal() {
  return modals.at(-1) ?? null;
}

export function subscribeModal(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
