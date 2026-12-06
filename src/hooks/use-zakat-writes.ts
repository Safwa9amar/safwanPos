"use client";

import { useMemo } from "react";

import { addPayment, deleteAssessment, deletePayment, saveAssessment, saveZakatSettings } from "@/app/zakat/actions";
import { useQueueApiCall } from "@/hooks/use-queue-api-call";
import type { AssessmentInput, PaymentInput, ZakatOverview, ZakatPayment, ZakatSettings } from "@/lib/blink/types/zakat";
import { newTempId } from "@/lib/offline/api-call";
import { zakatAssessmentCall, zakatDeleteAssessmentCall, zakatDeletePaymentCall, zakatPaymentCall, zakatSettingsCall } from "@/lib/offline/reports-calls";

/**
 * The zakat writes, online or offline: online it is today's server action, offline (or when Blink cannot be reached) the same
 * call is saved on this PC and sent later, and the saved overview shows the change at once. Each resolves to the call's result
 * (`done` | `queued` | `failed` + `error`).
 */
export function useZakatWrites() {
  const queueApiCall = useQueueApiCall();
  return useMemo(
    () => ({
      saveSettings: (settings: Partial<ZakatSettings>) => queueApiCall({ ...zakatSettingsCall(settings), direct: () => saveZakatSettings(settings) }),
      saveAssessment: (input: AssessmentInput, data: Pick<ZakatOverview, "defaults" | "assessments">) =>
        queueApiCall({ ...zakatAssessmentCall(input, data, newTempId(), new Date().toISOString()), direct: () => saveAssessment(input) }),
      deleteAssessment: (id: string) => queueApiCall({ ...zakatDeleteAssessmentCall(id), direct: () => deleteAssessment(id) }),
      addPayment: (input: PaymentInput, data: Pick<ZakatOverview, "assessments">) =>
        queueApiCall({ ...zakatPaymentCall(input, data, newTempId(), new Date().toISOString()), direct: () => addPayment(input) }),
      deletePayment: (payment: Pick<ZakatPayment, "id" | "assessment_id" | "amount">, data: Pick<ZakatOverview, "assessments">) =>
        queueApiCall({ ...zakatDeletePaymentCall(payment, data), direct: () => deletePayment(payment.id) }),
    }),
    [queueApiCall]
  );
}
