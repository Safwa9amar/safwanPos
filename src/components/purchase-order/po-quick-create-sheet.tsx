"use client";

import { Loader2 } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { NumInput } from "@/components/invoice-scan/num-input";
import { useTranslation } from "@/hooks/use-translation";
import { PRODUCT_UNITS } from "@/lib/blink/types/catalog";

export interface QuickCreateValues {
  name: string;
  cost: number;
  price: number;
  unit: string;
}

/** Unknown scanned barcode: name, cost, till price and unit; the barcode is pre-filled and fixed. */
export function PoQuickCreateSheet({
  code,
  busy,
  onCreate,
  onClose,
}: {
  code: string | null;
  busy: boolean;
  onCreate: (v: QuickCreateValues) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [cost, setCost] = useState<number | null>(null);
  const [price, setPrice] = useState<number | null>(null);
  const [unit, setUnit] = useState("each");

  const valid = name.trim().length > 0 && (price ?? -1) >= 0;
  const submit = () => valid && !busy && onCreate({ name: name.trim(), cost: cost ?? 0, price: price ?? 0, unit });

  return (
    <Dialog open={!!code} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("po.new.create.title")}</DialogTitle>
          <DialogDescription>{t("po.new.create.description")}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <div className="space-y-1">
            <Label htmlFor="qc-name">{t("po.new.create.name")}</Label>
            <Input id="qc-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label>{t("po.new.create.barcode")}</Label>
            <Input value={code ?? ""} readOnly dir="ltr" className="font-mono" />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-1">
              <Label>{t("po.new.create.cost")}</Label>
              <NumInput value={cost} onChange={setCost} className="h-10" />
            </div>
            <div className="space-y-1">
              <Label>{t("po.new.create.price")}</Label>
              <NumInput value={price} onChange={setPrice} className="h-10" flagged={price == null} />
            </div>
            <div className="space-y-1">
              <Label>{t("po.new.create.unit")}</Label>
              <Select value={unit} onValueChange={setUnit}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {PRODUCT_UNITS.map((u) => (
                    <SelectItem key={u} value={u.toLowerCase()}>{u.toLowerCase()}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="flex gap-2 pt-1">
            <Button type="submit" disabled={!valid || busy}>
              {busy && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
              {t("po.new.create.submit")}
            </Button>
            <Button type="button" variant="ghost" onClick={onClose}>{t("po.new.cancel")}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
