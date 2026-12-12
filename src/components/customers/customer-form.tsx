
"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import type { Customer } from "@/lib/blink/types/customers";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { useMoneyWrites } from "@/hooks/use-money-writes";
import { Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Textarea } from "../ui/textarea";

const CustomerSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1, "Name is required"),
  phone: z.string().optional(),
  email: z.string().email("Invalid email address").optional().or(z.literal('')),
  address: z.string().optional(),
  nif: z.string().max(40).optional(),
  nis: z.string().max(40).optional(),
  rc: z.string().max(40).optional(),
  ai: z.string().max(40).optional(),
  // Kept as a string: the field is submitted through `FormData`, and an empty
  // box has to stay empty (meaning "no limit") rather than becoming 0, which
  // would mean "no credit allowed". The server schema does the numeric
  // validation and reports back through `result.errors`.
  creditLimit: z.string().optional(),
});

type CustomerFormValues = z.infer<typeof CustomerSchema>;

export function CustomerForm({ customer, onFinished }: { customer: Customer | null, onFinished: () => void }) {
  const { t } = useTranslation("translation");
  const { toast } = useToast();
  const writes = useMoneyWrites();

  const form = useForm<CustomerFormValues>({
    resolver: zodResolver(CustomerSchema),
    defaultValues: customer
      ? {
          id: customer.id,
          name: customer.name,
          phone: customer.phone ?? "",
          email: customer.email ?? "",
          address: customer.address ?? "",
          nif: customer.nif ?? "",
          nis: customer.nis ?? "",
          rc: customer.rc ?? "",
          ai: customer.ai ?? "",
          creditLimit:
            customer.creditLimit === null || customer.creditLimit === undefined
              ? ""
              : String(customer.creditLimit),
        }
      : {
          name: "",
          phone: "",
          email: "",
          address: "",
          nif: "",
          nis: "",
          rc: "",
          ai: "",
          creditLimit: "",
        },
  });

  const { formState, register, handleSubmit } = form;

  const onSubmit = async (data: CustomerFormValues) => {
    const formData = new FormData();
    Object.entries(data).forEach(([key, value]) => {
      if (value !== undefined && value !== null) {
        formData.append(key, String(value));
      }
    });

    const result = await writes.upsertCustomer(Object.fromEntries(formData.entries()));

    if (result.success) {
      toast({
        title: customer ? t('customers.updateSuccessTitle') : t('customers.createSuccessTitle'),
        description: t('customers.saveSuccessDescription', { name: data.name }),
      });
      onFinished();
    } else if (result.errors) {
      Object.entries(result.errors).forEach(([field, messages]) => {
        if (messages) {
          form.setError(field as keyof CustomerFormValues, { type: 'manual', message: messages[0] });
        }
      });
    } else {
      toast({
        variant: "destructive",
        title: t('customers.saveFailedTitle'),
        description: result.message || t('errors.unknown'),
      });
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
      {customer && <input type="hidden" {...register("id")} />}
      <div className="space-y-2">
        <Label htmlFor="name">{t("customers.name")}</Label>
        <Input id="name" {...register("name")} />
        {formState.errors.name && <p className="text-sm text-destructive">{formState.errors.name.message}</p>}
      </div>
      <div className="space-y-2">
        <Label htmlFor="phone">{t("customers.phone")}</Label>
        <Input id="phone" type="tel" {...register("phone")} />
        {formState.errors.phone && <p className="text-sm text-destructive">{formState.errors.phone.message}</p>}
      </div>
      <div className="space-y-2">
        <Label htmlFor="email">{t("customers.email")}</Label>
        <Input id="email" type="email" {...register("email")} />
        {formState.errors.email && <p className="text-sm text-destructive">{formState.errors.email.message}</p>}
      </div>
      <div className="space-y-2">
        <Label htmlFor="address">{t("customers.address")}</Label>
        <Textarea id="address" {...register("address")} />
        {formState.errors.address && <p className="text-sm text-destructive">{formState.errors.address.message}</p>}
      </div>
      <details className="group rounded-md border px-3 py-2" open={!!(customer?.nif || customer?.nis || customer?.rc || customer?.ai)}>
        <summary className="cursor-pointer select-none text-sm font-medium">{t("customers.legalDetails")}</summary>
        <div className="mt-3 space-y-3">
          <p className="text-xs text-muted-foreground">{t("customers.legalHint")}</p>
          {(["nif", "nis", "rc", "ai"] as const).map((k) => (
            <div key={k} className="space-y-1">
              <Label htmlFor={k}>{t(`customers.${k}`)}</Label>
              <Input id={k} dir="ltr" maxLength={40} {...register(k)} />
              {formState.errors[k] && <p className="text-sm text-destructive">{formState.errors[k]?.message}</p>}
            </div>
          ))}
        </div>
      </details>
      <div className="space-y-2">
        <Label htmlFor="creditLimit">{t("customers.creditLimit")}</Label>
        <Input id="creditLimit" type="number" inputMode="decimal" min="0" step="0.01" placeholder={t("customers.creditLimitPlaceholder")} {...register("creditLimit")} />
        <p className="text-xs text-muted-foreground">{t("customers.creditLimitHint")}</p>
        {formState.errors.creditLimit && <p className="text-sm text-destructive">{formState.errors.creditLimit.message}</p>}
      </div>
      <Button type="submit" disabled={formState.isSubmitting} className="w-full">
        {formState.isSubmitting && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
        {t("inventory.save")}
      </Button>
    </form>
  );
}
