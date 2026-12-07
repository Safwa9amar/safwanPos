"use client";

import { useEffect, useRef } from "react";

/** Runs `onChange(previous, next)` after `value` changes (never on mount), without re-subscribing when the callback changes. */
export function useValueChange<T>(value: T, onChange: (previous: T, next: T) => void): void {
  const last = useRef(value);
  const callback = useRef(onChange);
  useEffect(() => {
    callback.current = onChange;
  });
  useEffect(() => {
    if (Object.is(last.current, value)) return;
    const previous = last.current;
    last.current = value;
    callback.current(previous, value);
  }, [value]);
}
