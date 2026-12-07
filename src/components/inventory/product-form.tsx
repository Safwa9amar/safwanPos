
"use client";

import { isWeightedUnit } from "@/lib/blink/types/catalog";
import { useForm, useFieldArray } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import type { Product, Category, Barcode } from "@/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { useCatalogOps } from "@/hooks/use-catalog-ops";
import { saveFailure } from "@/lib/offline/save-failure";
import { roundMoney } from "@/lib/money";
import { Globe, Library, Loader2, PlusCircle, ScanBarcode, Trash2, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ProductWithCategoryAndBarcodes } from "@/types";
import { useEffect, useRef, useState } from "react";
import { useShortcut } from "@/hooks/use-shortcuts";
import type { FieldErrors } from "react-hook-form";
import { PRODUCT_UNITS } from "@/lib/blink/types/catalog";
import { ProductImagePicker } from "./product-image-picker";
import { PriceMargin } from "./price-margin";
import { ProductEditHeader } from "./product-edit-header";
import { ProductPricesCard } from "./product-prices-card";
import { ProductStockPanel } from "./product-stock-panel";
import { ProductPriceHistory, usePriceHistory } from "./product-price-history";
import { fieldTab, onlineState, type EditTab } from "@/lib/product-edit";
import { cn } from "@/lib/utils";
import { useSync } from "@/context/sync-context";
import { canUseOnlineOnly } from "@/lib/offline/online-only-controls";
import { lookupPurchaseBarcode } from "@/app/suppliers/purchase-order-actions";
import { addLibraryProduct } from "@/app/product-discovery/actions";
import type { LibraryHit } from "@/lib/blink/types/purchase-order";

/** What a scanner types: 6 to 14 digits. Anything else is not looked up. */
const BARCODE_RE = /^\d{6,14}$/;
/** What looking a new product's barcode up found. */
type Lookup = { state: "idle" } | { state: "busy" } | { state: "none" } | { state: "mine"; name: string } | { state: "library"; hit: LibraryHit };

const units = PRODUCT_UNITS;

// Main schema for form validation, without costPrice for the product itself
const ProductSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1, "inventory.edit.err.name"),
  // Blank rows are ignored; the server needs at least one real barcode (the message is an i18n key, shown through t()).
  barcodes: z.array(z.object({ value: z.string() })).refine((rows) => rows.some((r) => r.value.trim() !== ""), "inventory.barcodeRequired"),
  price: z.coerce.number({ invalid_type_error: "inventory.edit.err.tillRequired" }).positive("inventory.edit.err.tillPositive"),
  stock: z.coerce.number().min(0, "inventory.edit.err.stock"),
  minStock: z.coerce.number().min(0, "inventory.edit.err.minStock"),
  categoryId: z.string().optional().nullable(),
  unit: z.enum(units),
  image: z.string().url("inventory.edit.err.image").optional().or(z.literal('')),
  // What Blink customers pay. Empty = leave as is (new products: same as the till price).
  onlinePrice: z.preprocess((v) => (v === "" || v == null || Number.isNaN(v) ? undefined : v), z.coerce.number().positive("inventory.edit.err.online").optional()),
  productionDate: z.coerce.date().optional().nullable(),
  expiryDate: z.coerce.date().optional().nullable(),
});

type ProductFormValues = z.infer<typeof ProductSchema>;

// Helper to format Date to 'yyyy-MM-dd' for input[type=date]
const formatDateForInput = (date: Date | null | undefined): string => {
  if (!date) return '';
  // Dates are calendar days stored as UTC midnight, so read them back in UTC.
  return date.toISOString().split('T')[0];
};

interface ProductFormProps {
    product: ProductWithCategoryAndBarcodes | null;
    categories: Category[];
    onFinished: () => void;
    /** Pre-filled values from AI product discovery; `null` means "none". */
    initialData?: Partial<ProductWithCategoryAndBarcodes> | null;
    /** Stock after an adjustment made in this sheet (the product prop is a snapshot). */
    stockOverride?: number | null;
    onAdjust?: () => void;
    /** Edit layout: the active tab (owned by the sheet, which also owns the adjust dialog). */
    tab?: EditTab;
    onTabChange?: (tab: EditTab) => void;
    /** Bumped after a stock adjustment so the stock tab reloads. */
    stockVersion?: number;
    /** New product: a barcode scanned on the page before or while this form is open (`n` makes a repeat count). */
    scan?: { code: string; n: number } | null;
}

export function ProductForm({ product, categories, onFinished, initialData, stockOverride, onAdjust, tab = "details", onTabChange, stockVersion = 0, scan }: ProductFormProps) {
  const { t } = useTranslation("translation");
  const { toast } = useToast();
  const ops = useCatalogOps();
  const { state: syncState, syncNow } = useSync();
  const online = canUseOnlineOnly(syncState.connectivity);
  const { i18n } = useTranslation("translation");
  // New product only: a scanned barcode is looked up in the store, then in the Blink Library.
  const [lookup, setLookup] = useState<Lookup>({ state: "idle" });
  const lastLooked = useRef("");
  const library = lookup.state === "library" ? lookup.hit : null;

  const getDefaultValues = (): ProductFormValues => {
    if (product) { // Editing existing product
        return {
            id: product.id,
            name: product.name || "",
            barcodes: product.barcodes?.length ? product.barcodes.map(b => ({ value: b.code })) : [{ value: "" }],
            price: product.posPrice ?? product.onlinePrice ?? product.price,
            onlinePrice: product.onlinePrice,
            stock: product.stock || 0,
            minStock: product.minStock ?? 0,
            categoryId: product.categoryId || "__none__",
            unit: (product.unit as ProductFormValues['unit']) || "EACH",
            image: product.image || "",
            productionDate: product.productionDate ? new Date(product.productionDate) : null,
            expiryDate: product.expiryDate ? new Date(product.expiryDate) : null,
        }
    }
    if (initialData) { // Creating new product with pre-filled data
        return {
            name: initialData.name || "",
            image: initialData.image || "",
            barcodes: [{ value: "" }],
            price: 0,
            stock: 0,
            minStock: 0,
            categoryId: initialData.categoryId || "__none__",
            unit: "EACH" as const,
            productionDate: null,
            expiryDate: null,
        }
    }
    // Creating a new product from scratch
    return {
        name: "",
        barcodes: [{ value: "" }],
        price: 0,
        stock: 0,
        minStock: 0,
        categoryId: "__none__",
        unit: "EACH" as const,
        image: "",
        productionDate: null,
        expiryDate: null,
    }
  }

  const costSchema = z.preprocess(
    (v) => (v === "" || v == null || Number.isNaN(v) ? undefined : v),
    z.coerce.number().min(0, "inventory.edit.err.cost").optional(),
  );
  // Create only: the buy price of the opening stock. Empty = unknown (no 0 default).
  const form = useForm<ProductFormValues & { costPrice?: number }>({
    resolver: zodResolver(ProductSchema.extend({ costPrice: costSchema })),
    defaultValues: { ...getDefaultValues(), costPrice: undefined },
  });
  
  useEffect(() => {
    // If we're pre-filling from initialData (AI discovery), reset the form with those values.
    if(initialData){
      form.reset({
        name: initialData.name || "",
        image: initialData.image || "",
        barcodes: [{ value: "" }],
        price: 0,
        costPrice: undefined,
        stock: 0,
        minStock: 0,
        categoryId: initialData.categoryId || "__none__",
        unit: "EACH",
        productionDate: null,
        expiryDate: null,
      })
    }
  }, [initialData, form.reset]);


  const [imageBusy, setImageBusy] = useState(false);
  const { control, formState, register, handleSubmit, setValue, watch } = form;
  const watchedOnline = watch("onlinePrice");
  const watchedPrice = Number(watch("price")) || 0;
  const watchedCost = watch("costPrice");
  const [onlineTouched, setOnlineTouched] = useState(false);
  const stockNow = stockOverride ?? null;
  const marginCost = product
    ? (product.avgCost ?? product.lastCost)
    : watchedCost == null || Number.isNaN(Number(watchedCost))
      ? null
      : Number(watchedCost);

  // New product: the online price follows the till price until the user edits it.
  useEffect(() => {
    if (!product && !onlineTouched) {
      setValue("onlinePrice", watchedPrice > 0 ? watchedPrice : undefined);
    }
  }, [product, onlineTouched, watchedPrice, setValue]);

  const { fields, append, remove } = useFieldArray({
    control,
    name: "barcodes"
  });

  /** The name in the screen's language when the library has it. */
  const libraryName = (hit: LibraryHit) => (i18n.language?.startsWith("ar") && hit.nameAr) || (i18n.language?.startsWith("fr") && hit.nameFr) || hit.name;

  /**
   * A barcode was scanned or typed into the first field of a NEW product. Already in the store: say so.
   * In the Blink Library: fill the form from it (name, photo, unit, category) so only the price and stock
   * are left; saving then adds the library product itself. Unknown: the form stays as it is.
   */
  const lookUpBarcode = async (raw: string) => {
    const code = raw.trim();
    if (product || !online || !BARCODE_RE.test(code) || code === lastLooked.current) return;
    lastLooked.current = code;
    setLookup({ state: "busy" });
    const res = await lookupPurchaseBarcode(code).catch(() => null);
    // The field changed while we were asking: this answer is for another code.
    if (lastLooked.current !== code) return;
    const found = res?.lookup;
    if (!found) return setLookup({ state: "idle" });
    if (found.kind === "product") return setLookup({ state: "mine", name: found.product.name });
    if (found.kind === "none") return setLookup({ state: "none" });
    const hit = found.library;
    setValue("name", libraryName(hit), { shouldValidate: true });
    if (hit.image) setValue("image", hit.image);
    const unit = units.find((u) => u.toLowerCase() === hit.unit?.toLowerCase());
    if (unit) setValue("unit", unit);
    const category = categories.find((c) => c.name.trim().toLowerCase() === hit.category?.trim().toLowerCase());
    if (category) setValue("categoryId", category.id);
    setLookup({ state: "library", hit });
    // Only the price is left to type.
    setTimeout(() => form.setFocus("price"), 0);
  };

  // A scan made on the page (no field focused): it becomes this new product's barcode and is looked up.
  const scanN = scan?.n;
  useEffect(() => {
    if (product || !scan) return;
    if (lookup.state === "library") {
      setValue("name", "");
      setValue("image", "");
    }
    setValue("barcodes.0.value", scan.code, { shouldValidate: true });
    lastLooked.current = "";
    setLookup({ state: "idle" });
    void lookUpBarcode(scan.code);
    // Only a new scan re-runs this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanN]);

  /** "Not this product": back to a hand-filled product, keeping the barcode. */
  const dropLibrary = () => {
    setValue("name", "");
    setValue("image", "");
    setLookup({ state: "idle" });
  };

  // Edit layout: the price history (its count shows on the tab) and the photo card the header's thumbnail jumps to.
  const history = usePriceHistory(product?.id ?? null);
  const photoRef = useRef<HTMLElement>(null);
  const errText = (m?: string) => (m ? t(m as never, { defaultValue: m }) : "");

  // Settings > Keyboard shortcuts: save the open product sheet without the mouse.
  const formRef = useRef<HTMLFormElement | null>(null);
  useShortcut("products_save", () => formRef.current?.requestSubmit());

  // Each tab opens at its top (the three panes share one scroll area).
  const paneScrollRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    paneScrollRef.current?.scrollTo({ top: 0 });
  }, [tab]);

  /** A field with an error may sit in a hidden tab: show that tab, then focus the field. */
  const revealField = (name: string) => {
    onTabChange?.(fieldTab(name));
    setTimeout(() => form.setFocus((name === "barcodes" ? "barcodes.0.value" : name) as never), 60);
  };
  const onInvalid = (errs: FieldErrors) => {
    const first = Object.keys(errs)[0];
    if (first) revealField(first);
  };
  const editPhoto = () => {
    onTabChange?.("details");
    setTimeout(() => photoRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }), 60);
  };

  const onSubmit = async (data: ProductFormValues & { costPrice?: number }) => {
    // Found in the Blink Library: add that product (its photo, names and barcode) with this store's prices and stock.
    if (!product && library) {
      const price = roundMoney(data.price);
      const added = await addLibraryProduct({
        libraryId: library.id,
        onlinePrice: data.onlinePrice != null && Number.isFinite(data.onlinePrice) && data.onlinePrice > 0 ? data.onlinePrice : price,
        posPrice: price,
        costPrice: data.costPrice != null && !Number.isNaN(data.costPrice) ? data.costPrice : undefined,
        stock: data.stock,
        category: categories.find((c) => c.id === data.categoryId)?.name ?? library.category ?? undefined,
      }).catch(() => ({ error: t("inventory.lib.failed"), success: false as const }));
      if (added.success) {
        syncNow(); // brings the new product onto this PC
        toast({ title: t("inventory.lib.added"), description: t("inventory.lib.addedDesc", { name: data.name }) });
        onFinished();
      } else {
        toast({ variant: "destructive", title: t("inventory.lib.failed"), description: added.error });
      }
      return;
    }
    if (!ops) {
      toast({ variant: "destructive", title: t("pos.tillNotReady") });
      return;
    }
    // Dates are calendar days stored as UTC midnight: the day part of the ISO string.
    const day = (d: Date | null | undefined) => (d ? new Date(d).toISOString().slice(0, 10) : null);
    const input = {
      name: data.name,
      barcodes: data.barcodes.map((b) => b.value.trim()).filter((v) => v !== ""),
      price: roundMoney(data.price),
      onlinePrice: data.onlinePrice != null && Number.isFinite(data.onlinePrice) ? data.onlinePrice : undefined,
      // Create only: the buy price and the stock of the opening arrival. An edit never sends them.
      costPrice: product ? null : data.costPrice != null && !Number.isNaN(data.costPrice) ? data.costPrice : null,
      stock: product ? undefined : data.stock,
      minStock: data.minStock ?? 0,
      category: data.categoryId && data.categoryId !== "__none__" ? data.categoryId : "",
      unit: data.unit,
      image: data.image ?? "",
      productionDate: day(data.productionDate),
      expiryDate: day(data.expiryDate),
    };
    const saved = product ? await ops.updateProduct(product.id, input) : await ops.createProduct(input);
    const result: { success?: boolean; errors?: Record<string, string[]>; message?: string } = saved.success ? { success: true } : saveFailure(saved, t as never);

    if (result.success) {
      toast({
        title: product ? t("inventory.edit.toastUpdated") : t("inventory.edit.toastAdded"),
        description: t("inventory.edit.toastSaved", { name: data.name }),
      });
      onFinished();
    } else if (result.errors) {
        Object.entries(result.errors).forEach(([field, messages]) => {
            if(messages){
                form.setError(field as keyof (ProductFormValues & { costPrice?: number }), { type: 'manual', message: messages.join(', ') });
            }
        })
        const firstField = Object.keys(result.errors)[0];
        if (firstField) revealField(firstField);
    } else {
      toast({
        variant: "destructive",
        title: product ? t("inventory.edit.errUpdating") : t("inventory.edit.errAdding"),
        description: result.message || t("inventory.edit.errUnknown"),
      });
    }
  };


  const unitNow = watch("unit");
  const stockStep = isWeightedUnit(unitNow) ? "0.001" : "1";
  const barcodeRows = watch("barcodes");
  const lastBarcodeFilled = (barcodeRows?.[fields.length - 1]?.value ?? "").trim() !== "";

  const barcodeSection = (
    <div className="space-y-2">
      <Label>{t("inventory.barcode")}</Label>
      {fields.map((field, index) => {
          // The first barcode of a new product is looked up when the scanner sends Enter, or on leaving the field.
          const reg = register(`barcodes.${index}.value`);
          const watchFirst = !product && index === 0;
          const empty = (barcodeRows?.[index]?.value ?? "").trim() === "";
          return (
          <div key={field.id} className="flex gap-2 items-center">
              <div className="relative min-w-0 flex-1">
                {empty && <ScanBarcode className="pointer-events-none absolute start-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" aria-hidden />}
                <Input
                  {...reg}
                  inputMode="numeric"
                  data-numpad="off"
                  placeholder={t("inventory.edit.barcodeScan")}
                  className={cn(empty && "h-12 border-2 border-dashed ps-10 text-center")}
                  autoFocus={watchFirst}
                  readOnly={watchFirst && !!library}
                  onChange={(e) => {
                    void reg.onChange(e);
                    if (watchFirst && lookup.state !== "idle" && lookup.state !== "library" && e.target.value.trim() !== lastLooked.current) {
                      lastLooked.current = "";
                      setLookup({ state: "idle" });
                    }
                  }}
                  onBlur={(e) => {
                    void reg.onBlur(e);
                    if (watchFirst) void lookUpBarcode(e.target.value);
                  }}
                  onKeyDown={(e) => {
                    if (watchFirst && e.key === "Enter") {
                      e.preventDefault(); // a scanner's Enter must not save a half-filled product
                      void lookUpBarcode(e.currentTarget.value);
                    }
                  }}
                />
              </div>
              <Button type="button" variant="ghost" size="icon" onClick={() => remove(index)} disabled={fields.length <= 1}>
                  <Trash2 className="h-4 w-4 text-destructive"/>
              </Button>
          </div>
          );
      })}
      {fields.length === 1 && !lastBarcodeFilled && <p className="text-xs text-muted-foreground">{t("inventory.edit.barcodeHint")}</p>}
      {!product && lookup.state === "busy" && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status"><Loader2 className="h-4 w-4 animate-spin" /> {t("inventory.lib.checking")}</p>
      )}
      {!product && lookup.state === "none" && <p className="text-sm text-muted-foreground" role="status">{t("inventory.lib.none")}</p>}
      {!product && lookup.state === "mine" && <p className="text-sm font-medium text-amber-700 dark:text-amber-400" role="status">{t("inventory.lib.mine", { name: lookup.name })}</p>}
      {!product && library && (
        <div className="flex items-center gap-3 rounded-xl border border-primary/30 bg-primary/5 p-3" role="status">
          {library.image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={library.image} alt="" className="h-14 w-14 shrink-0 rounded-lg bg-background object-contain" />
          ) : (
            <div className="grid h-14 w-14 shrink-0 place-items-center rounded-lg bg-background text-primary"><Library className="h-6 w-6" /></div>
          )}
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-xs font-bold text-primary"><Library className="h-3.5 w-3.5" /> {t("inventory.lib.found")}</p>
            <p className="truncate font-semibold">{libraryName(library)}</p>
            <p className="text-xs text-muted-foreground">{[library.brand, t("inventory.lib.foundHint")].filter(Boolean).join(" · ")}</p>
          </div>
          <Button type="button" variant="ghost" size="sm" className="shrink-0" onClick={dropLibrary}>
            <X className="me-1 h-4 w-4" /> {t("inventory.lib.notThis")}
          </Button>
        </div>
      )}
      {lastBarcodeFilled && (
        <Button type="button" variant="outline" size="sm" onClick={() => append({ value: "" })}>
          <PlusCircle className="me-2 h-4 w-4"/> {t("inventory.edit.addBarcode")}
        </Button>
      )}
      {formState.errors.barcodes && <p className="text-sm text-destructive">{t((formState.errors.barcodes.message || formState.errors.barcodes.root?.message || "inventory.barcodeRequired") as never)}</p>}
    </div>
  );

  const nameField = (
    <div className="space-y-2">
      <Label htmlFor="name">{t("inventory.productName")}</Label>
      <Input id="name" dir="auto" {...register("name")} readOnly={!product && !!library} />
      {formState.errors.name && <p className="text-sm text-destructive">{errText(formState.errors.name.message)}</p>}
    </div>
  );

  const unitField = (
    <div className="space-y-2">
       <Label htmlFor="unit">{t('inventory.unit')}</Label>
       <Select value={unitNow} onValueChange={(value: ProductFormValues['unit']) => setValue('unit', value)}>
          <SelectTrigger id="unit">
              <SelectValue placeholder={t('inventory.selectUnit')} />
          </SelectTrigger>
          <SelectContent>
              {units.map(unit => (
                  <SelectItem key={unit} value={unit}>{t(`units.${unit}`)}</SelectItem>
              ))}
          </SelectContent>
       </Select>
       {formState.errors.unit && <p className="text-sm text-destructive">{errText(formState.errors.unit.message)}</p>}
    </div>
  );

  const categoryField = (
    <div className="space-y-2">
        <Label htmlFor="categoryId">{t('inventory.category')}</Label>
        <Select value={watch('categoryId') || '__none__'} onValueChange={(value) => setValue('categoryId', value)}>
            <SelectTrigger id="categoryId">
                <SelectValue placeholder={t('inventory.selectCategory')} />
            </SelectTrigger>
            <SelectContent>
                <SelectItem value="__none__">{t('inventory.noCategory')}</SelectItem>
                {categories.map(cat => (
                    <SelectItem key={cat.id} value={cat.id}>{cat.name}</SelectItem>
                ))}
            </SelectContent>
        </Select>
    </div>
  );

  const photoField = (
    <div className="space-y-2">
        <Label>{t('inventory.image.label')}</Label>
        <input type="hidden" {...register("image")} />
        <ProductImagePicker
          value={watch("image") ?? ""}
          onChange={(url) => setValue("image", url, { shouldDirty: true, shouldValidate: true })}
          onBusyChange={setImageBusy}
        />
        {formState.errors.image && <p className="text-sm text-destructive">{errText(formState.errors.image.message)}</p>}
    </div>
  );

  const productionField = (
    <div className="space-y-2">
      <Label htmlFor="productionDate">{t("inventory.productionDate")}</Label>
       <Input
         id="productionDate"
         type="date"
         defaultValue={formatDateForInput(watch('productionDate'))}
         onChange={(e) => setValue('productionDate', e.target.value ? new Date(e.target.value) : null)}
       />
    </div>
  );

  const expiryField = (
    <div className="space-y-2">
      <Label htmlFor="expiryDate">{t("inventory.expiryDate")}</Label>
      <Input
         id="expiryDate"
         type="date"
         defaultValue={formatDateForInput(watch('expiryDate'))}
         onChange={(e) => setValue('expiryDate', e.target.value ? new Date(e.target.value) : null)}
       />
    </div>
  );

  const submitLabel = formState.isSubmitting ? t("inventory.saving") : t("inventory.save");

  if (product) {
    const stock = stockNow ?? product.stock;
    const watchedName = watch("name") || product.name;
    const catId = watch("categoryId");
    const categoryName = catId && catId !== "__none__" ? (categories.find((c) => c.id === catId)?.name ?? product.category?.name ?? null) : null;
    const tillReg = register("price");
    const onlineReg = register("onlinePrice", { onChange: () => setOnlineTouched(true) });
    const online = onlineState(product.reviewStatus, product.onlinePrice);
    const card = "rounded-2xl border bg-card p-4";
    const cardTitle = "mb-3 text-sm font-extrabold";
    return (
      <form ref={formRef} onSubmit={handleSubmit(onSubmit, onInvalid)} className="flex min-h-0 flex-1 flex-col bg-muted/40">
        <input type="hidden" {...register("id")} />
        <ProductEditHeader
          product={product}
          name={watchedName}
          image={watch("image") ?? ""}
          stock={stock}
          minStock={Number(watch("minStock")) || 0}
          categoryName={categoryName}
          tab={tab}
          onTabChange={(next) => onTabChange?.(next)}
          historyCount={history.state.status === "ready" ? history.state.changes.length : null}
          onEditPhoto={editPhoto}
        />

        {/* Every pane stays mounted (hidden with CSS) so a field in another tab keeps its value and is still saved. */}
        <div ref={paneScrollRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          <div id="product-pane-details" role="tabpanel" aria-labelledby="product-tab-details" hidden={tab !== "details"} className="space-y-3">
            <ProductPricesCard
              product={product}
              tillReg={tillReg}
              onlineReg={onlineReg}
              errors={formState.errors}
              tillPrice={watchedPrice}
              onlinePrice={Number(watchedOnline) || 0}
              cost={marginCost}
            />

            <section className={cn(card, "space-y-3")} aria-label={t("inventory.edit.infoTitle")}>
              <h3 className={cardTitle + " mb-0"}>{t("inventory.edit.infoTitle")}</h3>
              {nameField}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {categoryField}
                {unitField}
              </div>
              {barcodeSection}
            </section>

            <section className={card} aria-label={t("inventory.online.title")}>
              <div className="flex items-start gap-3">
                <Globe className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-sm font-extrabold">{t("inventory.edit.sellTitle")}</p>
                  <p className={cn("text-sm font-bold", online === "visible" ? "text-success" : online === "rejected" ? "text-destructive" : "text-warning")}>
                    {online === "unpriced" ? t("inventory.online.unpriced") : t(`inventory.online.${product.reviewStatus}` as any)}
                  </p>
                  <p className="text-xs text-muted-foreground">{t("inventory.edit.sellExplain")}</p>
                  {product.reviewStatus === "rejected" && product.reviewNote && <p className="text-xs text-destructive">{product.reviewNote}</p>}
                </div>
              </div>
            </section>

            <section className={card} aria-label={t("inventory.edit.datesTitle")}>
              <h3 className={cardTitle}>
                {t("inventory.edit.datesTitle")} <span className="ms-1 text-xs font-semibold text-muted-foreground">{t("inventory.edit.optional")}</span>
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {productionField}
                {expiryField}
              </div>
            </section>

            <section ref={photoRef} className={card} aria-label={t("inventory.image.label")}>
              {photoField}
            </section>
          </div>

          <div id="product-pane-stock" role="tabpanel" aria-labelledby="product-tab-stock" hidden={tab !== "stock"}>
            <ProductStockPanel
              product={product}
              stock={stock}
              version={stockVersion}
              onAdjust={() => onAdjust?.()}
              minStockReg={register("minStock")}
              minStockStep={stockStep}
              minStockError={formState.errors.minStock}
            />
          </div>

          <div id="product-pane-history" role="tabpanel" aria-labelledby="product-tab-history" hidden={tab !== "history"}>
            <ProductPriceHistory state={history.state} onRetry={() => void history.reload()} />
          </div>
        </div>

        <footer className="flex shrink-0 items-center gap-2 border-t bg-card px-4 py-3">
          <Button type="button" variant="outline" onClick={onFinished}>
            {t("inventory.edit.cancel")}
          </Button>
          <Button type="submit" disabled={formState.isSubmitting || imageBusy} className="flex-1">
            {formState.isSubmitting && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
            {formState.isSubmitting ? t("inventory.saving") : t("inventory.edit.saveChanges")}
          </Button>
        </footer>
      </form>
    );
  }

  return (
    <form ref={formRef} onSubmit={handleSubmit(onSubmit, onInvalid)} className="space-y-4">
      <input type="hidden" {...register("id")} />

      {barcodeSection}

      {nameField}

      <section className="space-y-4 rounded-md border p-3" aria-label={t("inventory.form.pricesStock")}>
        <h3 className="text-sm font-semibold">{t("inventory.form.pricesStock")}</h3>

        <div className="space-y-2">
          <Label htmlFor="costPrice">{t("inventory.form.openingCost")}</Label>
          <Input id="costPrice" type="number" step="0.01" min="0" {...register("costPrice")} />
          {formState.errors.costPrice && <p className="text-sm text-destructive">{errText(formState.errors.costPrice.message)}</p>}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="price">{t("inventory.form.tillPrice")}</Label>
            <Input id="price" type="number" step="0.01" min="0" required {...register("price")} />
            <PriceMargin price={watchedPrice} cost={marginCost} />
            {formState.errors.price && <p className="text-sm text-destructive">{t("inventory.form.tillRequired")}</p>}
          </div>
          <div className="space-y-2">
            <Label htmlFor="onlinePrice">{t("inventory.onlinePrice")}</Label>
            <Input
              id="onlinePrice"
              type="number"
              step="0.01"
              {...register("onlinePrice", { onChange: () => setOnlineTouched(true) })}
            />
            {Number(watchedOnline) > 0 && <PriceMargin price={Number(watchedOnline)} cost={marginCost} />}
            <p className="text-xs text-muted-foreground">{t("inventory.onlinePriceHelp")}</p>
            {formState.errors.onlinePrice && <p className="text-sm text-destructive">{errText(formState.errors.onlinePrice.message)}</p>}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="stock">{t("inventory.form.openingStock")}</Label>
            <Input id="stock" type="number" step={stockStep} {...register("stock")} />
            {formState.errors.stock && <p className="text-sm text-destructive">{errText(formState.errors.stock.message)}</p>}
          </div>
          <div className="space-y-2">
            <Label htmlFor="openingExpiry">{t("inventory.form.openingExpiry")}</Label>
            <Input
              id="openingExpiry"
              type="date"
              onChange={(e) => setValue('expiryDate', e.target.value ? new Date(e.target.value) : null)}
            />
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-2">
              <Label htmlFor="minStock">{t("inventory.minStock")}</Label>
              <Input
                id="minStock"
                type="number"
                min="0"
                step={stockStep}
                aria-describedby="minStock-help"
                {...register("minStock")}
              />
              <p id="minStock-help" className="text-xs text-muted-foreground">{t("inventory.minStockHelp")}</p>
              {formState.errors.minStock && <p className="text-sm text-destructive">{errText(formState.errors.minStock.message)}</p>}
          </div>
          {unitField}
       </div>

      {categoryField}

      {photoField}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {productionField}
      </div>

      <Button type="submit" disabled={formState.isSubmitting || imageBusy} className="w-full">
        {formState.isSubmitting && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
        {submitLabel}
      </Button>
    </form>
  );
}
