"use client";

import { useCallback, useRef, useState } from "react";

/** Undefined means uncontrolled. Null is a valid controlled value. */
export function useControllableState<T>(
  controlled: T | undefined,
  initial: T,
  onChange?: (value: T) => void,
): [T, (value: T) => void, () => void] {
  const [internal, setInternal] = useState(initial);
  const initialValue = useRef(initial);
  const isControlled = controlled !== undefined;
  const value = isControlled ? controlled : internal;

  const change = useCallback(
    (next: T) => {
      if (Object.is(value, next)) return;
      if (!isControlled) setInternal(next);
      onChange?.(next);
    },
    [isControlled, onChange, value],
  );

  const reset = useCallback(() => {
    if (!isControlled) setInternal(initialValue.current);
  }, [isControlled]);
  return [value, change, reset];
}
