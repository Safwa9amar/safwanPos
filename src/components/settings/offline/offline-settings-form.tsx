"use client";

import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Info, Loader2 } from "lucide-react";

import { saveOfflineSettings } from "@/app/settings/offline/actions";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { useAuth } from "@/context/auth-context";
import { useSync } from "@/context/sync-context";
import { useQueueApiCall } from "@/hooks/use-queue-api-call";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import { setMeta } from "@/lib/offline/db";
import { OFFLINE_HOURS_SNAP_KEY, offlineHoursAfter, offlineHoursBody, offlineHoursPatch, type OfflineHoursInput } from "@/lib/offline/offline-hours-call";
import { validateOfflineLimits, type OfflineSettings } from "@/lib/offline/offline-limits";
import type { SyncLimits } from "@/lib/offline/types";
import { usePermission } from "@/hooks/use-permission";

// The same rules as blink-server (see `validateOfflineLimits`); the messages are translation keys.
const LimitsSchema = z
  .object({ warn_h: z.number({ invalid_type_error: "settings.offline.error.not_whole" }), block_h: z.number({ invalid_type_error: "settings.offline.error.not_whole" }) })
  .superRefine((v, ctx) => {
    const errors = validateOfflineLimits(v.warn_h, v.block_h);
    if (errors.warn_h) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["warn_h"], message: errors.warn_h });
    if (errors.block_h) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["block_h"], message: errors.block_h });
  });

type FormValues = z.infer<typeof LimitsSchema>;

export function OfflineSettingsForm({ settings }: { settings: OfflineSettings }) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { user } = useAuth();
  const { db, syncNow } = useSync();
  const queueApiCall = useQueueApiCall();
  const current = settings;
  const [resetting, setResetting] = useState(false);
  const canEdit = usePermission("settings");
  const defaults = current.defaults;
  const { warn_h: defWarn, block_h: defBlock } = defaults;

  const form = useForm<FormValues>({
    resolver: zodResolver(LimitsSchema),
    defaultValues: { warn_h: settings.warn_h, block_h: settings.block_h },
  });
  const { formState, register, handleSubmit, reset } = form;
  const busy = formState.isSubmitting || resetting;

  /** The new numbers apply on this till at once: the banners read `limits` from the local database, not from Blink. */
  const keepLocally = async (limits: SyncLimits) => {
    if (!db) return;
    try {
      await setMeta(db, "limits", { warn_h: limits.warn_h, block_h: limits.block_h } satisfies SyncLimits);
      syncNow();
    } catch {
      // The next heartbeat brings the same numbers.
    }
  };

  // A fresh answer (or the change just saved) arrives after the first render: show it unless the person is typing.
  useEffect(() => {
    if (!formState.isDirty) reset({ warn_h: settings.warn_h, block_h: settings.block_h });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.warn_h, settings.block_h]);

  /** Online: the same server action as before. Offline (or the network fails): `PUT /pos/settings/offline` is queued and the page shows the change at once. */
  const apply = async (input: OfflineHoursInput) => {
    const result = await queueApiCall({
      method: "PUT",
      path: "/pos/settings/offline",
      body: offlineHoursBody(input),
      label: { key: "settings.offline.sync_label" },
      direct: () => saveOfflineSettings(input),
      optimistic: offlineHoursPatch(input, defaults),
      invalidates: [OFFLINE_HOURS_SNAP_KEY],
      minRole: "perm:settings",
    });
    if (result.status === "failed") {
      toast({
        variant: "destructive",
        title: t("settings.offline.saveFailed"),
        description: result.code === "forbidden" ? t("settings.offline.forbidden") : result.error || t("errors.unknown"),
      });
      return;
    }
    // What the till uses from now on: Blink's answer when it ran online, otherwise what was typed.
    const saved = result.status === "done" ? (result.result as { settings?: OfflineSettings } | null)?.settings : undefined;
    const after = saved ? { warn_h: saved.warn_h, block_h: saved.block_h } : offlineHoursAfter(input, defaults);
    reset({ warn_h: after.warn_h, block_h: after.block_h });
    await keepLocally({ warn_h: after.warn_h, block_h: after.block_h });
    toast(
      result.status === "queued"
        ? { title: t("settings.offline.savedOffline"), description: t("settings.offline.savedOfflineDescription") }
        : { title: t("settings.offline.saved"), description: t("settings.offline.savedDescription") }
    );
  };

  const onSubmit = (data: FormValues) => apply({ warn_h: data.warn_h, block_h: data.block_h });
  const onReset = async () => {
    setResetting(true);
    try {
      await apply({ reset: true });
    } finally {
      setResetting(false);
    }
  };

  const atDefaults = !current.custom && form.watch("warn_h") === defWarn && form.watch("block_h") === defBlock;

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-6" noValidate>
      <div>
        <h3 className="text-lg font-medium">{t("settings.offline.limitsTitle")}</h3>
        <Separator className="my-2" />
        <div className="grid md:grid-cols-2 gap-6 mt-4">
          <div className="space-y-2">
            <Label htmlFor="warn_h">{t("settings.offline.warnLabel")}</Label>
            <div className="flex items-center gap-2">
              <Input id="warn_h" type="number" inputMode="numeric" step={1} min={1} dir="ltr" className="max-w-[8rem]" disabled={!canEdit} aria-invalid={Boolean(formState.errors.warn_h)} {...register("warn_h", { valueAsNumber: true })} />
              <span className="text-sm text-muted-foreground">{t("settings.offline.hours")}</span>
            </div>
            <p className="text-sm text-muted-foreground">{t("settings.offline.warnHelp")}</p>
            {formState.errors.warn_h?.message && (
              <p className="text-sm font-medium text-destructive" role="alert">
                {t(formState.errors.warn_h.message)}
              </p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="block_h">{t("settings.offline.blockLabel")}</Label>
            <div className="flex items-center gap-2">
              <Input id="block_h" type="number" inputMode="numeric" step={1} min={2} dir="ltr" className="max-w-[8rem]" disabled={!canEdit} aria-invalid={Boolean(formState.errors.block_h)} {...register("block_h", { valueAsNumber: true })} />
              <span className="text-sm text-muted-foreground">{t("settings.offline.hours")}</span>
            </div>
            <p className="text-sm text-muted-foreground">{t("settings.offline.blockHelp")}</p>
            {formState.errors.block_h?.message && (
              <p className="text-sm font-medium text-destructive" role="alert">
                {t(formState.errors.block_h.message)}
              </p>
            )}
          </div>
        </div>
        <p className="mt-4 text-sm text-muted-foreground">
          {current.custom ? t("settings.offline.usingCustom", { warn: current.warn_h, block: current.block_h }) : t("settings.offline.usingDefault")}{" "}
          {t("settings.offline.defaultsAre", { warn: defWarn, block: defBlock })}
        </p>
      </div>

      <Alert>
        <Info className="h-4 w-4" />
        <AlertDescription>{t("settings.offline.reachNote")}</AlertDescription>
      </Alert>

      {canEdit ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={busy}>
            {formState.isSubmitting && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
            {t("inventory.save")}
          </Button>
          <Button type="button" variant="outline" disabled={busy || atDefaults} onClick={onReset}>
            {resetting && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
            {t("settings.offline.reset", { warn: defWarn, block: defBlock })}
          </Button>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t("settings.offline.readOnly")}</p>
      )}
    </form>
  );
}
