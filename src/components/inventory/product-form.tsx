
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
import { CalendarIcon, Loader2, PlusCircle, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ProductWithCategoryAndBarcodes } from "@/types";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { PRODUCT_UNITS } from "@/lib/blink/types/catalog";
import { ProductImagePicker } from "./product-image-picker";
import { ProductPricingPanel } from "./product-pricing-panel";
import { decidePrice, referencePrice } from "@/lib/blink/pricing";
import { PriceMargin } from "./price-margin";
import { useCurrency } from "@/hooks/use-currency";

const units = PRODUCT_UNITS;

// Main schema for form validation, without costPrice for the product itself
const ProductSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1, "Name is required"),
  // Blank rows are ignored; the server needs at least one real barcode (the message is an i18n key, shown through t()).
  barcodes: z.array(z.object({ value: z.string() })).refine((rows) => rows.some((r) => r.value.trim() !== ""), "inventory.barcodeRequired"),
  price: z.coerce.number({ invalid_type_error: "Till price is required" }).positive("Till price must be greater than 0"),
  stock: z.coerce.number().min(0, "Stock cannot be negative"),
  minStock: z.coerce.number().min(0, "Low stock alert cannot be negative"),
  categoryId: z.string().optional().nullable(),
  unit: z.enum(units),
  image: z.string().url("Must be a valid URL").optional().or(z.literal('')),
  // What Blink customers pay. Empty = leave as is (new products: same as the till price).
  onlinePrice: z.preprocess((v) => (v === "" || v == null || Number.isNaN(v) ? undefined : v), z.coerce.number().positive("Online price must be greater than 0").optional()),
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
    onViewHistory?: () => void;
}

export function ProductForm({ product, categories, onFinished, initialData, stockOverride, onAdjust, onViewHistory }: ProductFormProps) {
  const { t } = useTranslation("translation");
  const { toast } = useToast();
  const { formatCurrency } = useCurrency();
  const ops = useCatalogOps();

  const getDefaultValues = (): ProductFormValues => {
    if (product) { // Editing existing product
        return {
            id: product.id,
            name: product.name || "",
            barcodes: product.barcodes?.map(b => ({ value: b.code })) || [{ value: "" }],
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
    z.coerce.number().min(0, "Buy price cannot be negative").optional(),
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
  const stockActions = (
    <>
      {onAdjust && (
        <Button type="button" variant="outline" size="sm" onClick={onAdjust}>
          {t("inventory.form.adjust")}
        </Button>
      )}
      {onViewHistory && (
        <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={onViewHistory}>
          {t("inventory.form.viewHistory")}
        </Button>
      )}
    </>
  );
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

  const onSubmit = async (data: ProductFormValues & { costPrice?: number }) => {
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
        title: product ? "Product Updated" : "Product Added",
        description: `${data.name} has been saved.`,
      });
      onFinished();
    } else if (result.errors) {
        Object.entries(result.errors).forEach(([field, messages]) => {
            if(messages){
                form.setError(field as keyof (ProductFormValues & { costPrice?: number }), { type: 'manual', message: messages.join(', ') });
            }
        })
    } else {
      toast({
        variant: "destructive",
        title: `Error ${product ? 'updating' : 'adding'} product`,
        description: result.message || "An unknown error occurred.",
      });
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
      <input type="hidden" {...register("id")} />
      
      <div className="space-y-2">
        <Label htmlFor="name">{t("inventory.productName")}</Label>
        <Input id="name" {...register("name")} />
        {formState.errors.name && <p className="text-sm text-destructive">{formState.errors.name.message}</p>}
      </div>
      
      <div className="space-y-2">
        <Label>{t("inventory.barcode")}</Label>
        {fields.map((field, index) => (
            <div key={field.id} className="flex gap-2 items-center">
                <Input {...register(`barcodes.${index}.value`)} />
                <Button type="button" variant="ghost" size="icon" onClick={() => remove(index)} disabled={fields.length <= 1}>
                    <Trash2 className="h-4 w-4 text-destructive"/>
                </Button>
            </div>
        ))}
         <Button type="button" variant="outline" size="sm" onClick={() => append({ value: "" })}>
            <PlusCircle className="me-2 h-4 w-4"/> Add Barcode
        </Button>
        {formState.errors.barcodes && <p className="text-sm text-destructive">{t((formState.errors.barcodes.message || formState.errors.barcodes.root?.message || "inventory.barcodeRequired") as never)}</p>}
      </div>

      {product && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 p-3 text-sm">
          <Badge variant={product.reviewStatus === "approved" ? "default" : "secondary"}>{t("inventory.online.title")}</Badge>
          <span>
            {product.reviewStatus === "approved" && !(Number(product.onlinePrice) > 0)
              ? t("inventory.online.unpriced")
              : t(`inventory.online.${product.reviewStatus}` as any)}
          </span>
          {product.suggestionStatus === "pending" && product.suggestedPrice != null && (
            <span className="text-muted-foreground">{t("inventory.online.priceReview", { price: product.suggestedPrice })}</span>
          )}
          {product.reviewStatus === "rejected" && product.reviewNote && (
            <span className="w-full text-destructive">{product.reviewNote}</span>
          )}
        </div>
      )}

      {product && <ProductPricingPanel product={product as ProductWithCategoryAndBarcodes} />}

      <section className="space-y-4 rounded-md border p-3" aria-label={t("inventory.form.pricesStock")}>
        <h3 className="text-sm font-semibold">{t("inventory.form.pricesStock")}</h3>

        {product ? (
          <div className="space-y-1 text-sm">
            <Label>{t("inventory.form.buyPrice")}</Label>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span>
                <span className="text-xs text-muted-foreground">{t("inventory.form.avgCost")}: </span>
                <span className="font-medium">{product.avgCost != null ? formatCurrency(product.avgCost) : "—"}</span>
              </span>
              <span>
                <span className="text-xs text-muted-foreground">{t("inventory.form.lastCost")}: </span>
                <span className="font-medium">{product.lastCost != null ? formatCurrency(product.lastCost) : "—"}</span>
              </span>
              {(product.unknownCostQty > 0 || (product.avgCost == null && product.lastCost == null)) && (
                <Badge variant="outline" className="border-amber-500 text-amber-700 dark:text-amber-400">
                  {t("inventory.form.noBuyPrice")}
                </Badge>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <Label htmlFor="costPrice">{t("inventory.form.openingCost")}</Label>
            <Input id="costPrice" type="number" step="0.01" min="0" {...register("costPrice")} />
            {formState.errors.costPrice && <p className="text-sm text-destructive">{formState.errors.costPrice.message}</p>}
          </div>
        )}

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
            {product && Number(watchedOnline) > 0 && Number(watchedOnline) !== product.onlinePrice && (() => {
              const ref = referencePrice(product.blinkPrice, product.onlinePrice);
              return decidePrice(ref, Number(watchedOnline)) === "review"
                ? <p className="text-xs text-warning">{t("inventory.pricing.outsideRangeReview")}</p>
                : <p className="text-xs text-success">{t("inventory.pricing.appliesNow")}</p>;
            })()}
            {formState.errors.onlinePrice && <p className="text-sm text-destructive">{formState.errors.onlinePrice.message}</p>}
          </div>
        </div>

        {product ? (
          <div className="space-y-1">
            <Label>{t("inventory.stock")}</Label>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-semibold" dir="ltr">{stockNow ?? product.stock}</span>
              {product.owed > 0 && (
                <Badge variant="destructive">{t("inventory.form.oversold", { count: product.owed })}</Badge>
              )}
              {stockActions}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="stock">{t("inventory.form.openingStock")}</Label>
              <Input id="stock" type="number" step={isWeightedUnit(watch('unit')) ? '0.001' : '1'} {...register("stock")} />
              {formState.errors.stock && <p className="text-sm text-destructive">{formState.errors.stock.message}</p>}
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
        )}
      </section>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-2">
              <Label htmlFor="minStock">{t("inventory.minStock")}</Label>
              <Input
                id="minStock"
                type="number"
                min="0"
                step={isWeightedUnit(watch('unit')) ? '0.001' : '1'}
                aria-describedby="minStock-help"
                {...register("minStock")}
              />
              <p id="minStock-help" className="text-xs text-muted-foreground">{t("inventory.minStockHelp")}</p>
              {formState.errors.minStock && <p className="text-sm text-destructive">{formState.errors.minStock.message}</p>}
          </div>
          <div className="space-y-2">
             <Label htmlFor="unit">{t('inventory.unit')}</Label>
             <Select value={watch('unit')} onValueChange={(value: ProductFormValues['unit']) => setValue('unit', value)}>
                <SelectTrigger id="unit">
                    <SelectValue placeholder={t('inventory.selectUnit')} />
                </SelectTrigger>
                <SelectContent>
                    {units.map(unit => (
                        <SelectItem key={unit} value={unit}>{t(`units.${unit}`)}</SelectItem>
                    ))}
                </SelectContent>
             </Select>
             {formState.errors.unit && <p className="text-sm text-destructive">{formState.errors.unit.message}</p>}
          </div>
       </div>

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

        <div className="space-y-2">
            <Label>{t('inventory.image.label')}</Label>
            <input type="hidden" {...register("image")} />
            <ProductImagePicker
              value={watch("image") ?? ""}
              onChange={(url) => setValue("image", url, { shouldDirty: true, shouldValidate: true })}
              onBusyChange={setImageBusy}
            />
            {formState.errors.image && <p className="text-sm text-destructive">{formState.errors.image.message}</p>}
        </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="productionDate">{t("inventory.productionDate")}</Label>
           <Input 
             id="productionDate"
             type="date"
             defaultValue={formatDateForInput(watch('productionDate'))}
             onChange={(e) => setValue('productionDate', e.target.value ? new Date(e.target.value) : null)}
           />
        </div>
        {product && <div className="space-y-2">
          <Label htmlFor="expiryDate">{t("inventory.expiryDate")}</Label>
          <Input 
             id="expiryDate"
             type="date"
             defaultValue={formatDateForInput(watch('expiryDate'))}
             onChange={(e) => setValue('expiryDate', e.target.value ? new Date(e.target.value) : null)}
           />
        </div>}
      </div>

      <Button type="submit" disabled={formState.isSubmitting || imageBusy} className="w-full">
        {formState.isSubmitting && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
        {formState.isSubmitting ? t("inventory.saving") : t("inventory.save")}
      </Button>
    </form>
  );
}
