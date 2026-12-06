"use client";

import { useEffect, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Trash2 } from "lucide-react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { removeDriver, updateDriver } from "@/app/store/riders/actions";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useCanActOnline } from "@/hooks/use-can-act-online";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import type { ApiStoreDriver, UpdateDriverBody } from "@/lib/blink/types/riders";
import { formatDzPhone, isFullLocalPhone, toIntlPhone } from "@/lib/riders";
import { DriverStatusBadge, vehicleLabel } from "./driver-row";
import { PersonAvatar } from "./person-avatar";

type Tx = (k: string, o?: Record<string, unknown>) => string;

const VEHICLES = ["motorbike", "car", "bicycle"] as const;
const NONE = "none";

const Schema = z.object({
  full_name: z.string().trim().min(1, "name"),
  phone: z.string().refine(isFullLocalPhone, "phone"),
  vehicle_type: z.string(),
  plate_number: z.string().max(40),
  notes: z.string().max(500),
});
type Values = z.infer<typeof Schema>;

/** Manage one driver: availability switch, notes, edit (own drivers) and remove / cancel the invitation. */
export function DriverDialog({
  driver,
  onClose,
  onSaved,
  onRemoved,
}: {
  driver: ApiStoreDriver | null;
  onClose: () => void;
  onSaved: (d: ApiStoreDriver) => void;
  onRemoved: (id: string) => void;
}) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  const { toast } = useToast();
  const [saving, setSaving] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removing, setRemoving] = useState(false);

  const form = useForm<Values>({
    resolver: zodResolver(Schema),
    defaultValues: { full_name: "", phone: "", vehicle_type: NONE, plate_number: "", notes: "" },
  });
  const online = useCanActOnline();
  const id = driver?.id;
  useEffect(() => {
    if (!driver) return;
    form.reset({
      full_name: driver.full_name,
      phone: driver.phone ?? "",
      vehicle_type: driver.vehicle_type ?? NONE,
      plate_number: driver.plate_number ?? "",
      notes: driver.notes ?? "",
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (!driver) return null;
  const invited = driver.status === "invited";
  const external = driver.kind === "external";
  const fail = (e: string) => toast({ variant: "destructive", title: tx("riders.action_failed"), description: e });

  const save = async (patch: UpdateDriverBody, done?: string) => {
    setSaving(true);
    const res = await updateDriver(driver.id, patch);
    setSaving(false);
    if ("error" in res) {
      fail(res.error);
      return false;
    }
    onSaved(res.driver);
    if (done) toast({ title: done });
    return true;
  };

  const onSubmit = form.handleSubmit(async (v) => {
    // A Blink rider's identity comes from their account: only the notes are editable.
    const patch: UpdateDriverBody = external
      ? {
          full_name: v.full_name.trim(),
          phone: toIntlPhone(v.phone),
          vehicle_type: v.vehicle_type === NONE ? null : v.vehicle_type,
          plate_number: v.plate_number.trim() || null,
          notes: v.notes.trim() || null,
        }
      : { notes: v.notes.trim() || null };
    if (await save(patch, tx("riders.saved"))) onClose();
  });

  const doRemove = async () => {
    setRemoving(true);
    const res = await removeDriver(driver.id);
    setRemoving(false);
    setConfirmRemove(false);
    if ("error" in res) return fail(res.error);
    onRemoved(driver.id);
    onClose();
  };

  return (
    <>
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{external ? tx("riders.edit_title") : tx("riders.edit_rider_title")}</DialogTitle>
            <DialogDescription className="sr-only">{driver.full_name}</DialogDescription>
          </DialogHeader>

          <div className="flex items-center gap-3 rounded-2xl bg-muted/50 p-3">
            <PersonAvatar name={driver.full_name} uri={driver.avatar} className="h-14 w-14" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-bold">{driver.full_name}</p>
              <p className="text-xs text-muted-foreground" dir="ltr">
                {formatDzPhone(driver.phone)}
              </p>
              <p className="text-xs text-muted-foreground">
                {tx("riders.deliveries_completed", { count: driver.deliveries })}
              </p>
            </div>
            <DriverStatusBadge driver={driver} />
          </div>

          <div className="flex items-center justify-between gap-3 rounded-2xl border p-3">
            <div className="min-w-0">
              <p className="font-medium">{invited ? tx("riders.status.invited") : tx("riders.available")}</p>
              <p className="text-xs text-muted-foreground">{invited ? tx("riders.awaiting_accept") : tx("riders.available_sub")}</p>
            </div>
            <Switch
              disabled={invited || saving || !online}
              checked={driver.status === "active"}
              onCheckedChange={(on) => void save({ status: on ? "active" : "inactive" })}
              aria-label={tx("riders.available")}
            />
          </div>

          {!invited && (
            <Form {...form}>
              <form onSubmit={onSubmit} className="space-y-3">
                {external ? (
                  <>
                    <FormField
                      control={form.control}
                      name="full_name"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{tx("riders.form.full_name")}</FormLabel>
                          <FormControl>
                            <Input {...field} placeholder={tx("riders.form.full_name_ph")} />
                          </FormControl>
                          <FormMessage>{form.formState.errors.full_name ? tx("riders.errors.name_required") : null}</FormMessage>
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="phone"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{tx("riders.form.phone")}</FormLabel>
                          <FormControl>
                            <Input {...field} dir="ltr" inputMode="tel" />
                          </FormControl>
                          <FormMessage>{form.formState.errors.phone ? tx("riders.errors.phone_invalid") : null}</FormMessage>
                        </FormItem>
                      )}
                    />
                    <div className="grid grid-cols-2 gap-3">
                      <FormField
                        control={form.control}
                        name="vehicle_type"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{tx("riders.form.vehicle_type")}</FormLabel>
                            <Select value={field.value} onValueChange={field.onChange}>
                              <FormControl>
                                <SelectTrigger>
                                  <SelectValue />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                <SelectItem value={NONE}>{tx("riders.no_vehicle")}</SelectItem>
                                {VEHICLES.map((v) => (
                                  <SelectItem key={v} value={v}>
                                    {vehicleLabel(tx, v)}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name="plate_number"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{tx("riders.form.plate")}</FormLabel>
                            <FormControl>
                              <Input {...field} dir="ltr" />
                            </FormControl>
                          </FormItem>
                        )}
                      />
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-muted-foreground">{tx("riders.blink_readonly")}</p>
                )}
                <FormField
                  control={form.control}
                  name="notes"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        {tx("riders.form.dispatch_notes")}{" "}
                        <span className="text-xs font-normal text-muted-foreground">({tx("riders.form.internal_only")})</span>
                      </FormLabel>
                      <FormControl>
                        <Textarea {...field} rows={3} placeholder={tx("riders.form.notes_ph")} />
                      </FormControl>
                    </FormItem>
                  )}
                />
                <Button type="submit" className="w-full" disabled={saving || !online}>
                  {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                  {tx("riders.save_changes")}
                </Button>
              </form>
            </Form>
          )}

          <Button variant="outline" className="w-full text-destructive hover:text-destructive" disabled={!online} onClick={() => setConfirmRemove(true)}>
            <Trash2 className="h-4 w-4" />
            {invited ? tx("riders.cancel_invite") : tx("riders.remove")}
          </Button>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmRemove} onOpenChange={setConfirmRemove}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{invited ? tx("riders.cancel_invite_title") : tx("riders.remove_title")}</AlertDialogTitle>
            <AlertDialogDescription>{tx("riders.remove_body", { name: driver.full_name })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tx("riders.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={removing}
              onClick={(e) => {
                e.preventDefault();
                void doRemove();
              }}
            >
              {removing && <Loader2 className="h-4 w-4 animate-spin" />}
              {invited ? tx("riders.cancel_invite") : tx("riders.remove")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
