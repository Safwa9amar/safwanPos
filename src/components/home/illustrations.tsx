// Card illustrations for the home page: 3D clay renders (transparent PNGs in
// public/images), one per home link and snapshot card. Decorative: aria-hidden.
import Image from "next/image";

import { cn } from "@/lib/utils";

type IlRenderProps = { className?: string };

/** A decorative 3D render, sized by its width class (height follows). */
function il3d(name: string, width: number, height: number) {
  return function Il3d({ className }: IlRenderProps) {
    return (
      <Image
        src={`/images/pos-${name}-3d.png`}
        alt=""
        width={width}
        height={height}
        aria-hidden
        className={cn("h-auto select-none", className)}
      />
    );
  };
}

export const IlTill = il3d("till", 640, 542);
export const IlChart = il3d("dashboard", 516, 640);
export const IlBoxes = il3d("inventory", 640, 637);
export const IlPeople = il3d("customers", 595, 640);
export const IlCoins = il3d("revenue", 611, 640);
export const IlHand = il3d("debts", 640, 589);
export const IlTruck = il3d("suppliers", 640, 570);
export const IlBoxPlus = il3d("purchases", 640, 635);
export const IlIncome = il3d("income", 640, 569);
export const IlWallet = il3d("expenses", 494, 640);
export const IlStats = il3d("stats", 640, 601);
export const IlReceipt = il3d("history", 551, 640);
export const IlAi = il3d("reports", 517, 640);
export const IlScope = il3d("discovery", 559, 640);
export const IlBag = il3d("sold", 498, 640);

/** The storefront on the home banner (sized by height there). */
export function IlShop({ className }: IlRenderProps) {
  return (
    <Image
      src="/images/pos-banner-3d.png"
      alt=""
      width={605}
      height={640}
      priority
      aria-hidden
      className={cn("w-auto", className)}
    />
  );
}

/** The illustration for each home link (by href) and snapshot card. */
export const LINK_ILLUSTRATIONS: Record<
  string,
  (p: IlRenderProps) => React.JSX.Element
> = {
  "/pos": IlTill,
  "/home": IlChart,
  "/dashboard": IlChart,
  "/inventory": IlBoxes,
  "/customers": IlPeople,
  "/debts": IlHand,
  "/suppliers": IlTruck,
  "/purchases": IlBoxPlus,
  "/income": IlIncome,
  "/expenses": IlWallet,
  "/stats": IlStats,
  "/reports/history": IlReceipt,
  "/reports": IlAi,
  "/product-discovery": IlScope,
};
