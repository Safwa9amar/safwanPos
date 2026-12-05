"use client";

import { AlertTriangle, ArrowDown, ArrowUp, Check, Library, Package, Plus, Search, Trash2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useCurrency } from "@/hooks/use-currency";
import { useTranslation } from "@/hooks/use-translation";
import type { InvoiceScan, LineFlag } from "@/lib/blink/types/invoice-scan";
import { costTrend } from "@/lib/invoice-scan/math";
import {
  blankLine,
  lineIssues,
  reviewLineCost,
  reviewLineTotal,
  reviewLineUnits,
  type ChosenProduct,
  type ReviewLine,
  type ReviewState,
} from "@/lib/invoice-scan/review";
import { formatNumber } from "@/lib/money";
import { cn } from "@/lib/utils";
import { LineProductPicker } from "./line-product-picker";
import { NumInput } from "./num-input";

const FLAG_ORDER: LineFlag[] = ["unreadable", "qty_unsure", "price_unsure", "total_mismatch"];

function firstFlag(flags: LineFlag[]): LineFlag | null {
  return FLAG_ORDER.find((f) => flags.includes(f)) ?? null;
}

export function ScanLinesTable({
  scan,
  state,
  onLines,
  hoverId,
  onHover,
}: {
  scan: InvoiceScan;
  state: ReviewState;
  onLines: (update: (lines: ReviewLine[]) => ReviewLine[]) => void;
  hoverId: string | null;
  onHover: (id: string | null) => void;
}) {
  const { t, language } = useTranslation();
  const { formatCurrency } = useCurrency();

  const patch = (key: string, p: Partial<ReviewLine>) =>
    onLines((lines) => lines.map((l) => (l.key === key ? { ...l, ...p } : l)));
  /** Editing a flagged cell counts as having looked at it. */
  const edit = (key: string, p: Partial<ReviewLine>) => patch(key, { ...p, confirmed: true });
  const setProduct = (key: string, product: ChosenProduct | null) => patch(key, { product });

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="min-w-36">{t("invoice_scan.lines.col_invoice")}</TableHead>
              <TableHead className="min-w-64">{t("invoice_scan.lines.col_product")}</TableHead>
              <TableHead className="w-20">{t("invoice_scan.lines.col_qty")}</TableHead>
              <TableHead className="w-16">{t("invoice_scan.lines.col_pack")}</TableHead>
              <TableHead className="w-28">{t("invoice_scan.lines.col_price")}</TableHead>
              <TableHead className="w-32 text-end">{t("invoice_scan.lines.col_cost")}</TableHead>
              <TableHead className="w-28 text-end">{t("invoice_scan.lines.col_total")}</TableHead>
              <TableHead className="w-36">{t("invoice_scan.lines.col_status")}</TableHead>
              <TableHead className="w-10" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {state.lines.map((l) => {
              const id = `line:${l.key}`;
              const flag = firstFlag(l.flags);
              const flagged = l.flags.length > 0 && !l.confirmed;
              const issues = lineIssues(l);
              const cost = reviewLineCost(scan, state, l);
              const units = reviewLineUnits(l);
              const previous = l.product?.type === "existing" ? l.product.cost_price : null;
              const trend = cost == null ? null : costTrend(cost, previous);
              const qtyFlag = flagged && (l.flags.includes("qty_unsure") || l.flags.includes("total_mismatch") || l.flags.includes("unreadable"));
              const priceFlag = flagged && (l.flags.includes("price_unsure") || l.flags.includes("total_mismatch") || l.flags.includes("unreadable"));
              return (
                <TableRow
                  key={l.key}
                  onMouseEnter={() => onHover(id)}
                  onMouseLeave={() => onHover(null)}
                  className={cn("align-top", hoverId === id && "bg-primary/10 hover:bg-primary/10")}
                >
                  <TableCell>
                    {l.lineId ? (
                      <span className="font-mono text-xs text-muted-foreground" dir="auto">
                        {l.rawName || "—"}
                      </span>
                    ) : (
                      <Input
                        value={l.rawName}
                        onChange={(e) => patch(l.key, { rawName: e.target.value })}
                        placeholder={t("invoice_scan.lines.added_name")}
                        className="h-8"
                      />
                    )}
                  </TableCell>
                  <TableCell>
                    <ProductCell
                      line={l}
                      units={units}
                      onProduct={(p) => setProduct(l.key, p)}
                      onPos={(v) =>
                        l.product && l.product.type !== "existing" && setProduct(l.key, { ...l.product, pos_price: v })
                      }
                      onTitle={(title) => l.product?.type === "new" && setProduct(l.key, { ...l.product, title })}
                    />
                  </TableCell>
                  <TableCell>
                    <NumInput
                      value={l.quantity}
                      onChange={(v) => edit(l.key, { quantity: v })}
                      flagged={qtyFlag}
                      aria-label={t("invoice_scan.lines.col_qty")}
                    />
                  </TableCell>
                  <TableCell>
                    <NumInput
                      value={l.packSize}
                      onChange={(v) => edit(l.key, { packSize: v != null && v >= 1 ? v : 1 })}
                      aria-label={t("invoice_scan.lines.col_pack")}
                    />
                  </TableCell>
                  <TableCell>
                    <NumInput
                      value={l.unitPrice}
                      onChange={(v) => edit(l.key, { unitPrice: v })}
                      flagged={priceFlag || issues.includes("no_cost")}
                      aria-label={t("invoice_scan.lines.col_price")}
                    />
                  </TableCell>
                  <TableCell className="text-end tabular-nums">
                    {cost == null ? (
                      "—"
                    ) : (
                      <>
                        <div>{formatCurrency(cost)}</div>
                        {l.packSize > 1 && l.unitPrice != null && (
                          <div className="text-xs text-muted-foreground">
                            {formatNumber(l.unitPrice, language)} / {formatNumber(l.packSize, language)}
                          </div>
                        )}
                        {trend && trend !== "same" && previous != null && (
                          <div className={cn("text-xs font-semibold", trend === "up" ? "text-destructive" : "text-success")}>
                            {trend === "up" ? <ArrowUp className="inline h-3 w-3" /> : <ArrowDown className="inline h-3 w-3" />}{" "}
                            {t("invoice_scan.lines.was", { cost: formatCurrency(previous) })}
                          </div>
                        )}
                      </>
                    )}
                  </TableCell>
                  <TableCell className="text-end font-medium tabular-nums">
                    {formatCurrency(reviewLineTotal(scan, state, l))}
                  </TableCell>
                  <TableCell>
                    <StatusCell
                      line={l}
                      flag={flagged ? flag : null}
                      noProduct={issues.includes("no_product")}
                      onConfirm={() => patch(l.key, { confirmed: true })}
                    />
                  </TableCell>
                  <TableCell>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-muted-foreground hover:text-destructive"
                      onClick={() => onLines((lines) => lines.filter((x) => x.key !== l.key))}
                      aria-label={t("invoice_scan.lines.remove")}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              );
            })}
            {state.lines.length === 0 && (
              <TableRow>
                <TableCell colSpan={9} className="py-8 text-center text-sm text-muted-foreground">
                  {t("invoice_scan.lines.empty")}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      <Button variant="outline" size="sm" onClick={() => onLines((lines) => [...lines, blankLine()])}>
        <Plus className="me-2 h-4 w-4" />
        {t("invoice_scan.lines.add_line")}
      </Button>
    </div>
  );
}

function StatusCell({
  line,
  flag,
  noProduct,
  onConfirm,
}: {
  line: ReviewLine;
  flag: LineFlag | null;
  noProduct: boolean;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();
  if (noProduct) {
    const isNew = line.matchStatus === "new" || line.matchStatus === "manual";
    return isNew ? (
      <Badge variant="outline" className="border-primary/40 text-primary">
        <Plus className="me-1 h-3 w-3" />
        {t("invoice_scan.status.new")}
      </Badge>
    ) : (
      <Badge variant="outline" className="border-warning bg-warning/10">
        <AlertTriangle className="me-1 h-3 w-3" />
        {t("invoice_scan.status.check_match")}
      </Badge>
    );
  }
  if (flag) {
    return (
      <div className="space-y-1.5">
        <Badge variant="outline" className="border-warning bg-warning/10">
          <AlertTriangle className="me-1 h-3 w-3" />
          {t(`invoice_scan.flags.${flag}.badge`)}
        </Badge>
        <p className="text-xs text-muted-foreground">{t(`invoice_scan.flags.${flag}.hint`)}</p>
        <Button size="sm" variant="outline" className="h-7" onClick={onConfirm}>
          <Check className="me-1 h-3 w-3" />
          {t("invoice_scan.flags.confirm")}
        </Button>
      </div>
    );
  }
  return (
    <Badge variant="outline" className="border-success/40 bg-success/10 text-success">
      <Check className="me-1 h-3 w-3" />
      {line.product?.type === "existing" ? t("invoice_scan.status.matched") : t("invoice_scan.status.ready")}
    </Badge>
  );
}

function Thumb({ url }: { url: string | null }) {
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" className="h-8 w-8 shrink-0 rounded-md bg-muted object-cover" />
  ) : (
    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-muted">
      <Package className="h-4 w-4 text-muted-foreground" />
    </div>
  );
}

function ProductCell({
  line,
  units,
  onProduct,
  onPos,
  onTitle,
}: {
  line: ReviewLine;
  units: number;
  onProduct: (p: ChosenProduct | null) => void;
  onPos: (v: number | null) => void;
  onTitle: (title: string) => void;
}) {
  const { t, language } = useTranslation();
  const p = line.product;
  const create = (title: string) => onProduct({ type: "new", title, pos_price: null });

  const picker = (label: string, icon: React.ReactNode) => (
    <LineProductPicker initialQuery={line.rawName} onPick={onProduct} onCreateNew={create}>
      <Button variant="ghost" size="sm" className="h-7 px-2 text-xs">
        {icon}
        {label}
      </Button>
    </LineProductPicker>
  );

  if (!p) {
    return (
      <div className="space-y-1.5">
        {line.candidates.length > 0 && (
          <>
            <p className="text-xs text-muted-foreground">{t("invoice_scan.product.not_sure")}</p>
            <div className="flex flex-wrap gap-1.5">
              {line.candidates.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() =>
                    onProduct({
                      type: "existing",
                      id: c.id,
                      title: c.title,
                      image_url: c.image_url,
                      stock: null,
                      cost_price: null,
                      pos_price: null,
                      sale_unit: null,
                    })
                  }
                  className="rounded-full border bg-background px-2 py-0.5 text-xs hover:border-primary hover:text-primary"
                >
                  {c.title} · {formatNumber(Math.round(c.score * 100), language)}%
                </button>
              ))}
            </div>
          </>
        )}
        {line.candidates.length === 0 && line.library && (
          <p className="text-xs text-muted-foreground">
            {t("invoice_scan.product.in_library", { name: line.library.title })}
          </p>
        )}
        {line.candidates.length === 0 && !line.library && line.matchStatus !== "manual" && (
          <p className="text-xs text-muted-foreground">{t("invoice_scan.product.not_in_store")}</p>
        )}
        <div className="flex flex-wrap gap-1">
          {line.library && (
            <Button
              variant="outline"
              size="sm"
              className="h-7 px-2 text-xs"
              onClick={() =>
                onProduct({
                  type: "library",
                  library_id: line.library!.id,
                  title: line.library!.title,
                  image_url: line.library!.image_url,
                  pos_price: null,
                })
              }
            >
              <Library className="me-1 h-3 w-3" />
              {t("invoice_scan.product.add_from_library")}
            </Button>
          )}
          {line.rawName.trim() && (
            <Button variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={() => create(line.rawName.trim())}>
              <Plus className="me-1 h-3 w-3" />
              {t("invoice_scan.product.create_new")}
            </Button>
          )}
          {picker(
            line.candidates.length > 0 ? t("invoice_scan.product.search") : t("invoice_scan.product.another"),
            <Search className="me-1 h-3 w-3" />
          )}
        </div>
      </div>
    );
  }

  if (p.type === "existing") {
    const stock = p.stock;
    return (
      <div className="space-y-1">
        <div className="flex items-start gap-2">
          <Thumb url={p.image_url} />
          <div className="min-w-0">
            <p className="font-medium leading-tight">{p.title}</p>
            {stock != null && (
              <p className="text-xs text-muted-foreground">
                {t("invoice_scan.product.stock", {
                  from: formatNumber(stock, language),
                  to: formatNumber(stock + units, language),
                })}
              </p>
            )}
          </div>
        </div>
        {line.packSize > 1 && line.quantity != null && (
          <p className="text-xs text-muted-foreground">
            {t("invoice_scan.product.pack_math", {
              packs: formatNumber(line.quantity, language),
              size: formatNumber(line.packSize, language),
              units: formatNumber(units, language),
              unit: p.sale_unit || t("invoice_scan.product.units"),
            })}
          </p>
        )}
        {picker(t("invoice_scan.product.change"), null)}
      </div>
    );
  }

  const isLibrary = p.type === "library";
  return (
    <div className="space-y-1.5">
      <div className="flex items-start gap-2">
        <Thumb url={isLibrary ? p.image_url : null} />
        <div className="min-w-0 flex-1 space-y-1">
          {p.type === "new" ? (
            <Input
              value={p.title}
              onChange={(e) => onTitle(e.target.value)}
              className="h-8"
              aria-label={t("invoice_scan.product.new_title")}
            />
          ) : (
            <p className="font-medium leading-tight">{p.title}</p>
          )}
          <Badge variant="outline" className="border-primary/40 text-primary">
            {isLibrary ? t("invoice_scan.product.from_library") : t("invoice_scan.product.will_create")}
          </Badge>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <label className="text-xs text-muted-foreground">{t("invoice_scan.product.sale_price")}</label>
        <NumInput value={p.pos_price} onChange={onPos} className="w-24" placeholder="—" />
      </div>
      {picker(t("invoice_scan.product.change"), null)}
    </div>
  );
}
