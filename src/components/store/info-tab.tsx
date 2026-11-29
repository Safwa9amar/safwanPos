"use client";

import Image from "next/image";
import Link from "next/link";
import { useRef, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowUpRight, Camera, Loader2, Receipt, Store as StoreIcon } from "lucide-react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { updateStore, uploadStoreImage } from "@/app/store/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import { compressImage } from "@/lib/compress-image";
import type { ApiMerchantStore } from "@/lib/blink/types/store";
import { notifyStoreChanged } from "./use-polled";

type Tx = (k: string, o?: Record<string, unknown>) => string;

const Schema = z.object({
  name: z.string().trim().min(1, "name"),
  description: z.string().max(1000),
  phone: z.string().max(40),
  whatsapp: z.string().max(40),
  email: z.string().trim().max(160).refine((v) => v === "" || z.string().email().safeParse(v).success, "email"),
});
type Values = z.infer<typeof Schema>;

const defaults = (s: ApiMerchantStore): Values => ({
  name: s.name ?? "",
  description: s.description ?? "",
  phone: s.phone ?? "",
  whatsapp: s.whatsapp ?? "",
  email: s.email ?? "",
});

/** Store info: name, description, contacts and logo (the app's Overview tab), plus the invoice link. */
export function InfoTab({
  store,
  onStore,
  editable,
}: {
  store: ApiMerchantStore;
  onStore: (s: ApiMerchantStore) => void;
  editable: boolean;
}) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const form = useForm<Values>({ resolver: zodResolver(Schema), defaultValues: defaults(store) });
  const { isDirty, dirtyFields, isSubmitting } = form.formState;

  const onSubmit = async (values: Values) => {
    // Only what changed, so saving never rewrites untouched fields.
    const patch: Record<string, string> = {};
    for (const k of Object.keys(dirtyFields) as (keyof Values)[]) patch[k] = values[k];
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

  const onLogo = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const dataUrl = await compressImage(file, 600, 0.85);
      const up = await uploadStoreImage(dataUrl);
      if ("error" in up) throw new Error(up.error);
      const res = await updateStore({ logo: up.url });
      if ("error" in res) throw new Error(res.error);
      onStore(res.store);
      toast({ title: tx("store.saved") });
    } catch (e) {
      toast({
        variant: "destructive",
        title: tx("store.logo_failed"),
        description: e instanceof Error ? e.message : undefined,
      });
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const fieldError = (code?: string) =>
    code === "name" ? tx("store.name_required") : code === "email" ? tx("store.email_invalid") : code;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{tx("store.basic")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="flex items-center gap-4">
            <div className="relative flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border bg-muted">
              {store.logo ? (
                <Image src={store.logo} alt={store.name} fill sizes="80px" className="object-cover" unoptimized />
              ) : (
                <StoreIcon className="h-8 w-8 text-muted-foreground" aria-hidden />
              )}
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium">{tx("store.field.logo")}</p>
              {editable && (
                <>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    onChange={(e) => void onLogo(e.target.files?.[0])}
                  />
                  <Button type="button" variant="outline" size="sm" disabled={uploading} onClick={() => fileRef.current?.click()}>
                    {uploading ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : <Camera className="me-2 h-4 w-4" />}
                    {uploading ? tx("store.logo_uploading") : tx("store.logo_change")}
                  </Button>
                </>
              )}
            </div>
          </div>

          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem className="sm:col-span-2">
                    <FormLabel>{tx("store.field.name")}</FormLabel>
                    <FormControl>
                      <Input {...field} disabled={!editable} />
                    </FormControl>
                    <FormMessage>{fieldError(form.formState.errors.name?.message)}</FormMessage>
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="description"
                render={({ field }) => (
                  <FormItem className="sm:col-span-2">
                    <FormLabel>{tx("store.field.description")}</FormLabel>
                    <FormControl>
                      <Textarea rows={3} {...field} disabled={!editable} />
                    </FormControl>
                  </FormItem>
                )}
              />
              {(["phone", "whatsapp", "email"] as const).map((name) => (
                <FormField
                  key={name}
                  control={form.control}
                  name={name}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{tx(`store.field.${name}`)}</FormLabel>
                      <FormControl>
                        <Input
                          {...field}
                          dir="ltr"
                          inputMode={name === "email" ? "email" : "tel"}
                          className="text-start"
                          disabled={!editable}
                        />
                      </FormControl>
                      <FormMessage>{fieldError(form.formState.errors[name]?.message)}</FormMessage>
                    </FormItem>
                  )}
                />
              ))}
              {editable && (
                <div className="sm:col-span-2">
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

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Receipt className="h-4 w-4" aria-hidden />
            {tx("store.invoice_title")}
          </CardTitle>
          <CardDescription>{tx("store.invoice_sub")}</CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild variant="outline" size="sm">
            <Link href="/settings/invoice">
              {tx("store.invoice_cta")}
              <ArrowUpRight className="ms-1 h-4 w-4 rtl:-scale-x-100" aria-hidden />
            </Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
