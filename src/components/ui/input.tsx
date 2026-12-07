import * as React from "react"

import { cn } from "@/lib/utils"

// Numbers, phones, e-mail/URLs, dates and times are written left-to-right even
// in Arabic, so these types render LTR. Numeric/phone values hug the end edge
// in RTL; callers can still pass `dir` / `className` to override.
const LTR_TYPES = new Set(["number", "tel", "email", "url", "date", "time", "datetime-local"])
const END_ALIGNED_TYPES = new Set(["number", "tel"])

const isWholeStep = (step: React.ComponentProps<"input">["step"]) => step !== undefined && step !== "any" && Number(step) >= 1 && Number.isInteger(Number(step))

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, dir, inputMode, step, ...props }, ref) => {
    const ltr = type !== undefined && LTR_TYPES.has(type)
    return (
      <input
        type={type}
        step={step}
        // A number field brings up the phone's number keyboard (and is what the on-screen pad looks for): whole numbers get the digits-only one.
        inputMode={inputMode ?? (type === "number" ? (isWholeStep(step) ? "numeric" : "decimal") : undefined)}
        dir={dir ?? (ltr ? "ltr" : undefined)}
        className={cn(
          "field-focus field-shake flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-base ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
          type !== undefined && END_ALIGNED_TYPES.has(type) && "rtl:text-end",
          className
        )}
        ref={ref}
        {...props}
      />
    )
  }
)
Input.displayName = "Input"

export { Input }
