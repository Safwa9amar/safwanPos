// Card illustrations for the home page (approved 2026-11-30, "corner" placement).
// Blink duotone drawn with theme tokens (hsl(var(--primary)) at several alphas and
// hsl(var(--card))), so they follow light/dark mode. Decorative: aria-hidden.
import type { SVGProps } from "react";

const C = {
  strong: "hsl(var(--primary))",
  mid: "hsl(var(--primary) / 0.55)",
  soft: "hsl(var(--primary) / 0.28)",
  faint: "hsl(var(--primary) / 0.12)",
  paper: "hsl(var(--card))",
} as const;

type IlProps = SVGProps<SVGSVGElement>;

export function IlTill(props: IlProps) {
  return (
    <svg viewBox="0 0 160 110" aria-hidden focusable="false" {...props}>
      <rect x="18" y="50" width="110" height="52" rx="10" style={{ fill: C.soft }}/><rect x="30" y="30" width="62" height="30" rx="6" strokeWidth="3" style={{ fill: C.faint, stroke: C.strong }}/><rect x="38" y="38" width="30" height="5" rx="2.5" style={{ fill: C.strong }}/><rect x="38" y="47" width="18" height="5" rx="2.5" style={{ fill: C.mid }}/><rect x="100" y="14" width="22" height="44" rx="4" strokeWidth="3" style={{ fill: C.paper, stroke: C.mid }}/><path d="M104 24h14M104 32h10M104 40h12" strokeWidth="2.5" strokeLinecap="round" style={{ stroke: C.strong }}/><g style={{ fill: C.paper }}><rect x="34" y="66" width="12" height="8" rx="2"/><rect x="52" y="66" width="12" height="8" rx="2"/><rect x="70" y="66" width="12" height="8" rx="2"/><rect x="34" y="80" width="12" height="8" rx="2"/><rect x="52" y="80" width="12" height="8" rx="2"/><rect x="70" y="80" width="12" height="8" rx="2" style={{ fill: C.strong }}/></g><circle cx="140" cy="88" r="12" style={{ fill: C.strong }}/><path d="M134 88h12M140 82v12" strokeWidth="3" strokeLinecap="round" style={{ stroke: C.paper }}/>
    </svg>
  );
}

export function IlChart(props: IlProps) {
  return (
    <svg viewBox="0 0 160 110" aria-hidden focusable="false" {...props}>
      <rect x="16" y="20" width="118" height="80" rx="12" style={{ fill: C.faint }}/><rect x="34" y="62" width="14" height="26" rx="4" style={{ fill: C.soft }}/><rect x="56" y="48" width="14" height="40" rx="4" style={{ fill: C.mid }}/><rect x="78" y="36" width="14" height="52" rx="4" style={{ fill: C.strong }}/><rect x="100" y="54" width="14" height="34" rx="4" style={{ fill: C.soft }}/><path d="M30 56 54 42l22 6 26-22" strokeWidth="3" strokeLinecap="round" style={{ stroke: C.strong, fill: "none" }}/><circle cx="102" cy="26" r="5" style={{ fill: C.strong }}/><circle cx="140" cy="28" r="10" strokeWidth="3" style={{ fill: C.paper, stroke: C.mid }}/><path d="m137 28 2 2 4-4" strokeWidth="2.5" strokeLinecap="round" style={{ stroke: C.strong, fill: "none" }}/>
    </svg>
  );
}

export function IlBoxes(props: IlProps) {
  return (
    <svg viewBox="0 0 160 110" aria-hidden focusable="false" {...props}>
      <rect x="20" y="58" width="48" height="42" rx="6" style={{ fill: C.soft }}/><rect x="72" y="58" width="48" height="42" rx="6" strokeWidth="3" style={{ fill: C.faint, stroke: C.mid }}/><rect x="46" y="18" width="48" height="42" rx="6" strokeWidth="3" style={{ fill: C.faint, stroke: C.strong }}/><path d="M62 18v14h16V18M36 58v12h16V58M88 58v12h16V58" strokeWidth="3" style={{ stroke: C.strong, fill: "none" }}/><rect x="126" y="70" width="22" height="30" rx="4" style={{ fill: C.strong }}/><path d="M131 80h12M131 88h8" strokeWidth="2.5" strokeLinecap="round" style={{ stroke: C.paper }}/>
    </svg>
  );
}

export function IlPeople(props: IlProps) {
  return (
    <svg viewBox="0 0 160 110" aria-hidden focusable="false" {...props}>
      <circle cx="58" cy="40" r="16" style={{ fill: C.soft }}/><path d="M28 100c0-20 14-34 30-34s30 14 30 34z" style={{ fill: C.soft }}/><circle cx="104" cy="34" r="18" strokeWidth="3" style={{ fill: C.faint, stroke: C.strong }}/><path d="M70 104c0-22 16-38 34-38s34 16 34 38z" strokeWidth="3" style={{ fill: C.faint, stroke: C.strong }}/><circle cx="140" cy="22" r="9" style={{ fill: C.strong }}/><path d="M136 22h8M140 18v8" strokeWidth="2.5" strokeLinecap="round" style={{ stroke: C.paper }}/>
    </svg>
  );
}

export function IlCoins(props: IlProps) {
  return (
    <svg viewBox="0 0 160 110" aria-hidden focusable="false" {...props}>
      <ellipse cx="60" cy="92" rx="34" ry="9" style={{ fill: C.soft }}/><rect x="26" y="66" width="68" height="26" style={{ fill: C.soft }}/><ellipse cx="60" cy="66" rx="34" ry="9" strokeWidth="3" style={{ fill: C.faint, stroke: C.strong }}/><ellipse cx="60" cy="52" rx="34" ry="9" strokeWidth="3" style={{ fill: C.faint, stroke: C.mid }}/><ellipse cx="60" cy="38" rx="34" ry="9" strokeWidth="3" style={{ fill: C.faint, stroke: C.strong }}/><circle cx="118" cy="48" r="24" style={{ fill: C.strong }}/>
    </svg>
  );
}

export function IlHand(props: IlProps) {
  return (
    <svg viewBox="0 0 160 110" aria-hidden focusable="false" {...props}>
      <path d="M14 92h34l30 6 46-20c8-4 4-14-4-12l-34 10" strokeWidth="3" strokeLinejoin="round" style={{ fill: C.faint, stroke: C.mid }}/><path d="M48 80h40c6 0 6 10 0 10H66" strokeWidth="3" strokeLinecap="round" style={{ fill: "none", stroke: C.strong }}/><circle cx="96" cy="40" r="18" style={{ fill: C.strong }}/><circle cx="124" cy="26" r="13" style={{ fill: C.soft }}/><circle cx="72" cy="22" r="10" style={{ fill: C.soft }}/><path d="M90 40h12M96 34v12" strokeWidth="3" strokeLinecap="round" style={{ stroke: C.paper }}/>
    </svg>
  );
}

export function IlTruck(props: IlProps) {
  return (
    <svg viewBox="0 0 160 110" aria-hidden focusable="false" {...props}>
      <rect x="14" y="34" width="82" height="50" rx="8" strokeWidth="3" style={{ fill: C.faint, stroke: C.strong }}/><path d="M96 48h26l18 18v18H96z" style={{ fill: C.soft }}/><rect x="104" y="54" width="16" height="12" rx="2" style={{ fill: C.paper }}/><circle cx="40" cy="88" r="11" style={{ fill: C.strong }}/><circle cx="118" cy="88" r="11" style={{ fill: C.strong }}/><circle cx="40" cy="88" r="4" style={{ fill: C.paper }}/><circle cx="118" cy="88" r="4" style={{ fill: C.paper }}/><path d="M28 50h36M28 62h24" strokeWidth="4" strokeLinecap="round" style={{ stroke: C.mid }}/>
    </svg>
  );
}

export function IlBoxPlus(props: IlProps) {
  return (
    <svg viewBox="0 0 160 110" aria-hidden focusable="false" {...props}>
      <path d="M30 44 76 26l46 18v46L76 108 30 90z" strokeWidth="3" strokeLinejoin="round" style={{ fill: C.faint, stroke: C.mid }}/><path d="M30 44l46 18 46-18M76 62v46" strokeWidth="3" style={{ stroke: C.mid, fill: "none" }}/><path d="M53 35l46 18" strokeWidth="5" style={{ stroke: C.strong }}/><circle cx="128" cy="30" r="16" style={{ fill: C.strong }}/><path d="M120 30h16M128 22v16" strokeWidth="3.5" strokeLinecap="round" style={{ stroke: C.paper }}/>
    </svg>
  );
}

export function IlIncome(props: IlProps) {
  return (
    <svg viewBox="0 0 160 110" aria-hidden focusable="false" {...props}>
      <rect x="16" y="46" width="96" height="54" rx="8" style={{ fill: C.soft }}/><rect x="26" y="36" width="96" height="54" rx="8" strokeWidth="3" style={{ fill: C.faint, stroke: C.strong }}/><circle cx="74" cy="63" r="12" strokeWidth="3" style={{ fill: C.paper, stroke: C.mid }}/><path d="M130 86V30m0 0-12 12m12-12 12 12" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: C.strong, fill: "none" }}/>
    </svg>
  );
}

export function IlWallet(props: IlProps) {
  return (
    <svg viewBox="0 0 160 110" aria-hidden focusable="false" {...props}>
      <rect x="16" y="34" width="100" height="64" rx="12" strokeWidth="3" style={{ fill: C.faint, stroke: C.strong }}/><rect x="80" y="52" width="40" height="26" rx="8" style={{ fill: C.soft }}/><circle cx="96" cy="65" r="5" style={{ fill: C.strong }}/><path d="M24 34l58-18 10 18" style={{ fill: C.soft }}/><path d="M138 40v46m0 0-12-12m12 12 12-12" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: C.mid, fill: "none" }}/>
    </svg>
  );
}

export function IlStats(props: IlProps) {
  return (
    <svg viewBox="0 0 160 110" aria-hidden focusable="false" {...props}>
      <circle cx="64" cy="58" r="40" style={{ fill: C.faint }}/><path d="M64 58V18a40 40 0 0 1 38 28z" style={{ fill: C.strong }}/><path d="M64 58l38-12a40 40 0 0 1-14 44z" style={{ fill: C.soft }}/><circle cx="118" cy="78" r="18" strokeWidth="4" style={{ fill: C.paper, stroke: C.strong }}/><path d="m131 91 14 14" strokeWidth="6" strokeLinecap="round" style={{ stroke: C.strong }}/>
    </svg>
  );
}

export function IlReceipt(props: IlProps) {
  return (
    <svg viewBox="0 0 160 110" aria-hidden focusable="false" {...props}>
      <path d="M34 12h64v90l-8-6-8 6-8-6-8 6-8-6-8 6-8-6-8 6z" strokeWidth="3" strokeLinejoin="round" style={{ fill: C.paper, stroke: C.mid }}/><path d="M46 30h40M46 42h28M46 54h36M46 66h22" strokeWidth="5" strokeLinecap="round" style={{ stroke: C.soft }}/><circle cx="118" cy="62" r="26" strokeWidth="3" style={{ fill: C.faint, stroke: C.strong }}/><path d="M118 48v14l10 6" strokeWidth="4" strokeLinecap="round" style={{ stroke: C.strong, fill: "none" }}/>
    </svg>
  );
}

export function IlAi(props: IlProps) {
  return (
    <svg viewBox="0 0 160 110" aria-hidden focusable="false" {...props}>
      <rect x="28" y="34" width="72" height="58" rx="16" strokeWidth="3" style={{ fill: C.faint, stroke: C.strong }}/><circle cx="50" cy="62" r="7" style={{ fill: C.strong }}/><circle cx="78" cy="62" r="7" style={{ fill: C.strong }}/><path d="M54 78h20" strokeWidth="4" strokeLinecap="round" style={{ stroke: C.mid }}/><path d="M64 34V20" strokeWidth="3" style={{ stroke: C.strong }}/><circle cx="64" cy="16" r="5" style={{ fill: C.strong }}/><path d="M122 26l5 12 12 5-12 5-5 12-5-12-12-5 12-5z" style={{ fill: C.strong }}/><path d="M134 66l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" style={{ fill: C.soft }}/>
    </svg>
  );
}

export function IlScope(props: IlProps) {
  return (
    <svg viewBox="0 0 160 110" aria-hidden focusable="false" {...props}>
      <path d="M24 70 96 34l10 20-72 36z" strokeWidth="3" strokeLinejoin="round" style={{ fill: C.faint, stroke: C.strong }}/><path d="M96 34l14-7 10 20-14 7" strokeWidth="3" strokeLinejoin="round" style={{ fill: C.soft, stroke: C.strong }}/><path d="M62 80l-14 24M70 76l14 28" strokeWidth="4" strokeLinecap="round" style={{ stroke: C.mid }}/><path d="M132 14l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" style={{ fill: C.strong }}/><circle cx="146" cy="44" r="4" style={{ fill: C.soft }}/><circle cx="118" cy="12" r="3" style={{ fill: C.soft }}/>
    </svg>
  );
}

export function IlBag(props: IlProps) {
  return (
    <svg viewBox="0 0 160 110" aria-hidden focusable="false" {...props}>
      <path d="M40 40h64l8 62H32z" strokeWidth="3" strokeLinejoin="round" style={{ fill: C.faint, stroke: C.strong }}/><path d="M56 48V36a16 16 0 0 1 32 0v12" strokeWidth="3" style={{ stroke: C.strong, fill: "none" }}/><circle cx="126" cy="70" r="18" style={{ fill: C.soft }}/>
    </svg>
  );
}

export function IlShop(props: IlProps) {
  return (
    <svg viewBox="0 0 200 120" aria-hidden focusable="false" {...props}>
      <rect x="30" y="50" width="130" height="66" rx="8" style={{ fill: "rgb(255 255 255 / .22)" }}/><path d="M22 50h146l-12-26H34z" style={{ fill: "rgb(255 255 255 / .9)" }}/><path d="M34 24h122" strokeWidth="3" style={{ stroke: C.paper }}/><g style={{ fill: C.mid }}><path d="M40 50a12 10 0 0 0 24 0zM64 50a12 10 0 0 0 24 0zM88 50a12 10 0 0 0 24 0zM112 50a12 10 0 0 0 24 0zM136 50a12 10 0 0 0 24 0z"/></g><rect x="50" y="76" width="34" height="40" rx="4" style={{ fill: "rgb(255 255 255 / .9)" }}/><rect x="100" y="74" width="46" height="26" rx="4" style={{ fill: "rgb(255 255 255 / .45)" }}/><circle cx="178" cy="30" r="10" style={{ fill: "rgb(255 255 255 / .35)" }}/>
    </svg>
  );
}

/** The illustration for each home link (by href) and snapshot card. */
export const LINK_ILLUSTRATIONS: Record<string, (p: IlProps) => React.JSX.Element> = {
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
