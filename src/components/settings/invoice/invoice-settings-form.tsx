"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import type { CompanyProfile } from "@/lib/blink/types/settings";
import { Info } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { upsertCompanyProfile } from "@/app/settings/invoice/actions";
import { Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/context/auth-context";
import { Separator } from "@/components/ui/separator";

const ProfileSchema = z.object({
    address: z.string().optional(),
    email: z.string().email().optional().or(z.literal('')),
    website: z.string().url().optional().or(z.literal('')),
    taxId1Label: z.string().optional(),
    taxId1Value: z.string().optional(),
    taxId2Label: z.string().optional(),
    taxId2Value: z.string().optional(),
    invoiceTitle: z.string().optional(),
    invoiceFooter: z.string().optional(),
});

type FormValues = z.infer<typeof ProfileSchema>;

export function InvoiceSettingsForm({ initialProfile }: { initialProfile: CompanyProfile | null }) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { user } = useAuth();
  
  // Every column on `CompanyProfile` is nullable, but the form fields are
  // `string | undefined`. Coerce nulls to "" so react-hook-form receives
  // controlled values rather than nulls.
  const form = useForm<FormValues>({
    resolver: zodResolver(ProfileSchema),
    defaultValues: {
      address: initialProfile?.address ?? "",
      email: initialProfile?.email ?? "",
      website: initialProfile?.website ?? "",
      taxId1Label: initialProfile?.taxId1Label ?? "",
      taxId1Value: initialProfile?.taxId1Value ?? "",
      taxId2Label: initialProfile?.taxId2Label ?? "",
      taxId2Value: initialProfile?.taxId2Value ?? "",
      invoiceTitle: initialProfile?.invoiceTitle ?? "",
      invoiceFooter: initialProfile?.invoiceFooter ?? "",
    },
  });

  const { formState, register, handleSubmit } = form;

  const onSubmit = async (data: FormValues) => {
    if (!user) {
        toast({ variant: "destructive", title: t('settings.invoice.authError') });
        return;
    }
    const formData = new FormData();
    Object.entries(data).forEach(([key, value]) => {
      if (value) {
        formData.append(key, value);
      }
    });

    const result = await upsertCompanyProfile(formData);

    if (result.success) {
      toast({
        title: t('settings.invoice.saved'),
        description: t('settings.invoice.savedDescription'),
      });
    } else {
      toast({
        variant: "destructive",
        title: t('settings.invoice.saveFailed'),
        description: result.error || t('errors.unknown'),
      });
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-8">
      <div>
        <h3 className="text-lg font-medium">{t('settings.invoice.companyInfo')}</h3>
        <Separator className="my-2" />
        <div className="space-y-4 mt-4">
            <Alert>
                <Info className="h-4 w-4" />
                <AlertDescription>{t('settings.invoice.storeFromBlink')}</AlertDescription>
            </Alert>
            <div className="grid md:grid-cols-3 gap-4">
                <div className="space-y-2">
                    <Label htmlFor="storeName">{t('settings.invoice.companyName')}</Label>
                    <Input id="storeName" value={initialProfile?.name ?? ""} readOnly disabled />
                </div>
                <div className="space-y-2">
                    <Label htmlFor="storePhone">{t('settings.invoice.phone')}</Label>
                    <Input id="storePhone" value={initialProfile?.phone ?? ""} readOnly disabled dir="ltr" />
                </div>
                <div className="space-y-2">
                    <Label htmlFor="storeLogo">{t('settings.invoice.logo')}</Label>
                    {initialProfile?.logoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img id="storeLogo" src={initialProfile.logoUrl} alt="" className="h-10 w-10 rounded object-cover" />
                    ) : (
                        <Input id="storeLogo" value="" readOnly disabled />
                    )}
                </div>
            </div>
            <div className="space-y-2">
                <Label htmlFor="address">{t('settings.invoice.address')}</Label>
                <Textarea id="address" {...register("address")} placeholder={t('settings.invoice.addressPlaceholder')} />
            </div>
            <div className="grid md:grid-cols-2 gap-4">
                <div className="space-y-2">
                    <Label htmlFor="email">{t('settings.invoice.email')}</Label>
                    <Input id="email" type="email" dir="ltr" {...register("email")} />
                </div>
                <div className="space-y-2">
                    <Label htmlFor="website">{t('settings.invoice.website')}</Label>
                    <Input id="website" dir="ltr" {...register("website")} placeholder="https://yourcompany.com" />
                </div>
            </div>
        </div>
      </div>
      
       <div>
        <h3 className="text-lg font-medium">{t('settings.invoice.invoiceDetails')}</h3>
        <Separator className="my-2" />
        <div className="space-y-4 mt-4">
            <div className="grid md:grid-cols-2 gap-4">
                 <div className="space-y-2">
                    <Label htmlFor="invoiceTitle">{t('settings.invoice.invoiceTitle')}</Label>
                    <Input id="invoiceTitle" {...register("invoiceTitle")} placeholder={t('settings.invoice.invoiceTitlePlaceholder')} />
                </div>
                <div className="space-y-2">
                    <Label htmlFor="invoiceFooter">{t('settings.invoice.footer')}</Label>
                    <Textarea id="invoiceFooter" {...register("invoiceFooter")} placeholder={t('settings.invoice.footerPlaceholder')}/>
                </div>
            </div>
             <div className="grid md:grid-cols-2 gap-4">
                <div className="space-y-2">
                    <Label>{t('settings.invoice.taxId1Label')}</Label>
                    <Input {...register("taxId1Label")} placeholder={t('settings.invoice.taxLabelPlaceholder1')} />
                </div>
                <div className="space-y-2">
                    <Label>{t('settings.invoice.taxId1Value')}</Label>
                    <Input {...register("taxId1Value")} placeholder={t('settings.invoice.taxValuePlaceholder')} />
                </div>
            </div>
             <div className="grid md:grid-cols-2 gap-4">
                <div className="space-y-2">
                    <Label>{t('settings.invoice.taxId2Label')}</Label>
                    <Input {...register("taxId2Label")} placeholder={t('settings.invoice.taxLabelPlaceholder2')} />
                </div>
                <div className="space-y-2">
                    <Label>{t('settings.invoice.taxId2Value')}</Label>
                    <Input {...register("taxId2Value")} placeholder={t('settings.invoice.taxValuePlaceholder')} />
                </div>
            </div>
        </div>
      </div>

      <Button type="submit" disabled={formState.isSubmitting}>
        {formState.isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        {t("inventory.save")}
      </Button>
    </form>
  );
}
