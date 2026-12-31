"use client";

import { useCallback, type Ref, type RefObject } from "react";

/** Keep internal DOM access while forwarding the caller's React 19 ref. */
export function useMergedRef<T>(
  internal: RefObject<T | null>,
  external?: Ref<T>,
) {
  return useCallback(
    (element: T | null) => {
      internal.current = element;
      if (typeof external === "function") {
        const cleanup = external(element);
        return () => {
          internal.current = null;
          if (typeof cleanup === "function") cleanup();
          else external(null);
        };
      }
      if (external) external.current = element;
      return () => {
        internal.current = null;
        if (external) external.current = null;
      };
    },
    [internal, external],
  );
}
