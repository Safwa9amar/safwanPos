"use client";

import { useMemo } from "react";
import { Loader2 } from "lucide-react";
import { useForm } from "react-hook-form";

import { updateStore } from "@/app/store/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import type { ApiMerchantStore } from "@/lib/blink/types/store";
import { currencyLabel } from "@/lib/money";
import { deliveryTimeError, formAmount, MAX_DELIVERY_MINUTES, normalizeDeliveryTime } from "@/lib/store-delivery";
import { notifyStoreChanged } from "./use-polled";

type Tx = (k: string, o?: Record<string, unknown>) => string;

interface Values {
  delivery_fee: string;
  min_order: string;
  delivery_time: string;
}

const defaults = (s: ApiMerchantStore): Values => ({
  delivery_fee: String(Number(s.delivery_fee) || 0),
  min_order: String(Number(s.min_order) || 0),
  delivery_time: s.delivery_time?.trim() ?? "",
});

/** Delivery fee, minimum order and estimate (the app's Delivery section). */
export function DeliveryTab({
  store,
  onStore,
  editable,
}: {
  store: ApiMerchantStore;
  onStore: (s: ApiMerchantStore) => void;
  editable: boolean;
}) {
  const { t, language } = useTranslation();
  const tx = t as unknown as Tx;
  const { toast } = useToast();
  const initial = useMemo(() => defaults(store), [store]);
  const form = useForm<Values>({ defaultValues: initial });
  const { dirtyFields, isDirty, isSubmitting, errors } = form.formState;

  // Only a changed field is checked (an untouched legacy estimate must not block saving) —
  // same rule as the app.
  const amountRule = (v: string, field: keyof Values) =>
    v === initial[field] || !Number.isNaN(formAmount(v)) || tx("store.errors.amount_invalid");
  const timeRule = (v: string) => {
    if (v === initial.delivery_time) return true;
    const e = deliveryTimeError(v);
    return e === null || (e === "format" ? tx("store.errors.delivery_time_format") : tx("store.errors.delivery_time_range", { max: MAX_DELIVERY_MINUTES }));
  };

  const onSubmit = async (v: Values) => {
    const patch: { delivery_fee?: number; min_order?: number; delivery_time?: string | null } = {};
    if (dirtyFields.delivery_fee) patch.delivery_fee = formAmount(v.delivery_fee);
    if (dirtyFields.min_order) patch.min_order = formAmount(v.min_order);
    if (dirtyFields.delivery_time) patch.delivery_time = normalizeDeliveryTime(v.delivery_time);
    const res = await updateStore(patch);
    if ("error" in res) {
      toast({ variant: "destructive", title: tx("store.save_failed"), description: res.error });
      return;
    }
    onStore(res.store);
    form.reset(defaults(res.store));
    notifyStoreChanged();
    toast({ title: tx("store.saved") });
  };

  const currency = currencyLabel(language);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{tx("store.delivery")}</CardTitle>
      </CardHeader>
      <CardContent>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="grid max-w-xl gap-4">
            <FormField
              control={form.control}
              name="delivery_fee"
              rules={{ validate: (v) => amountRule(v, "delivery_fee") }}
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    {tx("store.delivery_fee")} ({currency})
                  </FormLabel>
                  <FormControl>
                    <Input {...field} inputMode="decimal" dir="ltr" className="text-start" disabled={!editable} />
                  </FormControl>
                  <FormMessage>{errors.delivery_fee?.message}</FormMessage>
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="min_order"
              rules={{ validate: (v) => amountRule(v, "min_order") }}
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    {tx("store.min_order")} ({currency})
                  </FormLabel>
                  <FormControl>
                    <Input {...field} inputMode="decimal" dir="ltr" className="text-start" disabled={!editable} />
                  </FormControl>
                  <FormDescription>{tx("store.min_order_hint")}</FormDescription>
                  <FormMessage>{errors.min_order?.message}</FormMessage>
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="delivery_time"
              rules={{ validate: timeRule }}
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{tx("store.delivery_time")}</FormLabel>
                  <FormControl>
                    <Input
                      {...field}
                      placeholder={tx("store.delivery_time_placeholder")}
                      dir="ltr"
                      className="text-start"
                      disabled={!editable}
                    />
                  </FormControl>
                  <FormDescription>{tx("store.delivery_time_hint")}</FormDescription>
                  <FormMessage>{errors.delivery_time?.message}</FormMessage>
                </FormItem>
              )}
            />
            {editable && (
              <div>
                <Button type="submit" disabled={!isDirty || isSubmitting}>
                  {isSubmitting && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
                  {isSubmitting ? tx("store.saving") : tx("store.save")}
                </Button>
              </div>
            )}
          </form>
        </Form>
      </CardContent>
    </Card>
  );
}
