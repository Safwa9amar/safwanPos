"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Ban, Check, Link2, Loader2, Lock, Search, Trash2, UserPlus, Users, X } from "lucide-react";

import { actOnCustomer, getCustomers, removeCustomer, setVisibility } from "@/app/store/customers/actions";
import { PersonAvatar } from "@/components/riders/person-avatar";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import type {
  ApiStoreCustomer,
  ApiStoreCustomerList,
  StoreCustomerAction,
  StoreVisibility,
} from "@/lib/blink/types/private-customers";
import { customerErrorKey, isCustomerConflict, rowActions, type RowAction } from "@/lib/private-customers";
import { AddCustomerDialog, InviteDialog } from "./customer-dialogs";

type Tx = (k: string, o?: Record<string, unknown>) => string;

const EMPTY: ApiStoreCustomerList = {
  requests: [],
  customers: [],
  counts: { members: 0, requests: 0, blocked: 0 },
  pagination: { page: 1, limit: 20, total: 0 },
};

/** My Customers: the Private switch, access requests, members, add by phone and the invite link / QR. */
export function CustomersPageClient({
  storeName,
  initialVisibility,
  initialList,
  initialError,
}: {
  storeName: string;
  initialVisibility: StoreVisibility;
  initialList: ApiStoreCustomerList | null;
  initialError: string | null;
}) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  const { toast } = useToast();
  const [visibility, setVis] = useState(initialVisibility);
  const [list, setList] = useState(initialList ?? EMPTY);
  const [error, setError] = useState(initialError);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [more, setMore] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [switching, setSwitching] = useState(false);
  const [confirmVis, setConfirmVis] = useState<StoreVisibility | null>(null);
  const [confirmRow, setConfirmRow] = useState<{ row: ApiStoreCustomer; action: "remove" | "block" } | null>(null);
  const [adding, setAdding] = useState(false);
  const [inviting, setInviting] = useState(false);
  const searchRef = useRef(search);
  useEffect(() => {
    searchRef.current = search;
  }, [search]);

  const isPrivate = visibility === "private";

  const load = useCallback(async (q: string) => {
    setLoading(true);
    const res = await getCustomers(q, 1);
    setLoading(false);
    if (q !== searchRef.current) return; // typed on meanwhile
    if ("list" in res) {
      setList(res.list);
      setError(null);
    } else {
      setError(res.error);
    }
  }, []);

  // Debounced search; the first render already has the server's list.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const id = setTimeout(() => void load(search), 350);
    return () => clearTimeout(id);
  }, [search, load]);

  const loadMore = async () => {
    setMore(true);
    const res = await getCustomers(search, list.pagination.page + 1);
    setMore(false);
    if ("list" in res) {
      setList((cur) => {
        const seen = new Set(cur.customers.map((c) => c.id));
        return {
          ...res.list,
          requests: cur.requests,
          customers: [...cur.customers, ...res.list.customers.filter((c) => !seen.has(c.id))],
        };
      });
    }
  };

  const toggle = async (next: StoreVisibility) => {
    setConfirmVis(null);
    setSwitching(true);
    const res = await setVisibility(next);
    setSwitching(false);
    if ("error" in res) {
      toast({ variant: "destructive", title: tx("private_customers.err_generic_title"), description: res.error });
      return;
    }
    setVis(res.visibility);
    if (res.visibility === "private") void load(search);
  };

  const perform = async (row: ApiStoreCustomer, action: RowAction) => {
    setBusyId(row.id);
    const res =
      action === "remove" ? await removeCustomer(row.id) : await actOnCustomer(row.id, action as StoreCustomerAction, row.updated_at);
    setBusyId(null);
    if ("error" in res) {
      const key = customerErrorKey(res.code);
      toast({
        variant: "destructive",
        title: tx("private_customers.err_generic_title"),
        description: key ? tx(`private_customers.${key}`) : res.error,
      });
      // The list moved elsewhere (a 409): show the fresh one.
      if (isCustomerConflict(res.code)) void load(search);
      return;
    }
    const done = { approve: "approved", decline: "declined", remove: "removed", block: "blocked_done", unblock: "unblocked" }[action];
    toast({ title: tx(`private_customers.${done}`) });
    void load(search);
  };

  const confirmed = () => {
    if (!confirmRow) return;
    const { row, action } = confirmRow;
    setConfirmRow(null);
    void perform(row, action);
  };

  const hasMore = list.customers.length < list.pagination.total;

  return (
    <div className="mx-auto w-full max-w-3xl space-y-5 p-4 md:p-6">
      <div>
        <h1 className="text-2xl font-bold">{tx("private_customers.title")}</h1>
        <p className="text-sm text-muted-foreground">
          {isPrivate
            ? tx("private_customers.row_sub_private", { count: list.counts.members })
            : tx("private_customers.row_sub_public")}
        </p>
      </div>

      <Card>
        <CardContent className="flex items-center gap-3 p-4">
          <Lock className="h-5 w-5 shrink-0 text-primary" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{tx("private_customers.private_title")}</p>
            <p className="text-xs text-muted-foreground">{tx("private_customers.private_sub")}</p>
          </div>
          {switching ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Switch
              checked={isPrivate}
              onCheckedChange={(on) => setConfirmVis(on ? "private" : "public")}
              aria-label={tx("private_customers.private_title")}
            />
          )}
        </CardContent>
      </Card>

      {error && !isPrivate && <p className="rounded-2xl border border-destructive/40 p-3 text-sm text-destructive">{error}</p>}

      {isPrivate && (
        <>
          <div className="grid gap-2 sm:grid-cols-2">
            <Button variant="outline" onClick={() => setAdding(true)}>
              <UserPlus className="h-4 w-4" />
              {tx("private_customers.add_by_phone")}
            </Button>
            <Button variant="outline" onClick={() => setInviting(true)}>
              <Link2 className="h-4 w-4" />
              {tx("private_customers.link_qr")}
            </Button>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={tx("private_customers.search_ph")}
              className="ps-9"
            />
          </div>

          {error ? (
            <div className="space-y-2 rounded-2xl border border-destructive/40 p-6 text-center text-sm">
              <p className="text-muted-foreground">{error}</p>
              <Button size="sm" variant="outline" onClick={() => void load(search)}>
                {tx("riders.retry")}
              </Button>
            </div>
          ) : (
            <>
              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <h2 className="font-semibold">{tx("private_customers.requests")}</h2>
                  {list.counts.requests > 0 && <Badge>{list.counts.requests}</Badge>}
                </div>
                {list.requests.length === 0 ? (
                  <p className="rounded-2xl border border-dashed p-4 text-center text-sm text-muted-foreground">
                    {search ? tx("private_customers.no_results") : tx("private_customers.requests_empty")}
                  </p>
                ) : (
                  list.requests.map((r) => (
                    <CustomerRow key={r.id} row={r} busy={busyId === r.id} onAction={(a) => void perform(r, a)} onConfirm={(a) => setConfirmRow({ row: r, action: a })} />
                  ))
                )}
              </section>

              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <h2 className="font-semibold">{tx("private_customers.customers")}</h2>
                  <span className="text-xs text-muted-foreground">{list.counts.members + list.counts.blocked}</span>
                </div>
                {list.customers.length === 0 ? (
                  <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">
                    <Users className="h-7 w-7" />
                    {search ? tx("private_customers.no_results") : tx("private_customers.customers_empty")}
                  </div>
                ) : (
                  list.customers.map((c) => (
                    <CustomerRow key={c.id} row={c} busy={busyId === c.id} onAction={(a) => void perform(c, a)} onConfirm={(a) => setConfirmRow({ row: c, action: a })} />
                  ))
                )}
                {hasMore && (
                  <Button variant="outline" className="w-full" disabled={more} onClick={() => void loadMore()}>
                    {more && <Loader2 className="h-4 w-4 animate-spin" />}
                    {tx("private_customers.load_more")}
                  </Button>
                )}
                {loading && <Loader2 className="mx-auto h-4 w-4 animate-spin text-muted-foreground" />}
              </section>
            </>
          )}
        </>
      )}

      <AddCustomerDialog open={adding} onClose={() => setAdding(false)} onAdded={() => void load(search)} />
      <InviteDialog open={inviting} onClose={() => setInviting(false)} storeName={storeName} />

      <AlertDialog open={!!confirmVis} onOpenChange={(o) => !o && setConfirmVis(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmVis === "private" ? tx("private_customers.confirm_on_title") : tx("private_customers.confirm_off_title")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmVis === "private" ? tx("private_customers.confirm_on_body") : tx("private_customers.confirm_off_body")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tx("riders.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => confirmVis && void toggle(confirmVis)}>
              {confirmVis === "private" ? tx("private_customers.confirm_on_cta") : tx("private_customers.confirm_off_cta")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!confirmRow} onOpenChange={(o) => !o && setConfirmRow(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmRow?.action === "block" ? tx("private_customers.block_title") : tx("private_customers.remove_title")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmRow?.action === "block" ? tx("private_customers.block_body") : tx("private_customers.remove_body")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tx("riders.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={confirmed}
            >
              {confirmRow?.action === "block" ? tx("private_customers.block") : tx("private_customers.remove")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function CustomerRow({
  row,
  busy,
  onAction,
  onConfirm,
}: {
  row: ApiStoreCustomer;
  busy: boolean;
  onAction: (a: RowAction) => void;
  /** remove / block ask first. */
  onConfirm: (a: "remove" | "block") => void;
}) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  const blocked = row.status === "blocked";
  const name = row.name ?? row.phone_masked;
  return (
    <div className="flex items-center gap-3 rounded-2xl border bg-card p-3">
      <PersonAvatar name={name} uri={row.avatar} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="truncate font-semibold">{name}</p>
          {blocked && <Badge className="border-transparent bg-destructive/15 text-destructive">{tx("private_customers.blocked")}</Badge>}
        </div>
        <p className="truncate text-xs text-muted-foreground">
          <span dir="ltr">{row.phone_masked}</span>
          {row.on_blink ? ` · ${tx("private_customers.orders_count", { count: row.orders_count })}` : ` · ${tx("private_customers.not_on_blink")}`}
        </p>
      </div>
      {busy ? (
        <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
      ) : (
        <div className="flex shrink-0 items-center gap-1">
          {rowActions(row.status).map((a) => {
            switch (a) {
              case "approve":
                return (
                  <Button key={a} size="icon" className="h-8 w-8" onClick={() => onAction(a)} aria-label={tx("private_customers.approve")}>
                    <Check className="h-4 w-4" />
                  </Button>
                );
              case "decline":
                return (
                  <Button key={a} size="icon" variant="outline" className="h-8 w-8" onClick={() => onAction(a)} aria-label={tx("private_customers.decline")}>
                    <X className="h-4 w-4" />
                  </Button>
                );
              case "unblock":
                return (
                  <Button key={a} size="sm" variant="outline" onClick={() => onAction(a)}>
                    {tx("private_customers.unblock")}
                  </Button>
                );
              case "block":
                return (
                  <Button key={a} size="icon" variant="outline" className="h-8 w-8" onClick={() => onConfirm("block")} aria-label={tx("private_customers.block")}>
                    <Ban className="h-4 w-4" />
                  </Button>
                );
              case "remove":
                return (
                  <Button key={a} size="icon" variant="outline" className="h-8 w-8 text-destructive" onClick={() => onConfirm("remove")} aria-label={tx("private_customers.remove")}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                );
            }
          })}
        </div>
      )}
    </div>
  );
}
