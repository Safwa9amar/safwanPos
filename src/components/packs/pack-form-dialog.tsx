"use client";

import { useRef, useState } from "react";
import { ImagePlus, Loader2, Plus, Trash2, Truck, X } from "lucide-react";

import { createPack, updatePack, uploadPackImage } from "@/app/packs/actions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { useCurrency } from "@/hooks/use-currency";
import { useTranslation } from "@/hooks/use-translation";
import {
  MAX_DISCOUNT_PERCENT,
  clampDiscount,
  emptyDraft,
  isDraftValid,
  packChannels,
  packPricing,
  packToDraft,
  type Pack,
  type PackDraft,
  type PackItem,
  type PackProduct,
  type PriceMap,
} from "@/lib/blink/types/packs";
import { compressImage } from "@/lib/compress-image";

import { PackImage } from "./pack-image";
import { PackProductPicker, type ItemSelection } from "./pack-product-picker";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Editing this pack (else a new one). */
  pack: Pack | null;
  /** Prefill for a new pack (a suggested idea). */
  initial?: PackDraft | null;
  products: PackProduct[];
  /** Blink (online) selling prices. */
  prices: PriceMap;
  /** Till selling prices. */
  tillPrices: PriceMap;
  deliveryFee: number;
  /** After a successful save, with the status the server gave and the one before. */
  onSaved: (saved: Pack, before: Pack["status"] | undefined) => void;
  /** The pack changed on the server (409 stale): reload the list. */
  onStale: () => void;
}

export function PackFormDialog(props: Props) {
  // Remount per opening so the draft always starts from `pack` / `initial`.
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      {props.open && <PackFormBody key={props.pack?.id ?? "new"} {...props} />}
    </Dialog>
  );
}

function PackFormBody({ onOpenChange, pack, initial, products, prices, tillPrices, deliveryFee, onSaved, onStale }: Props) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { formatCurrency } = useCurrency();
  const fileRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<PackDraft>(() => (pack ? packToDraft(pack) : (initial ?? emptyDraft())));
  const [picking, setPicking] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [discountText, setDiscountText] = useState(String(draft.discountPercent || 10));
  const [posDiscountText, setPosDiscountText] = useState(draft.posDiscountPercent == null ? "" : String(draft.posDiscountPercent));
  const [channelError, setChannelError] = useState(false);
  const productMap = new Map(products.map((p) => [p.id, p]));

  const patch = (p: Partial<PackDraft>) => setDraft((d) => ({ ...d, ...p }));
  const patchItem = (productId: string, p: Partial<PackItem>) =>
    patch({ items: draft.items.map((i) => (i.productId === productId ? { ...i, ...p } : i)) });

  const pricing = packPricing(draft.items, draft.discountEnabled, draft.discountPercent, prices);
  const delivery = draft.freeDelivery ? 0 : deliveryFee;
  const channels = packChannels(draft, tillPrices, prices);
  const noChannel = !draft.sellOnline && !draft.sellPos;
  const valid = isDraftValid({ ...draft, sellOnline: true });

  const onPick = (selection: ItemSelection) => {
    patch({
      items: Object.entries(selection).map(([productId, quantity]) => {
        const prev = draft.items.find((i) => i.productId === productId);
        return prev
          ? { ...prev, quantity }
          : { productId, quantity, qtyPromoEnabled: false, buyQty: 2, getQty: 1 };
      }),
    });
    setPicking(false);
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const dataUrl = await compressImage(file, 1280, 0.8);
      const res = await uploadPackImage(dataUrl);
      if (res.ok) patch({ image: res.data });
      else toast({ variant: "destructive", title: t("packs.error_title"), description: res.error });
    } catch {
      toast({ variant: "destructive", title: t("packs.error_title"), description: t("packs.image_error") });
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const submit = async () => {
    if (!valid || saving) return;
    if (noChannel) {
      setChannelError(true);
      return;
    }
    setSaving(true);
    try {
      const res = pack ? await updatePack(pack.id, draft, pack.updatedAt) : await createPack(draft);
      if (res.ok) {
        onSaved(res.data, pack?.status);
        onOpenChange(false);
      } else if (res.code === "stale") {
        toast({ variant: "destructive", title: t("packs.stale_title"), description: t("packs.stale_msg") });
        onStale();
        onOpenChange(false);
      } else if (res.code === "channel") {
        setChannelError(true);
      } else {
        toast({
          variant: "destructive",
          title: t("packs.error_title"),
          description: res.code === "forbidden" ? t("packs.forbidden") : res.error,
        });
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <DialogContent className="flex max-h-[min(90dvh,calc(var(--vvh,100dvh)-1rem))] w-[calc(100vw-1.5rem)] flex-col sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>{pack ? t("packs.edit_bundle") : t("packs.new_bundle")}</DialogTitle>
        <DialogDescription>{t("packs.description")}</DialogDescription>
      </DialogHeader>

      {picking ? (
        <PackProductPicker
          products={products}
          initial={Object.fromEntries(draft.items.map((i) => [i.productId, i.quantity]))}
          onConfirm={onPick}
          onCancel={() => setPicking(false)}
        />
      ) : (
        <>
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto pe-1">
            <div className="space-y-2">
              <Label htmlFor="pack-name">{t("packs.bundle_name")}</Label>
              <Input
                id="pack-name"
                value={draft.name}
                onChange={(e) => patch({ name: e.target.value })}
                placeholder={t("packs.bundle_name_ph")}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="pack-desc">{t("packs.description_label")}</Label>
              <Textarea
                id="pack-desc"
                rows={2}
                value={draft.description}
                onChange={(e) => patch({ description: e.target.value })}
                placeholder={t("packs.description_ph")}
              />
            </div>

            <div className="space-y-2">
              <Label>{t("packs.bundle_image")}</Label>
              <div className="flex items-center gap-3">
                <PackImage src={draft.image} alt={draft.name} className="h-16 w-16" />
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => onFile(e.target.files?.[0])}
                  />
                  <Button type="button" variant="outline" size="sm" disabled={uploading} onClick={() => fileRef.current?.click()}>
                    {uploading ? (
                      <Loader2 className="me-1.5 h-4 w-4 animate-spin" aria-hidden />
                    ) : (
                      <ImagePlus className="me-1.5 h-4 w-4" aria-hidden />
                    )}
                    {draft.image ? t("packs.change_image") : t("packs.upload_image")}
                  </Button>
                  {draft.image && (
                    <Button type="button" variant="ghost" size="sm" aria-label={t("packs.remove")} onClick={() => patch({ image: null })}>
                      <X className="h-4 w-4" aria-hidden />
                    </Button>
                  )}
                  <span className="text-xs text-muted-foreground">{t("packs.bundle_image_sub")}</span>
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>{t("packs.bundle_items")}</Label>
                <Button type="button" size="sm" variant="outline" onClick={() => setPicking(true)}>
                  <Plus className="me-1.5 h-3.5 w-3.5" aria-hidden />
                  {draft.items.length ? t("packs.add") : t("packs.add_items")}
                </Button>
              </div>
              {draft.items.length === 0 ? (
                <div className="rounded-lg border border-dashed p-6 text-center">
                  <p className="text-sm font-medium">{t("packs.no_items")}</p>
                  <p className="text-xs text-muted-foreground">{t("packs.no_items_desc")}</p>
                </div>
              ) : (
                <div className="space-y-2">
                  {draft.items.map((it) => {
                    const product = productMap.get(it.productId);
                    return (
                      <div key={it.productId} className="space-y-2 rounded-lg border p-3">
                        <div className="flex flex-wrap items-center gap-3">
                          <PackImage src={product?.image} alt={product?.name ?? ""} className="h-10 w-10" />
                          <div className="min-w-[8rem] flex-1">
                            <p className="truncate text-sm font-medium">{product?.name ?? it.productId}</p>
                            <p className="text-xs text-muted-foreground">
                              {t("packs.price_each", { price: formatCurrency(prices[it.productId] ?? 0) })}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <Label htmlFor={`qty-${it.productId}`} className="text-xs text-muted-foreground">
                              {t("packs.qty")}
                            </Label>
                            <Input
                              id={`qty-${it.productId}`}
                              type="number"
                              min={1}
                              step={1}
                              inputMode="numeric"
                              dir="ltr"
                              className="h-8 w-16 text-center"
                              value={it.quantity}
                              onChange={(e) => patchItem(it.productId, { quantity: Math.max(1, parseInt(e.target.value, 10) || 1) })}
                            />
                          </div>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8 text-destructive hover:text-destructive"
                            aria-label={t("packs.remove")}
                            onClick={() => patch({ items: draft.items.filter((i) => i.productId !== it.productId) })}
                          >
                            <Trash2 className="h-4 w-4" aria-hidden />
                          </Button>
                        </div>
                        <div className="flex flex-wrap items-center gap-3">
                          <Switch
                            id={`promo-${it.productId}`}
                            checked={it.qtyPromoEnabled}
                            onCheckedChange={(v) => patchItem(it.productId, { qtyPromoEnabled: v })}
                          />
                          <Label htmlFor={`promo-${it.productId}`} className="text-sm">
                            {t("packs.qty_promotion")}
                          </Label>
                          {it.qtyPromoEnabled && (
                            <div className="flex items-center gap-2 text-sm" dir="ltr">
                              <span>{t("packs.buy")}</span>
                              <Input
                                type="number"
                                min={1}
                                inputMode="numeric"
                                className="h-8 w-14 text-center"
                                value={it.buyQty}
                                onChange={(e) => patchItem(it.productId, { buyQty: Math.max(1, parseInt(e.target.value, 10) || 1) })}
                              />
                              <span>{t("packs.get_free")}</span>
                              <Input
                                type="number"
                                min={1}
                                inputMode="numeric"
                                className="h-8 w-14 text-center"
                                value={it.getQty}
                                onChange={(e) => patchItem(it.productId, { getQty: Math.max(1, parseInt(e.target.value, 10) || 1) })}
                              />
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="space-y-3 rounded-lg border p-3">
              <p className="text-sm font-semibold">{t("packs.channels_title")}</p>

              <div className="space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <Label htmlFor="pack-sell-pos">{t("packs.channel_pos")}</Label>
                    <p className="text-xs text-muted-foreground">{t("packs.channel_pos_sub")}</p>
                  </div>
                  <Switch
                    id="pack-sell-pos"
                    checked={draft.sellPos}
                    onCheckedChange={(v) => {
                      setChannelError(false);
                      patch({ sellPos: v });
                    }}
                  />
                </div>
                {draft.sellPos && (
                  <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label htmlFor="pack-pos-discount" className="text-xs">
                        {t("packs.pos_discount_label")}
                      </Label>
                      <Input
                        id="pack-pos-discount"
                        type="number"
                        min={0}
                        max={MAX_DISCOUNT_PERCENT}
                        inputMode="numeric"
                        dir="ltr"
                        className="h-8 w-24 text-center"
                        value={posDiscountText}
                        onChange={(e) => {
                          setPosDiscountText(e.target.value);
                          const n = parseInt(e.target.value, 10);
                          patch({ posDiscountPercent: e.target.value.trim() === "" || Number.isNaN(n) ? null : clampDiscount(n) });
                        }}
                        onBlur={() => setPosDiscountText(draft.posDiscountPercent == null ? "" : String(draft.posDiscountPercent))}
                      />
                      <p className="text-xs text-muted-foreground">
                        {pricing.percent > 0
                          ? t("packs.pos_discount_same", { percent: pricing.percent })
                          : t("packs.pos_discount_same_none")}
                      </p>
                    </div>
                    <div className="text-sm sm:text-end">
                      <p className="text-xs text-muted-foreground">{t("packs.till_price_live")}</p>
                      <p className="font-semibold tabular-nums whitespace-nowrap">{formatCurrency(channels.pos.price)}</p>
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-2 border-t pt-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <Label htmlFor="pack-sell-online">{t("packs.channel_online")}</Label>
                    <p className="text-xs text-muted-foreground">{t("packs.channel_online_sub")}</p>
                  </div>
                  <Switch
                    id="pack-sell-online"
                    checked={draft.sellOnline}
                    onCheckedChange={(v) => {
                      setChannelError(false);
                      patch(v ? { sellOnline: true } : { sellOnline: false, freeDelivery: false });
                    }}
                  />
                </div>
                {draft.sellOnline && (
                  <>
                    <div className="text-sm">
                      <p className="text-xs text-muted-foreground">{t("packs.online_price_live")}</p>
                      <p className="font-semibold tabular-nums whitespace-nowrap">{formatCurrency(channels.online.price)}</p>
                    </div>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <Label htmlFor="pack-free-delivery" className="flex items-center gap-1.5">
                    <Truck className="h-4 w-4" aria-hidden />
                    {t("packs.free_delivery")}
                  </Label>
                  <p className="text-xs text-muted-foreground">{t("packs.free_delivery_sub")}</p>
                </div>
                <Switch
                  id="pack-free-delivery"
                  checked={draft.freeDelivery}
                  onCheckedChange={(v) => patch({ freeDelivery: v })}
                />
              </div>
              {draft.freeDelivery && (
                <p className="rounded-md bg-warning/15 px-3 py-2 text-xs">{t("packs.review_notice")}</p>
              )}
                  </>
                )}
              </div>

              {(channelError || noChannel) && (
                <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive">
                  {t("packs.channel_required")}
                </p>
              )}
            </div>

            <div className="space-y-3 rounded-lg border p-3">
              <p className="text-sm font-semibold">{t("packs.pack_promotion")}</p>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <Label htmlFor="pack-discount">{t("packs.apply_discount")}</Label>
                  <p className="text-xs text-muted-foreground">{t("packs.apply_discount_sub")}</p>
                </div>
                <div className="flex items-center gap-2">
                  {draft.discountEnabled && (
                    <Input
                      type="number"
                      min={1}
                      max={MAX_DISCOUNT_PERCENT}
                      inputMode="numeric"
                      dir="ltr"
                      aria-label={t("packs.discount_percent_label")}
                      className="h-8 w-16 text-center"
                      value={discountText}
                      onChange={(e) => {
                        setDiscountText(e.target.value);
                        patch({ discountPercent: clampDiscount(parseInt(e.target.value, 10) || 0) });
                      }}
                      onBlur={() => setDiscountText(String(draft.discountPercent))}
                    />
                  )}
                  <Switch
                    id="pack-discount"
                    checked={draft.discountEnabled}
                    disabled={draft.items.length === 0}
                    onCheckedChange={(v) => patch({ discountEnabled: v })}
                  />
                </div>
              </div>
              {draft.items.length === 0 && (
                <p className="text-xs text-muted-foreground">{t("packs.add_items_first")}</p>
              )}
            </div>

            <div className="space-y-1.5 rounded-lg bg-muted p-3 text-sm">
              <p className="font-semibold">{t("packs.pack_summary")}</p>
              <SummaryRow label={t("packs.original_price")} value={formatCurrency(pricing.original)} />
              {pricing.percent > 0 && (
                <SummaryRow
                  label={t("packs.discount_pct", { percent: pricing.percent })}
                  value={`-${formatCurrency(pricing.discount)}`}
                />
              )}
              <SummaryRow label={t("packs.pack_price")} value={formatCurrency(pricing.packPrice)} strong />
              <SummaryRow
                label={t("packs.delivery_price")}
                value={draft.freeDelivery ? t("packs.free") : formatCurrency(delivery)}
              />
              <SummaryRow label={t("packs.total_price")} value={formatCurrency(pricing.packPrice + delivery)} strong />
              {draft.freeDelivery && (
                <p className="text-xs text-muted-foreground">
                  {t("packs.free_you_cover", { fee: formatCurrency(deliveryFee) })}
                </p>
              )}
              <p className="text-xs text-muted-foreground">{t("packs.qty_promo_note")}</p>
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t pt-3">
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={saving}>
              {t("packs.cancel")}
            </Button>
            <Button onClick={submit} disabled={!valid || noChannel || saving || uploading}>
              {saving && <Loader2 className="me-1.5 h-4 w-4 animate-spin" aria-hidden />}
              {pack ? t("packs.save_changes") : t("packs.submit")}
            </Button>
          </div>
        </>
      )}
    </DialogContent>
  );
}

function SummaryRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex items-center justify-between gap-3 ${strong ? "font-semibold" : ""}`}>
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}
