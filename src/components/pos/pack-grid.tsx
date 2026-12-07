"use client";

import { memo } from "react";
import { FadeImage as Image } from "@/components/ui/fade-image";
import { Boxes } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card";
import { useCurrency } from "@/hooks/use-currency";
import { cn } from "@/lib/utils";
import { packContentsLabel, type SellablePack } from "@/lib/blink/types/sales";

function PackCardComponent({ pack, onSelect }: { pack: SellablePack; onSelect: (pack: SellablePack) => void }) {
    const { formatCurrency } = useCurrency();
    const { t } = useTranslation("translation");
    const out = pack.maxSellable <= 0;
    const contents = packContentsLabel(pack.items, t("pos.packFree"));

    return (
        <button
            type="button"
            disabled={out}
            onClick={() => onSelect(pack)}
            aria-label={`${pack.name}, ${formatCurrency(pack.price)}`}
            className={cn(
                "press text-start rounded-lg transition-all [--press-scale:0.98]",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                out ? "opacity-50 cursor-not-allowed" : "cursor-pointer hover:shadow-lg hover:-translate-y-1"
            )}
        >
            <Card className="overflow-hidden flex flex-col h-full">
                <CardHeader className="p-0 relative h-32">
                    {pack.image ? (
                        <Image src={pack.image} alt="" fill sizes="(max-width: 640px) 50vw, (max-width: 1024px) 25vw, 16vw" className="object-cover" />
                    ) : (
                        <div className="w-full h-full bg-muted flex items-center justify-center">
                            <Boxes className="w-12 h-12 text-muted-foreground" />
                        </div>
                    )}
                    <Badge variant="secondary" className="absolute top-2 start-2 gap-1">
                        <Boxes className="h-3 w-3" />
                        {t("pos.packBadge")}
                    </Badge>
                    {out && (
                        <Badge variant="destructive" className="absolute top-2 end-2">
                            {t("pos.outOfStock")}
                        </Badge>
                    )}
                    {!out && pack.discountPercent > 0 && (
                        <Badge className="absolute top-2 end-2">-{pack.discountPercent}%</Badge>
                    )}
                </CardHeader>
                <CardContent className="p-3 flex-grow space-y-1">
                    <p className="line-clamp-2 break-words text-sm font-semibold leading-tight" title={pack.name}>{pack.name}</p>
                    <p className="text-xs text-muted-foreground line-clamp-2">{contents}</p>
                </CardContent>
                <CardFooter className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 p-3 pt-0">
                    <span className="font-bold text-sm">{formatCurrency(pack.price)}</span>
                    <span className="text-xs text-muted-foreground">{t("pos.packsAvailable", { count: pack.maxSellable })}</span>
                </CardFooter>
            </Card>
        </button>
    );
}

const PackCard = memo(PackCardComponent);

export function PackGrid({ packs, onAddToCart }: { packs: SellablePack[]; onAddToCart: (pack: SellablePack) => void }) {
    const { t } = useTranslation("translation");

    if (packs.length === 0) {
        return (
            <div className="empty-state flex flex-col items-center justify-center gap-2 p-12 text-center text-muted-foreground">
                <Boxes className="h-10 w-10" />
                <p className="font-medium">{t("pos.noPacksFound")}</p>
                <p className="text-sm">{t("pos.noPacksFoundHint")}</p>
            </div>
        );
    }

    return (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-3 p-3">
            {packs.map((pack) => (
                <PackCard key={pack.id} pack={pack} onSelect={onAddToCart} />
            ))}
        </div>
    );
}
