import { isTempId, opRef, type QueueApiCallInput } from "@/lib/offline/api-call";
import { AI_HISTORY_KEY, STRATEGY_CHAT_KEY, STRATEGY_KEY, ZAKAT_KEY } from "@/lib/offline/reports-keys";
import type { AssessmentInput, PaymentInput, ZakatAssessment, ZakatOverview, ZakatPayment, ZakatSettings } from "@/lib/blink/types/zakat";
import { computeZakat, rateFor } from "@/lib/zakat";
import { roundMoney } from "@/lib/money";
import type { Suggestion } from "@/lib/strategy";

/**
 * The queued writes of the reports area, as pure builders: `{ method, path, body, label, optimistic, ... }` exactly as the
 * server actions send them today. The page adds `direct` (its server action). Snapshot shapes:
 *   reports.ai.history     { id, title, content, createdAt }[]
 *   reports.zakat          ZakatOverview
 *   reports.strategy       StrategyData
 *   reports.strategy.chat  { messages: AiMessage[] }
 */
type Call = Pick<QueueApiCallInput, "method" | "path" | "body" | "label" | "optimistic" | "invalidates" | "minRole" | "tempIds" | "opId">;

/** The op id of a call that creates a record shown under `tmp_<uuid>`: it IS that uuid, so a later call can name the record's real id before it exists. */
export const opIdOfTmp = (tmpId: string): string => tmpId.replace(/^tmp_/, "");

/**
 * An id as a later call sends it: the real id, or, for a record this till made and Blink has not answered yet (`tmp_…`), the token
 * `{{op:<creating op>:<field>}}` the server swaps for the real id (and that makes the call wait for its creator).
 * Without it the server would get the temp id and refuse for good, and Try again could never work.
 */
export const idRef = (id: string, field: string): string => (isTempId(id) ? opRef(opIdOfTmp(id), field) : id);

// ─── /reports/ai-history ───

/** `DELETE /pos/reports/history/:id`. */
export const deleteReportCall = (id: string): Call => ({
  method: "DELETE",
  path: `/pos/reports/history/${id}`,
  label: { key: "reports.sync.delete_report" },
  optimistic: [{ key: AI_HISTORY_KEY, op: "remove", id }],
  invalidates: [],
  minRole: "perm:reports",
});

// ─── /zakat ───

const zpath = (kind: "assessments" | "payments", id: string) => `/pos/zakat/${kind}/${isTempId(id) ? idRef(id, kind === "assessments" ? "assessment.id" : "payment.id") : encodeURIComponent(id)}`;

/** `PUT /pos/zakat/settings` with the partial settings the dialog / the date card send. */
export const zakatSettingsCall = (settings: Partial<ZakatSettings>): Call => ({
  method: "PUT",
  path: "/pos/zakat/settings",
  body: settings,
  label: { key: "reports.sync.zakat_settings" },
  optimistic: [{ key: ZAKAT_KEY, at: "settings", op: "merge", fields: { ...settings } }],
  invalidates: [ZAKAT_KEY],
  minRole: "perm:all:reports,see_costs",
});

/** The assessment row the server would build (same maths as blink-server: `computeZakat` mirrors it). The refetch replaces it. */
export function localAssessment(input: AssessmentInput, data: Pick<ZakatOverview, "defaults" | "assessments">, id: string, now: string): ZakatAssessment {
  const calc = computeZakat({
    inventory: input.inventory_value,
    cash: input.cash,
    wallet: input.wallet,
    receivables: input.receivables,
    otherAssets: input.other_assets,
    debts: input.debts,
    goldPrice: input.gold_price,
    nisabGrams: data.defaults.nisab_grams,
    rate: rateFor(input.calendar, data.defaults.rates),
  });
  const existing = data.assessments.find((a) => a.hawl_date === input.hawl_date);
  return {
    id: existing?.id ?? id,
    hawl_date: input.hawl_date,
    calendar: input.calendar,
    valuation: input.valuation,
    inventory_value: input.inventory_value,
    cash: input.cash,
    wallet: input.wallet,
    receivables: input.receivables,
    other_assets: input.other_assets,
    debts: input.debts,
    gold_price: input.gold_price,
    nisab: calc.nisab,
    zakatable_assets: calc.zakatable,
    net_wealth: calc.net,
    rate: rateFor(input.calendar, data.defaults.rates),
    zakat_due: calc.due,
    paid: existing?.paid ?? 0,
    note: input.note ?? null,
    created_at: existing?.created_at ?? now,
    updated_at: now,
  };
}

/** `POST /pos/zakat/assessments` (the server keeps one per zakat date: saving again replaces it). `tmpId` is used when it is a new year. */
export function zakatAssessmentCall(input: AssessmentInput, data: Pick<ZakatOverview, "defaults" | "assessments">, tmpId: string, now: string): Call {
  const row = localAssessment(input, data, tmpId, now);
  const exists = data.assessments.some((a) => a.hawl_date === input.hawl_date);
  return {
    method: "POST",
    path: "/pos/zakat/assessments",
    body: input,
    label: { key: "reports.sync.zakat_assessment", params: { date: input.hawl_date } },
    optimistic: [exists ? { key: ZAKAT_KEY, at: "assessments", op: "update", id: row.id, fields: { ...row } } : { key: ZAKAT_KEY, at: "assessments", op: "append", row: { ...row } }],
    invalidates: [ZAKAT_KEY],
    tempIds: exists ? undefined : { [tmpId]: "assessment.id" },
    ...(exists ? {} : { opId: opIdOfTmp(tmpId) }),
    minRole: "perm:all:reports,see_costs",
  };
}

/** `DELETE /pos/zakat/assessments/:id`. */
export const zakatDeleteAssessmentCall = (id: string): Call => ({
  method: "DELETE",
  path: zpath("assessments", id),
  label: { key: "reports.sync.zakat_delete_year" },
  optimistic: [{ key: ZAKAT_KEY, at: "assessments", op: "remove", id }],
  invalidates: [ZAKAT_KEY],
  minRole: "perm:all:reports,see_costs",
});

/** `POST /pos/zakat/payments`. When it names a year, that year's `paid` goes up (the server sums its payments). */
export function zakatPaymentCall(input: PaymentInput, data: Pick<ZakatOverview, "assessments">, tmpId: string, now: string): Call {
  const row: ZakatPayment = {
    id: tmpId,
    assessment_id: input.assessment_id ?? null,
    amount: input.amount,
    paid_at: input.paid_at,
    channel: input.channel,
    recipient: input.recipient ?? null,
    note: input.note ?? null,
    created_at: now,
  };
  const year = input.assessment_id ? data.assessments.find((a) => a.id === input.assessment_id) : undefined;
  return {
    method: "POST",
    path: "/pos/zakat/payments",
    // The year it is for may itself still be waiting (made offline): name it by its creating call, not by its temporary id.
    body: input.assessment_id ? { ...input, assessment_id: idRef(input.assessment_id, "assessment.id") } : input,
    label: { key: "reports.sync.zakat_payment", params: { amount: roundMoney(input.amount) } },
    optimistic: [
      { key: ZAKAT_KEY, at: "payments", op: "append", row: { ...row } },
      ...(year ? [{ key: ZAKAT_KEY, at: "assessments", op: "update" as const, id: year.id, fields: { paid: roundMoney(year.paid + input.amount) } }] : []),
    ],
    invalidates: [ZAKAT_KEY],
    tempIds: { [tmpId]: "payment.id" },
    opId: opIdOfTmp(tmpId),
    minRole: "perm:all:reports,see_costs",
  };
}

/** `DELETE /pos/zakat/payments/:id`; the year it was given for loses that amount from `paid`. */
export function zakatDeletePaymentCall(payment: Pick<ZakatPayment, "id" | "assessment_id" | "amount">, data: Pick<ZakatOverview, "assessments">): Call {
  const year = payment.assessment_id ? data.assessments.find((a) => a.id === payment.assessment_id) : undefined;
  return {
    method: "DELETE",
    path: zpath("payments", payment.id),
    label: { key: "reports.sync.zakat_delete_payment" },
    optimistic: [
      { key: ZAKAT_KEY, at: "payments", op: "remove", id: payment.id },
      ...(year ? [{ key: ZAKAT_KEY, at: "assessments", op: "update" as const, id: year.id, fields: { paid: Math.max(0, roundMoney(year.paid - payment.amount)) } }] : []),
    ],
    invalidates: [ZAKAT_KEY],
    minRole: "perm:all:reports,see_costs",
  };
}

// ─── /strategy (the `/merchant/...` paths the server's api.call allow-list must accept) ───

/**
 * `PATCH /merchant/suggestions/:id` `{ status }`. `messageId` = the chat message carrying the suggestion (its copy in the
 * saved conversation is patched too).
 */
export function suggestionStatusCall(suggestion: Suggestion, status: Suggestion["status"], messageId?: string): Call {
  const next = { ...suggestion, status };
  return {
    method: "PATCH",
    path: `/merchant/suggestions/${encodeURIComponent(suggestion.id)}`,
    body: { status },
    label: { key: status === "applied" ? "reports.sync.suggestion_applied" : status === "dismissed" ? "reports.sync.suggestion_dismissed" : "reports.sync.suggestion_reset" },
    optimistic: [
      { key: STRATEGY_KEY, at: "suggestions", op: "update", id: suggestion.id, fields: { status } },
      ...(messageId ? [{ key: STRATEGY_CHAT_KEY, at: "messages", op: "update" as const, id: messageId, fields: { suggestion: next } }] : []),
    ],
    invalidates: [],
    minRole: "perm:all:reports,see_costs",
  };
}

/** `PATCH /merchant/stores/:storeId` `{ weekly_goal }` (the whole number the action sends). */
export function weeklyGoalCall(storeId: string, goal: number): Call {
  const rounded = Math.round(goal);
  return {
    method: "PATCH",
    path: `/merchant/stores/${storeId}`,
    body: { weekly_goal: rounded },
    label: { key: "reports.sync.weekly_goal", params: { goal: rounded } },
    optimistic: [{ key: STRATEGY_KEY, at: "weekly_goal", op: "merge", fields: { goal: rounded } }],
    // The page used to reload after saving (`router.refresh()`): the progress figures follow the new goal.
    invalidates: [STRATEGY_KEY],
    minRole: "perm:all:reports,see_costs",
  };
}
