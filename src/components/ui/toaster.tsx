"use client"

import { useLanguage } from "@/context/language-context"
import { useTranslation } from "@/hooks/use-translation"
import { useToast } from "@/hooks/use-toast"
import { translateDenied } from "@/lib/permission-errors"
import {
  Toast,
  ToastClose,
  ToastDescription,
  ToastProvider,
  ToastTitle,
  ToastViewport,
} from "@/components/ui/toast"

export function Toaster() {
  const { toasts } = useToast()
  const { dir } = useLanguage()
  const { t } = useTranslation()
  const say = (node: React.ReactNode) => (typeof node === "string" ? translateDenied(node, t as unknown as (k: string, o?: Record<string, unknown>) => string) ?? node : node)

  return (
    <ToastProvider swipeDirection={dir === "rtl" ? "left" : "right"}>
      {toasts.map(function ({ id, title, description, action, ...props }) {
        return (
          <Toast key={id} {...props}>
            <div className="grid gap-1">
              {title && <ToastTitle>{say(title)}</ToastTitle>}
              {description && (
                <ToastDescription>{say(description)}</ToastDescription>
              )}
            </div>
            {action}
            <ToastClose />
          </Toast>
        )
      })}
      <ToastViewport />
    </ToastProvider>
  )
}
