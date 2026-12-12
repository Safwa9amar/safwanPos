import { roundMoney } from "@/lib/money";
import { applyMoneyOp, saveFx, type Fx } from "@/lib/offline/effects";
import {
  buildCustomerCreate,
  buildCustomerDelete,
  buildCustomerFields,
  buildCustomerUpdate,
  buildPayment,
  buildVoid,
  buildWriteOff,
  customerDeleteVerdict,
  writeOffVerdict,
} from "@/lib/offline/money-payloads";
import { CustomerSchema, PaymentSchema, VoidPaymentSchema, WriteOffSchema } from "@/lib/offline/money-schemas";
import { enqueue } from "@/lib/offline/outbox";
import type { LocalCustomer } from "@/lib/offline/types";
import { blank, clockOf, isOwnerLike, type WriteCtx } from "@/lib/offline/write-ctx";

/*
 * Every write on the customer screens: saved on this PC and queued in one step (online or offline).
 * The server applies the queued operation with the same code as its online endpoint; what comes back
 * from the next pull replaces the local guess. Result shapes are those of the old server actions.
 * The local effect itself lives in effects.ts (`applyMoneyOp`) so a pull and a refusal can redo / undo it.
 */

/** Queue `kind` and show its effect, in one transaction. `fx` = what the effect (and its undo) needs. */
async function queue(ctx: WriteCtx, kind: string, payload: unknown, fx: Fx = {}) {
  const clock = clockOf(ctx);
  const when = clock();
  const opId = crypto.randomUUID();
  return enqueue(
    ctx.db,
    {
      kind,
      opId,
      staffId: ctx.staffId,
      payload,
      apply: async () => {
        await saveFx(ctx.db, opId, fx);
        await applyMoneyOp(ctx.db, { opId, kind, payload, occurredAt: when.toISOString() });
      },
    },
    () => when
  );
}

/** Create (no `id`) or edit (`id`) a customer. Values as the form's FormData entries. */
export async function upsertCustomer(ctx: WriteCtx, values: Record<string, unknown>) {
  const parsed = CustomerSchema.safeParse(values);
  if (!parsed.success) return { errors: parsed.error.flatten().fieldErrors };
  const { id, ...data } = parsed.data;
  const fields = buildCustomerFields(data);

  const email = fields.email as string | null;
  if (email && (await ctx.db.customers.where("email").equals(email).filter((c) => c.id !== id).count()) > 0) {
    return { errors: { email: [ctx.t("sync.money.err.email_taken")] } };
  }

  if (!id) {
    const built = buildCustomerCreate(crypto.randomUUID(), fields, clockOf(ctx)());
    await queue(ctx, "customer.create", built.payload, { row: built.row as unknown as Record<string, unknown> });
    return { success: true as const, customer: built.row };
  }

  const current = await ctx.db.customers.get(id);
  if (!current) return { message: ctx.t("sync.money.err.not_found") };
  const edit = buildCustomerUpdate(current, fields);
  if (!edit) return { success: true as const, customer: current };
  await queue(ctx, "customer.update", edit.payload);
  return { success: true as const, customer: { ...current, ...edit.payload.changes } as LocalCustomer };
}

/** Same rules as the server: no balance, no sales, no repairs. The server checks again and lists a delete it skips. */
export async function deleteCustomer(ctx: WriteCtx, customerId: string) {
  const c = await ctx.db.customers.get(customerId);
  if (!c) return { success: true as const };
  const history =
    (await ctx.db.customerSales.where("customer_id").equals(customerId).count()) +
    (await ctx.db.customerRepairs.where("customer_id").equals(customerId).count()) +
    (await ctx.db.sales.where("customerId").equals(customerId).count());
  const verdict = customerDeleteVerdict(c.balance, history);
  if (verdict) return { error: ctx.t(`sync.money.err.${verdict}`) };
  const payments = await ctx.db.customerPayments.where("customer_id").equals(customerId).toArray();
  await queue(ctx, "customer.delete", buildCustomerDelete(c), {
    prior: c as unknown as Record<string, unknown>,
    payments: payments as unknown as Record<string, unknown>[],
  });
  return { success: true as const };
}

/** Money received. Allowed above the balance: the customer is then in credit and the server flags it. */
export async function addPayment(ctx: WriteCtx, values: Record<string, unknown>) {
  const parsed = PaymentSchema.safeParse(values);
  if (!parsed.success) return { errors: parsed.error.flatten().fieldErrors };
  const { customerId, notes } = parsed.data;
  if (!(await ctx.db.customers.get(customerId))) return { error: ctx.t("sync.money.err.not_found") };
  const built = buildPayment({ id: crypto.randomUUID(), customerId, userName: ctx.userName, when: clockOf(ctx)(), amount: parsed.data.amount, notes });
  await queue(ctx, "customer.payment", built.payload, { row: built.row as unknown as Record<string, unknown> });
  return { success: true as const };
}

/** Forgives part or all of a debt. Owner, manager, repair. Never more than is owed (the server clamps again). */
export async function writeOffDebt(ctx: WriteCtx, input: { customerId: string; amount: number; reason: string }) {
  if (!isOwnerLike(ctx.role)) return { error: ctx.t("sync.money.err.role_denied") };
  const parsed = WriteOffSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid request." };
  const { customerId, reason } = parsed.data;
  const customer = await ctx.db.customers.get(customerId);
  if (!customer) return { error: ctx.t("sync.money.err.not_found") };
  const verdict = writeOffVerdict(customer.balance, parsed.data.amount);
  if (!verdict.ok) return { error: ctx.t("sync.money.err.amount_exceeds_balance", { balance: verdict.owed.toFixed(2) }) };
  const built = buildWriteOff({ id: crypto.randomUUID(), customerId, userName: ctx.userName, when: clockOf(ctx)(), amount: parsed.data.amount, reason });
  await queue(ctx, "customer.writeoff", built.payload, { row: built.row as unknown as Record<string, unknown> });
  return { success: true as const };
}

/** Cancels a payment or write-off entered by mistake: the amount goes back on the balance, the entry stays, struck through. */
export async function voidPayment(ctx: WriteCtx, input: { paymentId: string; reason: string }) {
  if (!isOwnerLike(ctx.role)) return { error: ctx.t("sync.money.err.role_denied") };
  const parsed = VoidPaymentSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid request." };
  const { paymentId, reason } = parsed.data;
  const payment = await ctx.db.customerPayments.get(paymentId);
  if (!payment) return { error: ctx.t("sync.money.err.not_found") };
  if (payment.voided_at) return { error: ctx.t("sync.money.err.already_voided") };
  const built = buildVoid({ paymentId, amount: roundMoney(payment.amount), reason, userName: ctx.userName, when: clockOf(ctx)() });
  await queue(ctx, "customer.payment.void", built.payload, { userName: ctx.userName });
  return { success: true as const };
}

/** Records that someone has just sent this customer a reminder (the sending itself needs the internet). */
export async function markCustomerReminded(ctx: WriteCtx, customerId: string) {
  if (!(await ctx.db.customers.get(customerId))) return { error: ctx.t("sync.money.err.not_found") };
  await queue(ctx, "customer.remind", { customer_id: customerId });
  return { success: true as const };
}

/** Saves the address and legal ids typed on an invoice back to the customer (only what changed is sent). */
export async function saveCustomerLegalDetails(ctx: WriteCtx, customerId: string, values: { address?: string | null; nif?: string | null; nis?: string | null; rc?: string | null; ai?: string | null }) {
  const current = await ctx.db.customers.get(customerId);
  if (!current) return { error: ctx.t("sync.money.err.not_found") };
  const fields: Record<string, string | null> = {};
  for (const k of ["address", "nif", "nis", "rc", "ai"] as const) if (values[k] !== undefined) fields[k] = blank(values[k]);
  const edit = buildCustomerUpdate(current, fields);
  if (!edit) return { success: true as const };
  await queue(ctx, "customer.update", edit.payload);
  return { success: true as const };
}
