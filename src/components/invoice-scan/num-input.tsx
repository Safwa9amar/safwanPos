"use client";

import { useEffect, useState } from "react";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/**
 * Numeric input that keeps what the user is typing ("1.", "0,5") while the
 * parent holds the parsed number (null when empty / invalid).
 */
export function NumInput({
  value,
  onChange,
  className,
  flagged,
  ...props
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  flagged?: boolean;
} & Omit<React.ComponentProps<typeof Input>, "value" | "onChange" | "type">) {
  const [text, setText] = useState(value == null ? "" : String(value));

  useEffect(() => {
    // Follow external changes (a different line, a reset) but not our own typing.
    const parsed = text.trim() === "" ? null : Number(text.replace(",", "."));
    if (parsed !== value && !(Number.isNaN(parsed) && value == null)) {
      setText(value == null ? "" : String(value));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return (
    <Input
      {...props}
      inputMode="decimal"
      dir="ltr"
      value={text}
      onChange={(e) => {
        const raw = e.target.value;
        setText(raw);
        const n = raw.trim() === "" ? null : Number(raw.replace(",", "."));
        onChange(n == null || Number.isNaN(n) ? null : n);
      }}
      className={cn(
        "h-8 text-end tabular-nums",
        flagged && "border-warning bg-warning/10 focus-visible:ring-warning",
        className
      )}
    />
  );
}
