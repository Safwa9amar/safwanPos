
"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import type { Supplier } from "@/lib/blink/types/suppliers";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { useSupplierOps } from "@/hooks/use-supplier-ops";
import { failureText } from "@/components/suppliers/failure-text";
import { Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Textarea } from "../ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";

const SupplierSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1, "Name is required"),
  contactName: z.string().optional(),
  email: z.string().email("Invalid email address").optional().or(z.literal('')),
  phone: z.string().min(1, "Phone number is required"),
  address: z.string().optional(),
  taxId: z.string().optional(),
  category: z.string().optional(),
  paymentTerms: z.string().optional(),
  deliverySchedule: z.string().optional(),
  communicationChannel: z.string().optional(),
  status: z.enum(["ACTIVE", "INACTIVE"]),
  logoUrl: z.string().url().optional().or(z.literal('')),
  contractStartDate: z.coerce.date().optional().nullable(),
  contractEndDate: z.coerce.date().optional().nullable(),
  monthlySupplyQuota: z.preprocess(
    (val) => (val === "" || val === null ? undefined : val),
    z.coerce.number().optional()
  ),
  qualityRating: z.preprocess(
    (val) => (val === "" || val === null ? undefined : val),
    z.coerce.number().min(1).max(5).optional()
  ),
  notes: z.string().optional(),
});

type SupplierFormValues = z.infer<typeof SupplierSchema>;

const formatDateForInput = (date: Date | null | undefined): string => {
  if (!date) return '';
  const tzOffset = date.getTimezoneOffset() * 60000;
  const localDate = new Date(date.getTime() - tzOffset);
  return localDate.toISOString().split('T')[0];
};

export function SupplierForm({ supplier, onFinished }: { supplier: Supplier | null, onFinished: () => void }) {
  const { t } = useTranslation("translation");
  const { toast } = useToast();
  const ops = useSupplierOps();
  
  const form = useForm<SupplierFormValues>({
    resolver: zodResolver(SupplierSchema),
    // Built field by field: a Prisma `Supplier` carries nullable columns and
    // extra fields (balance, userId, timestamps) that the form schema does not.
    defaultValues: supplier ? {
        id: supplier.id,
        name: supplier.name,
        contactName: supplier.contactName ?? "",
        email: supplier.email ?? "",
        phone: supplier.phone,
        address: supplier.address ?? "",
        taxId: supplier.taxId ?? "",
        category: supplier.category ?? "",
        paymentTerms: supplier.paymentTerms ?? "",
        deliverySchedule: supplier.deliverySchedule ?? "",
        communicationChannel: supplier.communicationChannel ?? "",
        status: supplier.status,
        logoUrl: supplier.logoUrl ?? "",
        notes: supplier.notes ?? "",
        contractStartDate: supplier.contractStartDate ? new Date(supplier.contractStartDate) : null,
        contractEndDate: supplier.contractEndDate ? new Date(supplier.contractEndDate) : null,
        monthlySupplyQuota: supplier.monthlySupplyQuota ?? undefined,
        qualityRating: supplier.qualityRating ?? undefined,
    } : {
        name: "",
        contactName: "",
        email: "",
        phone: "",
        address: "",
        taxId: "",
        category: "",
        paymentTerms: "",
        deliverySchedule: "",
        communicationChannel: "",
        status: "ACTIVE",
        logoUrl: "",
        notes: "",
        contractStartDate: null,
        contractEndDate: null,
        monthlySupplyQuota: undefined,
        qualityRating: undefined,
    },
  });

  const { formState, register, handleSubmit, setValue, watch } = form;

  const onSubmit = async (data: SupplierFormValues) => {
    if (!ops) return;
    const day = (d: Date | null | undefined) => (d ? formatDateForInput(d) : null);
    const input = {
      name: data.name, phone: data.phone, contactName: data.contactName, email: data.email, address: data.address, taxId: data.taxId, category: data.category,
      paymentTerms: data.paymentTerms, deliverySchedule: data.deliverySchedule, communicationChannel: data.communicationChannel, status: data.status,
      logoUrl: data.logoUrl, contractStartDate: day(data.contractStartDate), contractEndDate: day(data.contractEndDate),
      monthlySupplyQuota: data.monthlySupplyQuota, qualityRating: data.qualityRating, notes: data.notes,
    };
    const result = data.id ? await ops.updateSupplier(data.id, input) : await ops.createSupplier(input);

    if (result.success) {
      toast({
        title: t(supplier ? "suppliers.local.toast.updated" : "suppliers.local.toast.added"),
        description: t("suppliers.local.toast.saved", { name: data.name }),
      });
      onFinished();
    } else {
      toast({ variant: "destructive", title: t("suppliers.local.toast.saveFailed"), description: failureText(t as never, result) });
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
      {supplier && <input type="hidden" {...form.register("id")} />}
      <div className="space-y-2">
        <Label htmlFor="name">{t("suppliers.name")}</Label>
        <Input id="name" {...form.register("name")} />
        {formState.errors.name && <p className="text-sm text-destructive">{formState.errors.name.message}</p>}
      </div>
      <div className="space-y-2">
        <Label htmlFor="contactName">{t("suppliers.contactName")}</Label>
        <Input id="contactName" {...form.register("contactName")} />
        {formState.errors.contactName && <p className="text-sm text-destructive">{formState.errors.contactName.message}</p>}
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="email">{t("suppliers.email")}</Label>
          <Input id="email" type="email" {...form.register("email")} />
          {formState.errors.email && <p className="text-sm text-destructive">{formState.errors.email.message}</p>}
        </div>
        <div className="space-y-2">
          <Label htmlFor="phone">{t("suppliers.phone")}</Label>
          <Input id="phone" type="tel" {...form.register("phone")} />
          {formState.errors.phone && <p className="text-sm text-destructive">{formState.errors.phone.message}</p>}
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="address">{t("suppliers.address")}</Label>
        <Textarea id="address" {...form.register("address")} />
        {formState.errors.address && <p className="text-sm text-destructive">{formState.errors.address.message}</p>}
      </div>
       <div className="space-y-2">
        <Label htmlFor="logoUrl">Company Logo URL</Label>
        <Input id="logoUrl" {...form.register("logoUrl")} placeholder="https://example.com/logo.png" />
        {formState.errors.logoUrl && <p className="text-sm text-destructive">{formState.errors.logoUrl.message}</p>}
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="taxId">Tax ID</Label>
          <Input id="taxId" {...form.register("taxId")} />
          {formState.errors.taxId && <p className="text-sm text-destructive">{formState.errors.taxId.message}</p>}
        </div>
        <div className="space-y-2">
          <Label htmlFor="category">Supplier Category</Label>
          <Input id="category" {...form.register("category")} placeholder="e.g., Food, Electronics" />
          {formState.errors.category && <p className="text-sm text-destructive">{formState.errors.category.message}</p>}
        </div>
      </div>
       <div className="grid grid-cols-2 gap-4">
         <div className="space-y-2">
            <Label htmlFor="paymentTerms">Payment Terms</Label>
            <Input id="paymentTerms" {...form.register("paymentTerms")} placeholder="e.g., NET 30, NET 45" />
            {formState.errors.paymentTerms && <p className="text-sm text-destructive">{formState.errors.paymentTerms.message}</p>}
          </div>
          <div className="space-y-2">
            <Label htmlFor="communicationChannel">Preferred Communication</Label>
            <Input id="communicationChannel" {...form.register("communicationChannel")} placeholder="e.g., Email, WhatsApp" />
            {formState.errors.communicationChannel && <p className="text-sm text-destructive">{formState.errors.communicationChannel.message}</p>}
          </div>
      </div>
       <div className="space-y-2">
        <Label htmlFor="deliverySchedule">Delivery Schedule</Label>
        <Textarea id="deliverySchedule" {...form.register("deliverySchedule")} placeholder="e.g., Mondays and Thursdays, 9am - 5pm"/>
        {formState.errors.deliverySchedule && <p className="text-sm text-destructive">{formState.errors.deliverySchedule.message}</p>}
      </div>
      <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
              <Label htmlFor="contractStartDate">Contract Start Date</Label>
              <Input
                id="contractStartDate"
                type="date"
                defaultValue={formatDateForInput(watch('contractStartDate'))}
                onChange={(e) => setValue('contractStartDate', e.target.value ? new Date(e.target.value) : null)}
              />
          </div>
           <div className="space-y-2">
              <Label htmlFor="contractEndDate">Contract End Date</Label>
              <Input
                id="contractEndDate"
                type="date"
                defaultValue={formatDateForInput(watch('contractEndDate'))}
                onChange={(e) => setValue('contractEndDate', e.target.value ? new Date(e.target.value) : null)}
              />
          </div>
      </div>
      <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="monthlySupplyQuota">Monthly Supply Quota</Label>
            <Input id="monthlySupplyQuota" type="number" {...register("monthlySupplyQuota")} />
            {formState.errors.monthlySupplyQuota && <p className="text-sm text-destructive">{formState.errors.monthlySupplyQuota.message}</p>}
          </div>
           <div className="space-y-2">
            <Label htmlFor="qualityRating">Quality Rating (1-5)</Label>
            <Input id="qualityRating" type="number" min="1" max="5" {...register("qualityRating")} />
            {formState.errors.qualityRating && <p className="text-sm text-destructive">{formState.errors.qualityRating.message}</p>}
          </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="notes">Notes & Remarks</Label>
        <Textarea id="notes" {...form.register("notes")} />
        {formState.errors.notes && <p className="text-sm text-destructive">{formState.errors.notes.message}</p>}
      </div>
      <div className="space-y-2">
        <Label htmlFor="status">Status</Label>
        <Select value={watch('status')} onValueChange={(value: "ACTIVE" | "INACTIVE") => setValue('status', value)}>
            <SelectTrigger id="status">
                <SelectValue placeholder="Select status" />
            </SelectTrigger>
            <SelectContent>
                <SelectItem value={"ACTIVE"}>Active</SelectItem>
                <SelectItem value={"INACTIVE"}>Inactive</SelectItem>
            </SelectContent>
        </Select>
        {formState.errors.status && <p className="text-sm text-destructive">{formState.errors.status.message}</p>}
      </div>

      <Button type="submit" disabled={formState.isSubmitting} className="w-full">
        {formState.isSubmitting && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
        {t("inventory.save")}
      </Button>
    </form>
  );
}
