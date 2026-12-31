"use client";

const navigationIntent = Symbol.for("softsurface.focusNavigationIntent");

/** True during the keyboard event that intentionally moves focus, not merely
 * because the last input modality was keyboard. */
export function hasKeyboardFocusIntent() {
  return (
    typeof document !== "undefined" &&
    Boolean(Reflect.get(document, navigationIntent))
  );
}

/**
 * Keep native :focus-visible for target selection, but allow ordinary focus
 * feedback only after keyboard navigation rather than any key press.
 */
if (typeof document !== "undefined") {
  const root = document.documentElement;
  const installed = Symbol.for("softsurface.focusModality");
  if (!Reflect.get(document, installed)) {
    Reflect.set(document, installed, true);
    const pointer = () => {
      Reflect.set(document, navigationIntent, null);
      root.setAttribute("data-ss-input", "pointer");
    };
    const navigationKeys = new Set([
      "Tab",
      "ArrowUp",
      "ArrowDown",
      "ArrowLeft",
      "ArrowRight",
      "Home",
      "End",
      "PageUp",
      "PageDown",
    ]);
    const keyboard = (event: KeyboardEvent) => {
      Reflect.set(document, navigationIntent, null);
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (navigationKeys.has(event.key)) {
        Reflect.set(document, navigationIntent, event.key);
        root.setAttribute("data-ss-input", "keyboard");
      }
    };
    document.addEventListener("pointerdown", pointer, {
      capture: true,
      passive: true,
    });
    document.addEventListener("wheel", pointer, {
      capture: true,
      passive: true,
    });
    document.addEventListener("keydown", keyboard, true);
    document.addEventListener(
      "keyup",
      (event) => {
        if (Reflect.get(document, navigationIntent) === event.key) {
          Reflect.set(document, navigationIntent, null);
        }
      },
      true,
    );
    window.addEventListener("blur", () => {
      Reflect.set(document, navigationIntent, null);
    });
  }
}

// A standalone server-rendered FileTree can load the same client policy
// without adding a DOM wrapper or changing its public ref target.
export function FocusModality() {
  return null;
}
