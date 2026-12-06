"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { Camera, Loader2, User as UserIcon } from "lucide-react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { updateProfile, uploadAvatar } from "@/app/settings/profile/actions";
import { OnlineOnly } from "@/components/offline/online-only";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import { compressImage } from "@/lib/compress-image";
import { toProfilePatch, toProfileValues, type ApiAuthUser, type ProfileValues } from "@/lib/blink/types/account";
import { cn } from "@/lib/utils";
import { WILAYAS, wilayaByCode } from "./wilayas";

type Tx = (k: string, o?: Record<string, unknown>) => string;

const Schema = z.object({
  fullName: z.string().trim().min(1, "name").max(120),
  gender: z.enum(["", "male", "female"]),
  birthday: z.string().refine((v) => v === "" || (/^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(v) <= new Date()), "birthday"),
  email: z.string().trim().max(160).refine((v) => v === "" || z.string().email().safeParse(v).success, "email"),
  wilayaCode: z.string(),
  bankRib: z.string().trim().max(60),
});

const today = () => new Date().toISOString().slice(0, 10);

/** The owner's editable profile (the app's "My Profile"): name, gender, birthday, email, wilaya, bank RIB + avatar. */
export function ProfileForm({ initialUser, onSaved }: { initialUser: ApiAuthUser; onSaved?: () => void }) {
  const { t, language } = useTranslation();
  const tx = t as unknown as Tx;
  const { toast } = useToast();
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [user, setUser] = useState(initialUser);
  const [uploading, setUploading] = useState(false);

  const initial = toProfileValues(user);
  const form = useForm<ProfileValues>({ resolver: zodResolver(Schema), defaultValues: initial });
  const { isDirty, isSubmitting } = form.formState;

  // A fresher copy of the profile (the page shows the saved one first) replaces the form unless the person is typing.
  const [seen, setSeen] = useState(initialUser);
  if (seen !== initialUser && JSON.stringify(seen) !== JSON.stringify(initialUser) && !isDirty) {
    setSeen(initialUser);
    setUser(initialUser);
  }
  useEffect(() => {
    if (!form.formState.isDirty) form.reset(toProfileValues(user));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const wilayaName = (code: string) => wilayaByCode(code)?.name ?? null;
  const wilayaLabel = (w: { code: string; name: string; nameAr: string }) => `${w.code} · ${language === "ar" ? w.nameAr : w.name}`;

  const onSubmit = async (values: ProfileValues) => {
    const patch = toProfilePatch(values, toProfileValues(user), wilayaName);
    if (Object.keys(patch).length === 0) {
      form.reset(values);
      return;
    }
    const res = await updateProfile(patch);
    if ("error" in res) {
      toast({ variant: "destructive", title: tx("account.profile.save_failed"), description: res.error });
      return;
    }
    setUser(res.user);
    form.reset(toProfileValues(res.user));
    toast({ title: tx("account.profile.saved") });
    router.refresh();
    onSaved?.();
  };

  const onAvatar = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const dataUrl = await compressImage(file, 600, 0.85);
      const res = await uploadAvatar(dataUrl);
      if ("error" in res) throw new Error(res.error);
      setUser(res.user);
      toast({ title: tx("account.profile.saved") });
      router.refresh();
      onSaved?.();
    } catch (e) {
      toast({
        variant: "destructive",
        title: tx("account.profile.avatar_failed"),
        description: e instanceof Error ? e.message : undefined,
      });
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const fieldError = (code?: string) =>
    code === "name"
      ? tx("account.profile.name_required")
      : code === "email"
        ? tx("account.profile.email_invalid")
        : code === "birthday"
          ? tx("account.profile.birthday_invalid")
          : code;

  return (
    <Card className="rounded-2xl">
      <CardHeader>
        <CardTitle>{tx("account.profile.title")}</CardTitle>
        <CardDescription>{tx("account.profile.description")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="flex items-center gap-4">
          <div className="relative flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full border bg-muted">
            {user.profile_picture ? (
              <Image src={user.profile_picture} alt="" fill sizes="80px" className="object-cover" unoptimized />
            ) : (
              <UserIcon className="h-8 w-8 text-muted-foreground" aria-hidden />
            )}
          </div>
          <div className="space-y-1">
            <p className="text-sm font-medium">{tx("account.profile.avatar")}</p>
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              onChange={(e) => void onAvatar(e.target.files?.[0])}
            />
            {/* A photo upload goes to Blink: not possible offline. */}
            <OnlineOnly>
              <Button type="button" variant="outline" size="sm" disabled={uploading} onClick={() => fileRef.current?.click()}>
                {uploading ? <Loader2 className="animate-spin" /> : <Camera />}
                {uploading ? tx("account.profile.avatar_uploading") : tx("account.profile.avatar_change")}
              </Button>
            </OnlineOnly>
          </div>
        </div>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="grid gap-4 sm:grid-cols-2">
            <FormField
              control={form.control}
              name="fullName"
              render={({ field }) => (
                <FormItem className="sm:col-span-2">
                  <FormLabel>{tx("account.profile.full_name")}</FormLabel>
                  <FormControl>
                    <Input autoComplete="name" {...field} />
                  </FormControl>
                  <FormMessage>{fieldError(form.formState.errors.fullName?.message)}</FormMessage>
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="gender"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{tx("account.profile.gender")}</FormLabel>
                  <div className="flex rounded-full bg-muted p-1" role="radiogroup" aria-label={tx("account.profile.gender")}>
                    {(["male", "female"] as const).map((g) => (
                      <button
                        key={g}
                        type="button"
                        role="radio"
                        aria-checked={field.value === g}
                        onClick={() => field.onChange(g)}
                        className={cn(
                          "flex-1 rounded-full px-3 py-1.5 text-sm font-semibold transition-colors",
                          field.value === g ? "bg-background text-primary shadow-sm" : "text-muted-foreground"
                        )}
                      >
                        {tx(`account.profile.${g}`)}
                      </button>
                    ))}
                  </div>
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="birthday"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{tx("account.profile.birthday")}</FormLabel>
                  <FormControl>
                    <Input type="date" max={today()} dir="ltr" className="text-start" {...field} />
                  </FormControl>
                  <FormMessage>{fieldError(form.formState.errors.birthday?.message)}</FormMessage>
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="email"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{tx("account.profile.email")}</FormLabel>
                  <FormControl>
                    <Input type="email" inputMode="email" autoComplete="email" dir="ltr" className="text-start" {...field} />
                  </FormControl>
                  <FormMessage>{fieldError(form.formState.errors.email?.message)}</FormMessage>
                </FormItem>
              )}
            />

            <FormItem>
              <FormLabel>{tx("account.profile.phone")}</FormLabel>
              <Input value={user.phone_number ?? ""} readOnly disabled dir="ltr" className="text-start" />
              <p className="text-xs text-muted-foreground">{tx("account.profile.phone_hint")}</p>
            </FormItem>

            <FormField
              control={form.control}
              name="wilayaCode"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{tx("account.profile.wilaya")}</FormLabel>
                  <Select value={field.value || undefined} onValueChange={field.onChange}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder={tx("account.profile.select_wilaya")} />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent className="max-h-72">
                      {WILAYAS.map((w) => (
                        <SelectItem key={w.code} value={w.code}>
                          {wilayaLabel(w)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="bankRib"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{tx("account.profile.bank_rib")}</FormLabel>
                  <FormControl>
                    <Input placeholder={tx("account.profile.bank_rib_placeholder")} dir="ltr" className="text-start" {...field} />
                  </FormControl>
                </FormItem>
              )}
            />

            <div className="flex justify-end sm:col-span-2">
              {/* Profile changes go to the Blink account (`/auth/profile`), which cannot wait in the till's queue. */}
              <OnlineOnly>
                <Button type="submit" disabled={!isDirty || isSubmitting}>
                  {isSubmitting && <Loader2 className="animate-spin" />}
                  {tx("account.profile.save")}
                </Button>
              </OnlineOnly>
            </div>
          </form>
        </Form>
      </CardContent>
    </Card>
  );
}
