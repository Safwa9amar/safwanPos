"use client";

import type { InputHTMLAttributes } from "react";
import type { UseFormReturn } from "react-hook-form";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useTranslation } from "@/hooks/use-translation";
import type { WizardText } from "@/lib/blink/types/stores";

type Tx = (k: string, o?: Record<string, unknown>) => string;

export type WizardForm = UseFormReturn<WizardText>;

/** A labelled text input / textarea bound to the wizard form, with its translated error. */
export function Field({
  form,
  name,
  label,
  placeholder,
  multiline,
  ltr,
  ...rest
}: {
  form: WizardForm;
  name: keyof WizardText;
  label: string;
  placeholder?: string;
  multiline?: boolean;
  /** Numbers, emails and URLs read left-to-right even in Arabic. */
  ltr?: boolean;
} & Pick<InputHTMLAttributes<HTMLInputElement>, "type" | "inputMode" | "autoComplete" | "maxLength">) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  const id = `wiz-${name}`;
  const code = form.formState.errors[name]?.message;
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {multiline ? (
        <Textarea id={id} rows={3} placeholder={placeholder} aria-invalid={!!code} aria-describedby={code ? `${id}-err` : undefined} {...form.register(name)} />
      ) : (
        <Input
          id={id}
          placeholder={placeholder}
          dir={ltr ? "ltr" : undefined}
          className={ltr ? "text-start" : undefined}
          aria-invalid={!!code}
          aria-describedby={code ? `${id}-err` : undefined}
          {...rest}
          {...form.register(name)}
        />
      )}
      {code && (
        <p id={`${id}-err`} className="text-sm text-destructive" role="alert">
          {tx(`stores.wizard.errors.${code}`)}
        </p>
      )}
    </div>
  );
}
