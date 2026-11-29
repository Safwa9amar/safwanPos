"use client";

import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { CheckCircle2, Loader2, Search, TriangleAlert } from "lucide-react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { inviteRider, lookupRider } from "@/app/store/riders/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import type { ApiRiderLookup, ApiStoreDriver } from "@/lib/blink/types/riders";
import { formatDzPhone, isFullLocalPhone, isOnTeam, toIntlPhone } from "@/lib/riders";
import { PersonAvatar } from "./person-avatar";
import { vehicleLabel } from "./driver-row";

type Tx = (k: string, o?: Record<string, unknown>) => string;

const Schema = z.object({ phone: z.string().refine(isFullLocalPhone, "phone") });
type Values = z.infer<typeof Schema>;

/**
 * "Add New Rider": search a Blink rider by phone, then invite them. They join the store once they
 * accept the invitation in the rider app (until then they sit in "Pending invitations").
 */
export function AddRiderDialog({
  open,
  onClose,
  drivers,
  onInvited,
}: {
  open: boolean;
  onClose: () => void;
  drivers: ApiStoreDriver[];
  onInvited: (d: ApiStoreDriver) => void;
}) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  const { toast } = useToast();
  const [rider, setRider] = useState<ApiRiderLookup | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [invited, setInvited] = useState<ApiStoreDriver | null>(null);
  const [searching, setSearching] = useState(false);
  const [inviting, setInviting] = useState(false);

  const form = useForm<Values>({ resolver: zodResolver(Schema), defaultValues: { phone: "" }, mode: "onChange" });

  const reset = () => {
    form.reset({ phone: "" });
    setRider(null);
    setNotFound(false);
    setLookupError(null);
    setInvited(null);
  };
  const close = () => {
    onClose();
    reset();
  };

  const onSearch = form.handleSubmit(async ({ phone }) => {
    setSearching(true);
    setRider(null);
    setNotFound(false);
    setLookupError(null);
    const res = await lookupRider(toIntlPhone(phone));
    setSearching(false);
    if ("rider" in res) setRider(res.rider);
    else if (res.status === 404) setNotFound(true);
    else setLookupError(res.error);
  });

  const onInvite = async () => {
    if (!rider) return;
    setInviting(true);
    const res = await inviteRider(rider.id);
    setInviting(false);
    if ("error" in res) {
      toast({ variant: "destructive", title: tx("riders.invite_failed"), description: res.error });
      return;
    }
    setInvited(res.driver);
    onInvited(res.driver);
  };

  const onTeam = rider ? isOnTeam(drivers, rider) : false;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="sm:max-w-md">
        {invited ? (
          <div className="flex flex-col items-center gap-3 py-4 text-center">
            <CheckCircle2 className="h-14 w-14 text-success" />
            <DialogHeader className="items-center text-center">
              <DialogTitle>{tx("riders.invited_heading")}</DialogTitle>
              <DialogDescription>{tx("riders.invited_sub", { name: invited.full_name })}</DialogDescription>
            </DialogHeader>
            <div className="flex w-full items-center gap-3 rounded-xl bg-muted/50 p-3 text-start">
              <PersonAvatar name={invited.full_name} uri={invited.avatar} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{invited.full_name}</p>
                <p className="text-xs text-muted-foreground" dir="ltr">
                  {formatDzPhone(invited.phone)}
                </p>
              </div>
              <span className="rounded-full bg-warning/20 px-2 py-0.5 text-xs font-medium">{tx("riders.pending")}</span>
            </div>
            <div className="flex w-full gap-2">
              <Button variant="outline" className="flex-1" onClick={close}>
                {tx("riders.back_to_list")}
              </Button>
              <Button className="flex-1" onClick={reset}>
                {tx("riders.add_another")}
              </Button>
            </div>
          </div>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{tx("riders.add_title")}</DialogTitle>
              <DialogDescription>{tx("riders.add_intro")}</DialogDescription>
            </DialogHeader>
            <Form {...form}>
              <form onSubmit={onSearch} className="space-y-3">
                <FormField
                  control={form.control}
                  name="phone"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{tx("riders.form.phone")}</FormLabel>
                      <FormControl>
                        <div className="flex items-center gap-2">
                          <span className="rounded-md border bg-muted px-2 py-2 text-sm text-muted-foreground" dir="ltr">
                            +213
                          </span>
                          <Input
                            {...field}
                            dir="ltr"
                            inputMode="tel"
                            autoComplete="off"
                            placeholder="555 44 33 22"
                            onChange={(e) => {
                              field.onChange(e);
                              setRider(null);
                              setNotFound(false);
                              setLookupError(null);
                            }}
                          />
                        </div>
                      </FormControl>
                      <FormMessage>{form.formState.errors.phone ? tx("riders.errors.phone_invalid") : null}</FormMessage>
                    </FormItem>
                  )}
                />
                <Button type="submit" className="w-full" disabled={!form.formState.isValid || searching}>
                  {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                  {tx("riders.search_rider")}
                </Button>
              </form>
            </Form>

            {notFound && (
              <p className="flex items-start gap-2 rounded-xl bg-warning/15 p-3 text-sm">
                <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                {tx("riders.not_found_blink")}
              </p>
            )}
            {lookupError && <p className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{lookupError}</p>}

            {rider && (
              <div className="space-y-3">
                <p className="text-sm font-semibold text-success">{tx("riders.rider_found")}</p>
                <div className="flex items-center gap-3 rounded-2xl border border-success/50 bg-success/10 p-3">
                  <PersonAvatar name={rider.name} uri={rider.avatar} className="h-12 w-12" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-bold">{rider.name}</p>
                    <p className="text-xs text-muted-foreground" dir="ltr">
                      {formatDzPhone(rider.phone)}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {[vehicleLabel(tx, rider.vehicle_type), tx("riders.deliveries_count", { count: rider.deliveries })]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  <CheckCircle2 className="h-6 w-6 shrink-0 text-success" />
                </div>
                {onTeam && <p className="text-sm text-muted-foreground">{tx("riders.already_on_team")}</p>}
                <Button className="w-full" onClick={() => void onInvite()} disabled={inviting || onTeam}>
                  {inviting && <Loader2 className="h-4 w-4 animate-spin" />}
                  {tx("riders.send_invitation")}
                </Button>
              </div>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
