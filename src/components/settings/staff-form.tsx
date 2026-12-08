"use client";

import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { AlertTriangle, Loader2, RotateCcw } from "lucide-react";

import { upsertStaff } from "@/app/settings/users/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/context/auth-context";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import type { StaffMember, StaffRole } from "@/lib/blink/types/settings";
import {
  DANGEROUS_KEYS, PERMISSION_GROUPS, PERMISSION_KEYS, PRESETS, ROLE_DEFAULTS, countGranted, effectiveSet, overridesFor, presetById, presetOf,
  presetSet, presetTitle, type PermKey, type PresetId, type TitleLang,
} from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { PRESET_ICONS, PRESET_ORDER } from "./staff-types";

const PRESET_IDS = PRESETS.map((p) => p.id) as [PresetId, ...PresetId[]];
const StaffFormSchema = z.object({
  name: z.string().trim().min(1, "name_required").max(80),
  role: z.enum(["manager", "cashier", "repair"]),
  pin: z.string().optional(),
  isActive: z.boolean(),
  preset: z.enum(PRESET_IDS),
  title: z.string().trim().max(40, "title_long"),
  perms: z.record(z.string(), z.boolean()),
});
type StaffFormValues = z.infer<typeof StaffFormSchema>;

const sameOverrides = (a: Record<string, boolean> | null, b: Record<string, boolean> | null) => JSON.stringify(Object.entries(a ?? {}).sort()) === JSON.stringify(Object.entries(b ?? {}).sort());

export function StaffForm({ member, onFinished }: { member: StaffMember | null; onFinished: () => void }) {
  const { t, language } = useTranslation();
  const { toast } = useToast();
  const { user } = useAuth();
  const isOwner = user?.posRole === "owner";
  const lang: TitleLang = language === "ar" || language === "fr" ? language : "en";
  const tx = t as unknown as (key: string, opts?: Record<string, unknown>) => string;

  const initial = useMemo(() => {
    const preset: PresetId = member ? presetOf(member) : "cashier";
    const role = member?.role ?? presetById(preset).role;
    return { preset, role, title: member?.title ?? "", perms: effectiveSet(role, member?.permissions ?? null) as Record<string, boolean> };
  }, [member]);
  const [tab, setTab] = useState("details");

  const form = useForm<StaffFormValues>({
    resolver: zodResolver(StaffFormSchema),
    defaultValues: { name: member?.name ?? "", role: initial.role, pin: "", isActive: member?.isActive ?? true, preset: initial.preset, title: initial.title, perms: initial.perms },
  });
  const { formState, register, handleSubmit, setValue, watch } = form;
  const role = watch("role");
  const preset = watch("preset");
  const perms = watch("perms") as Record<PermKey, boolean>;
  const granted = PERMISSION_KEYS.filter((k) => perms[k]).length;

  const choosePreset = (id: PresetId) => {
    const p = presetById(id);
    setValue("preset", id, { shouldDirty: true });
    if (id === "custom") return; // keeps what is on; the owner edits it by hand
    setValue("role", p.role, { shouldDirty: true });
    setValue("perms", presetSet(id), { shouldDirty: true });
    setValue("title", presetTitle(id, lang) ?? "", { shouldDirty: true });
  };
  const toggle = (key: PermKey, on: boolean) => {
    setValue("perms", { ...perms, [key]: on }, { shouldDirty: true });
    if (preset !== "custom") setValue("preset", "custom", { shouldDirty: true });
  };
  const resetToType = () => {
    // "The type's defaults": the picked type's set, or the base role's own set for a custom type.
    setValue("perms", preset === "custom" ? { ...ROLE_DEFAULTS[role] } : presetSet(preset), { shouldDirty: true });
  };

  const onSubmit = async (data: StaffFormValues) => {
    // Client-side PIN rule so the message is localised; the server checks again.
    if (!member && !data.pin) {
      form.setError("pin", { type: "manual", message: t("staff.pinRequired") });
      setTab("details");
      return;
    }
    if (data.pin && !/^\d{4,6}$/.test(data.pin)) {
      form.setError("pin", { type: "manual", message: t("staff.pinInvalid") });
      setTab("details");
      return;
    }

    const formData = new FormData();
    if (member) formData.append("id", member.id);
    formData.append("name", data.name);
    formData.append("role", data.role);
    if (data.pin) formData.append("pin", data.pin);
    if (member) formData.append("isActive", String(data.isActive));
    if (isOwner) {
      // Only what changed is sent, so a server that predates permissions keeps working until the owner uses them.
      const overrides = overridesFor(data.role, data.perms as Record<PermKey, boolean>);
      const before = member?.permissions ?? null;
      if (!sameOverrides(overrides, before) && (member || overrides)) formData.append("permissions", overrides ? JSON.stringify(overrides) : "null");
      if (data.title !== (member?.title ?? "") && (member || data.title)) formData.append("title", data.title);
    }

    const result = await upsertStaff(formData);
    if (result.success) {
      toast({ title: member ? t("staff.updateSuccess") : t("staff.createSuccess") });
      onFinished();
    } else if (result.errors) {
      Object.entries(result.errors).forEach(([field, messages]) => {
        if (messages?.length) form.setError(field as keyof StaffFormValues, { type: "manual", message: messages[0] });
      });
    } else {
      const known = ["owner_only", "invalid_permission", "not_ready"];
      const description = result.code && known.includes(result.code) ? tx(`staff.err.${result.code}`) : result.error;
      toast({ variant: "destructive", title: t("staff.saveFailed"), description });
    }
  };

  const roles: StaffRole[] = ["manager", "cashier", "repair"];
  const errorText = (code?: string) => (code === "name_required" ? t("staff.nameRequired") : code === "title_long" ? t("staff.perm.titleTooLong") : code);

  const detailsTab = (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="staff-name">{t("staff.name")}</Label>
        <Input id="staff-name" type="text" inputMode="text" autoComplete="off" dir="auto" {...register("name")} />
        {formState.errors.name && <p className="text-sm text-destructive">{errorText(formState.errors.name.message)}</p>}
      </div>

      {!isOwner && (
        <div className="space-y-2">
          <Label htmlFor="staff-role">{t("staff.role")}</Label>
          <Select value={role} onValueChange={(value: StaffRole) => setValue("role", value, { shouldDirty: true })}>
            <SelectTrigger id="staff-role">
              <SelectValue placeholder={t("staff.selectRole")} />
            </SelectTrigger>
            <SelectContent>
              {roles.map((r) => (
                <SelectItem key={r} value={r}>
                  {tx(`staff.roles.${r}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">{tx(`staff.roleHelp.${role}`)}</p>
        </div>
      )}

      <div className="space-y-2">
        <Label htmlFor="staff-pin">{member ? t("staff.newPin") : t("staff.pin")}</Label>
        <Input
          id="staff-pin"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          maxLength={6}
          // Digits read left-to-right even in Arabic.
          dir="ltr"
          {...register("pin")}
        />
        <p className="text-xs text-muted-foreground">{member ? t("staff.pinHelpUpdate") : t("staff.pinHelpCreate")}</p>
        {formState.errors.pin && <p className="text-sm text-destructive">{formState.errors.pin.message}</p>}
      </div>

      {member && (
        <div className="flex items-center justify-between gap-3 rounded-xl border p-3">
          <div className="min-w-0 space-y-0.5">
            <Label htmlFor="staff-active">{t("staff.active")}</Label>
            <p className="text-xs text-muted-foreground">{t("staff.activeHelp")}</p>
          </div>
          <Switch id="staff-active" checked={watch("isActive")} onCheckedChange={(checked) => setValue("isActive", checked, { shouldDirty: true })} />
        </div>
      )}

      {!isOwner && (
        <div className="space-y-1 rounded-xl border bg-muted/40 p-3 text-sm">
          <p className="font-semibold">{t("staff.perm.readOnlyTitle")}</p>
          <p className="text-muted-foreground">{t("staff.perm.summary", { count: member ? countGranted(member.role, member.permissions) : countGranted(role, null), total: PERMISSION_KEYS.length })}</p>
          <p className="text-xs text-muted-foreground">{t("staff.perm.ownerOnly")}</p>
        </div>
      )}
    </div>
  );

  const accessTab = (
    <div className="space-y-5">
      <div className="space-y-2">
        <Label>{t("staff.perm.type")}</Label>
        <p className="text-xs text-muted-foreground">{t("staff.perm.typeHelp")}</p>
        <div className="grid grid-cols-2 gap-2">
          {PRESET_ORDER.map((id) => {
            const Icon = PRESET_ICONS[id];
            const on = preset === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={on}
                onClick={() => choosePreset(id)}
                className={cn("flex min-h-[88px] flex-col items-start gap-1 rounded-xl border p-3 text-start transition-colors hover:bg-muted", on && "border-primary bg-accent")}
              >
                <Icon className={cn("h-5 w-5", on ? "text-primary" : "text-muted-foreground")} aria-hidden />
                <span className="text-sm font-bold leading-tight">{tx(`staff.type.${id}.name`)}</span>
                <span className="line-clamp-2 text-xs text-muted-foreground">{tx(`staff.type.${id}.desc`)}</span>
              </button>
            );
          })}
        </div>
      </div>

      {preset === "custom" && (
        <div className="space-y-2">
          <Label htmlFor="staff-base-role">{t("staff.perm.baseRole")}</Label>
          <Select value={role} onValueChange={(value: StaffRole) => setValue("role", value, { shouldDirty: true })}>
            <SelectTrigger id="staff-base-role">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {roles.map((r) => (
                <SelectItem key={r} value={r}>
                  {tx(`staff.roles.${r}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">{tx(`staff.roleHelp.${role}`)}</p>
        </div>
      )}

      <div className="space-y-2">
        <Label htmlFor="staff-title">{t("staff.perm.title")}</Label>
        <Input id="staff-title" type="text" inputMode="text" autoComplete="off" dir="auto" maxLength={40} placeholder={t("staff.perm.titlePlaceholder")} {...register("title")} />
        <p className="text-xs text-muted-foreground">{t("staff.perm.titleHelp")}</p>
        {formState.errors.title && <p className="text-sm text-destructive">{errorText(formState.errors.title.message)}</p>}
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-sm font-bold">{t("staff.perm.permissions")}</p>
            <p className="text-xs text-muted-foreground">{t("staff.perm.summary", { count: granted, total: PERMISSION_KEYS.length })}</p>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={resetToType}>
            <RotateCcw className="me-1.5 h-3.5 w-3.5" aria-hidden />
            {t("staff.perm.reset")}
          </Button>
        </div>
        {PERMISSION_GROUPS.map((group) => (
          <section key={group.id} className="overflow-hidden rounded-xl border">
            <h3 className="bg-muted/50 px-3 py-2 text-xs font-bold uppercase text-muted-foreground">{tx(`permissions.groups.${group.id}`)}</h3>
            <ul className="divide-y">
              {group.keys.map((key) => {
                const differs = perms[key] !== ROLE_DEFAULTS[role][key];
                const danger = perms[key] && !ROLE_DEFAULTS[role][key] && DANGEROUS_KEYS.includes(key);
                return (
                  <li key={key} className="px-3 py-2.5">
                    <div className="flex items-start gap-3">
                      <div className="min-w-0 flex-1">
                        <Label htmlFor={`perm-${key}`} className="flex flex-wrap items-center gap-1.5 text-sm font-semibold">
                          {tx(`permissions.keys.${key}.name`)}
                          {differs && (
                            <span title={t("staff.perm.changedHint")} className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-bold text-primary">
                              {t("staff.perm.changed")}
                            </span>
                          )}
                        </Label>
                        <p className="text-xs text-muted-foreground">{tx(`permissions.keys.${key}.help`)}</p>
                      </div>
                      <Switch id={`perm-${key}`} checked={!!perms[key]} onCheckedChange={(on) => toggle(key, on)} />
                    </div>
                    {danger && (
                      <p className="mt-1.5 flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-400" role="note">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                        {t("staff.perm.danger")}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="flex min-h-0 flex-1 flex-col">
      <Tabs value={isOwner ? tab : "details"} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col">
        {isOwner && (
          <TabsList className="mx-4 grid grid-cols-2">
            <TabsTrigger value="details">{t("staff.perm.tabDetails")}</TabsTrigger>
            <TabsTrigger value="access">{t("staff.perm.tabAccess")}</TabsTrigger>
          </TabsList>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          <TabsContent value="details" className="mt-0">{detailsTab}</TabsContent>
          {isOwner && <TabsContent value="access" className="mt-0">{accessTab}</TabsContent>}
        </div>
      </Tabs>
      <div className="border-t bg-card p-4">
        <Button type="submit" disabled={formState.isSubmitting} className="w-full">
          {formState.isSubmitting && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
          {t("inventory.save")}
        </Button>
      </div>
    </form>
  );
}
