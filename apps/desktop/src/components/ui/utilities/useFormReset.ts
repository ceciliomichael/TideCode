"use client";

import { useEffect, type RefObject } from "react";

/** Custom uncontrolled controls reset with their associated native form. */
export function useFormReset(
  ref: RefObject<
    HTMLInputElement | HTMLButtonElement | HTMLTextAreaElement | null
  >,
  reset: () => void,
  formId?: string,
) {
  useEffect(() => {
    const form = ref.current?.form;
    if (!form) return;
    let mounted = true;
    const handleReset = (event: Event) => {
      queueMicrotask(() => {
        if (mounted && !event.defaultPrevented) reset();
      });
    };
    form.addEventListener("reset", handleReset);
    return () => {
      mounted = false;
      form.removeEventListener("reset", handleReset);
    };
  }, [ref, reset, formId]);
}
