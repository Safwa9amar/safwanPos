"use server";

import { blinkFetch } from "@/lib/blink/client";
import { codeOf } from "@/lib/blink/error-code";
import { getSession } from "@/lib/blink/session";

export type ReminderSmsLang = "ar" | "fr" | "en";

/**
 * `POST /pos/customers/{id}/remind-sms`: Blink sends the reminder as a real SMS (the server writes the text and
 * marks the customer as reminded). Needs the internet; the codes the server answers with are shown by the menu.
 */
export async function sendReminderSms(customerId: string, lang: ReminderSmsLang): Promise<{ success: true; lastRemindedAt: string } | { success: false; code: string }> {
  const session = await getSession();
  if (!session) return { success: false, code: "forbidden" };
  try {
    const res = await blinkFetch<{ success: boolean; last_reminded_at: string }>(`/pos/customers/${encodeURIComponent(customerId)}/remind-sms`, { method: "POST", body: { lang } });
    return { success: true, lastRemindedAt: res.last_reminded_at };
  } catch (error) {
    return { success: false, code: codeOf(error) ?? "sms_failed" };
  }
}
