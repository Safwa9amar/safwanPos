"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Loader2 } from "lucide-react";

import { upsertStaff } from "@/app/settings/users/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import type { StaffMember, StaffRole } from "@/lib/blink/types/settings";

const StaffFormSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  role: z.enum(["manager", "cashier", "repair"]),
  pin: z.string().optional(),
  isActive: z.boolean(),
});
type StaffFormValues = z.infer<typeof StaffFormSchema>;

export function StaffForm({ member, onFinished }: { member: StaffMember | null; onFinished: () => void }) {
  const { t } = useTranslation();
  const { toast } = useToast();

  const form = useForm<StaffFormValues>({
    resolver: zodResolver(StaffFormSchema),
    defaultValues: {
      name: member?.name ?? "",
      role: member?.role ?? "cashier",
      pin: "",
      isActive: member?.isActive ?? true,
    },
  });
  const { formState, register, handleSubmit, setValue, watch } = form;

  const onSubmit = async (data: StaffFormValues) => {
    // Client-side PIN rule so the message is localised; the server checks again.
    if (!member && !data.pin) {
      form.setError("pin", { type: "manual", message: t("staff.pinRequired") });
      return;
    }
    if (data.pin && !/^\d{4,6}$/.test(data.pin)) {
      form.setError("pin", { type: "manual", message: t("staff.pinInvalid") });
      return;
    }

    const formData = new FormData();
    if (member) formData.append("id", member.id);
    formData.append("name", data.name);
    formData.append("role", data.role);
    if (data.pin) formData.append("pin", data.pin);
    if (member) formData.append("isActive", String(data.isActive));

    const result = await upsertStaff(formData);
    if (result.success) {
      toast({ title: member ? t("staff.updateSuccess") : t("staff.createSuccess") });
      onFinished();
    } else if (result.errors) {
      Object.entries(result.errors).forEach(([field, messages]) => {
        if (messages?.length) form.setError(field as keyof StaffFormValues, { type: "manual", message: messages[0] });
      });
    } else {
      toast({ variant: "destructive", title: t("staff.saveFailed"), description: result.error });
    }
  };

  const roles: StaffRole[] = ["manager", "cashier", "repair"];

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="staff-name">{t("staff.name")}</Label>
        <Input id="staff-name" {...register("name")} />
        {formState.errors.name && <p className="text-sm text-destructive">{formState.errors.name.message}</p>}
      </div>

      <div className="space-y-2">
        <Label htmlFor="staff-role">{t("staff.role")}</Label>
        <Select value={watch("role")} onValueChange={(value: StaffRole) => setValue("role", value)}>
          <SelectTrigger id="staff-role">
            <SelectValue placeholder={t("staff.selectRole")} />
          </SelectTrigger>
          <SelectContent>
            {roles.map((role) => (
              <SelectItem key={role} value={role}>
                {t(`staff.roles.${role}` as any)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">{t(`staff.roleHelp.${watch("role")}` as any)}</p>
      </div>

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
        <div className="flex items-center justify-between rounded-lg border p-3">
          <div className="space-y-0.5">
            <Label htmlFor="staff-active">{t("staff.active")}</Label>
            <p className="text-xs text-muted-foreground">{t("staff.activeHelp")}</p>
          </div>
          <Switch
            id="staff-active"
            checked={watch("isActive")}
            onCheckedChange={(checked) => setValue("isActive", checked)}
          />
        </div>
      )}

      <Button type="submit" disabled={formState.isSubmitting} className="w-full !mt-8">
        {formState.isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        {t("inventory.save")}
      </Button>
    </form>
  );
}
