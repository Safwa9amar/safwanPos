"use server";

import { revalidatePath } from "next/cache";

import { BlinkApiError, blinkFetch } from "@/lib/blink/client";
import { apiMessage } from "@/lib/blink/finance";
import { getSession } from "@/lib/blink/session";
import type {
  AssessmentInput,
  PaymentInput,
  ZakatOverview,
  ZakatSettings,
} from "@/lib/blink/types/zakat";

const NOT_SIGNED_IN = "You are not signed in.";
const NOT_ALLOWED = "You are not authorized to perform this action.";

async function guard(): Promise<string | null> {
  const session = await getSession();
  if (!session) return NOT_SIGNED_IN;
  if (session.role !== "ADMIN") return NOT_ALLOWED;
  return null;
}

/** The API's own error code (`network` = Blink was unreachable): lets the offline layer tell an outage from a refusal. */
const codeOf = (error: unknown): string | undefined => (error instanceof BlinkApiError ? error.code : undefined);

export async function getZakat(): Promise<{ data?: ZakatOverview; error?: string; code?: string }> {
  const denied = await guard();
  if (denied) return { error: denied };
  try {
    return { data: await blinkFetch<ZakatOverview>("/pos/zakat") };
  } catch (error) {
    return { error: apiMessage(error, "Failed to load zakat."), code: codeOf(error) };
  }
}

async function mutate(path: string, method: "PUT" | "POST" | "DELETE", body: unknown, fallback: string) {
  const denied = await guard();
  if (denied) return { error: denied };
  try {
    await blinkFetch(path, { method, body });
    revalidatePath("/zakat");
    return { success: true as const };
  } catch (error) {
    return { error: apiMessage(error, fallback), code: codeOf(error) };
  }
}

export async function saveZakatSettings(settings: Partial<ZakatSettings>) {
  return mutate("/pos/zakat/settings", "PUT", settings, "Failed to save settings.");
}

export async function saveAssessment(input: AssessmentInput) {
  return mutate("/pos/zakat/assessments", "POST", input, "Failed to save the calculation.");
}

export async function deleteAssessment(id: string) {
  return mutate(`/pos/zakat/assessments/${encodeURIComponent(id)}`, "DELETE", undefined, "Failed to delete.");
}

export async function addPayment(input: PaymentInput) {
  return mutate("/pos/zakat/payments", "POST", input, "Failed to record the payment.");
}

export async function deletePayment(id: string) {
  return mutate(`/pos/zakat/payments/${encodeURIComponent(id)}`, "DELETE", undefined, "Failed to delete.");
}
