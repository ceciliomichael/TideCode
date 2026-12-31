"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useControllableState } from "../../utilities/useControllableState";
import {
  defaultFindOptions,
  replacementText,
  replaceMatches,
  searchText,
  type FindOptions,
  type TextMatch,
} from "./searchText";

export interface UseFindReplaceProps {
  text?: string;
  defaultText?: string;
  onTextChange?: (text: string) => void;
  query?: string;
  defaultQuery?: string;
  onQueryChange?: (query: string) => void;
  replacement?: string;
  defaultReplacement?: string;
  onReplacementChange?: (replacement: string) => void;
  options?: FindOptions;
  defaultOptions?: Partial<FindOptions>;
  onOptionsChange?: (options: FindOptions) => void;
  onMatchChange?: (match: TextMatch | null, index: number) => void;
  enabledOptions?: readonly (keyof FindOptions)[];
  disabled?: boolean;
  readOnly?: boolean;
}

export function useFindReplace({
  text: controlledText,
  defaultText = "",
  onTextChange,
  query: controlledQuery,
  defaultQuery = "",
  onQueryChange,
  replacement: controlledReplacement,
  defaultReplacement = "",
  onReplacementChange,
  options: controlledOptions,
  defaultOptions,
  onOptionsChange,
  onMatchChange,
  enabledOptions,
  disabled = false,
  readOnly = false,
}: UseFindReplaceProps = {}) {
  const [text, setText] = useControllableState(
    controlledText,
    defaultText,
    onTextChange,
  );
  const [query, changeQuery] = useControllableState(
    controlledQuery,
    defaultQuery,
    onQueryChange,
  );
  const [replacement, setReplacement] = useControllableState(
    controlledReplacement,
    defaultReplacement,
    onReplacementChange,
  );
  const [storedOptions, changeOptions] = useControllableState(
    controlledOptions,
    { ...defaultFindOptions, ...defaultOptions },
    onOptionsChange,
  );
  const options = useMemo(() => {
    if (!enabledOptions) return storedOptions;
    return {
      matchCase:
        enabledOptions.includes("matchCase") && storedOptions.matchCase,
      wholeWord:
        enabledOptions.includes("wholeWord") && storedOptions.wholeWord,
      regex: enabledOptions.includes("regex") && storedOptions.regex,
      preserveCase:
        enabledOptions.includes("preserveCase") && storedOptions.preserveCase,
    };
  }, [storedOptions, enabledOptions]);
  const result = useMemo(
    () => searchText(text, query, options),
    [text, query, options.matchCase, options.wholeWord, options.regex],
  );
  const [selection, setSelection] = useState<{
    result: typeof result;
    index: number;
  } | null>(null);
  const pending = useRef<{ text: string; offset: number } | null>(null);
  const { matches, error } = result;
  let index = matches.length ? 0 : -1;
  if (matches.length && selection?.result === result) {
    index = Math.min(selection.index, matches.length - 1);
  } else if (matches.length && pending.current?.text === text) {
    const next = matches.findIndex(
      (match) => match.start >= pending.current!.offset,
    );
    index = next < 0 ? 0 : next;
  }
  const current = matches[index] ?? null;
  const callback = useRef(onMatchChange);
  useEffect(() => {
    callback.current = onMatchChange;
  }, [onMatchChange]);
  useEffect(() => {
    callback.current?.(current, index);
  }, [current, index]);
  const canReplace =
    !disabled &&
    !readOnly &&
    (controlledText === undefined || !!onTextChange) &&
    index >= 0;
  function select(next: number) {
    if (disabled || !matches.length) return;
    pending.current = null;
    setSelection({ result, index: (next + matches.length) % matches.length });
  }
  function setQuery(value: string) {
    pending.current = null;
    setSelection(null);
    changeQuery(value);
  }
  function setOption(key: keyof FindOptions, value: boolean) {
    pending.current = null;
    if (key !== "preserveCase") setSelection(null);
    changeOptions({ ...storedOptions, [key]: value });
  }
  function replaceCurrent() {
    if (!canReplace || !current) return;
    const inserted = replacementText(text, current, replacement, options);
    const next =
      text.slice(0, current.start) + inserted + text.slice(current.end);
    if (next === text) {
      select(index + 1);
      return;
    }
    pending.current = {
      text: next,
      offset:
        current.start +
        inserted.length +
        (current.start === current.end ? 1 : 0),
    };
    setSelection(null);
    setText(next);
  }
  function replaceAll() {
    if (!canReplace) return;
    pending.current = null;
    setSelection(null);
    setText(replaceMatches(text, matches, replacement, options));
  }
  return {
    text,
    setText,
    query,
    setQuery,
    replacement,
    setReplacement,
    options,
    setOption,
    matches,
    error,
    index,
    current,
    canReplace,
    previous: () => select(index - 1),
    next: () => select(index + 1),
    replaceCurrent,
    replaceAll,
  };
}
