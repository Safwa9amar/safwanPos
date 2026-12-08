// Card illustrations for the home page (approved 2026-11-30: "corner" placement, soft 3D).
// Blink duotone drawn with theme tokens (hsl(var(--primary)) at several alphas and
// hsl(var(--card))), so they follow light/dark mode. Decorative: aria-hidden.
import Image from "next/image";
import type { SVGProps } from "react";

import { cn } from "@/lib/utils";

// Tints are mixed into the card colour (not alpha) so they are opaque — the 3D
// lighting needs solid shapes — and still follow light/dark mode.
const tint = (pct: number) =>
  `color-mix(in srgb, hsl(var(--primary)) ${pct}%, hsl(var(--card)))`;
const C = {
  strong: "hsl(var(--primary))",
  mid: tint(55),
  soft: tint(28),
  faint: tint(12),
  paper: "hsl(var(--card))",
} as const;

type IlProps = SVGProps<SVGSVGElement>;
type IlRenderProps = { className?: string };

/**
 * The soft 3D ("matte clay") look of the illustrations: one shared SVG filter —
 * gentle shading from a top-left light, a faint sheen and a soft shadow in the
 * theme's pink. Render <IlDefs /> once on any page that shows illustrations.
 */
export function IlDefs() {
  return (
    <svg
      width="0"
      height="0"
      aria-hidden
      focusable="false"
      style={{ position: "absolute" }}
    >
      <defs>
        <filter
          id="blink-il-3d"
          x="-25%"
          y="-25%"
          width="150%"
          height="160%"
          colorInterpolationFilters="sRGB"
        >
          <feGaussianBlur in="SourceAlpha" stdDeviation="3" result="bump" />
          <feDiffuseLighting
            in="bump"
            surfaceScale="2"
            diffuseConstant="1.06"
            lightingColor="#ffffff"
            result="diff"
          >
            <feDistantLight azimuth="225" elevation="62" />
          </feDiffuseLighting>
          <feBlend
            in="SourceGraphic"
            in2="diff"
            mode="multiply"
            result="shaded"
          />
          <feSpecularLighting
            in="bump"
            surfaceScale="2"
            specularConstant="0.35"
            specularExponent="12"
            lightingColor="#ffffff"
            result="spec"
          >
            <feDistantLight azimuth="225" elevation="58" />
          </feSpecularLighting>
          <feComposite
            in="spec"
            in2="SourceAlpha"
            operator="in"
            result="specIn"
          />
          <feComposite
            in="shaded"
            in2="specIn"
            operator="arithmetic"
            k1="0"
            k2="1"
            k3="0.45"
            k4="0"
            result="lit"
          />
          <feComposite
            in="lit"
            in2="SourceAlpha"
            operator="in"
            result="litClip"
          />
          <feGaussianBlur in="SourceAlpha" stdDeviation="3.6" result="sb" />
          <feOffset in="sb" dx="1" dy="4" result="so" />
          <feFlood
            style={{ floodColor: "hsl(var(--primary))", floodOpacity: 0.18 }}
          />
          <feComposite in2="so" operator="in" result="shadow" />
          <feMerge>
            <feMergeNode in="shadow" />
            <feMergeNode in="litClip" />
          </feMerge>
        </filter>
      </defs>
    </svg>
  );
}

export function IlTill({ className }: IlRenderProps) {
  return (
    <Image
      src="/images/pos-till-3d.png"
      alt=""
      width={640}
      height={542}
      aria-hidden
      className={cn("h-auto", className)}
    />
  );
}

export function IlChart(props: IlProps) {
  return (
    <svg viewBox="0 0 160 110" aria-hidden focusable="false" {...props}>
      <rect
        filter="url(#blink-il-3d)"
        x="16"
        y="20"
        width="118"
        height="80"
        rx="12"
        style={{ fill: C.faint }}
      />
      <rect
        filter="url(#blink-il-3d)"
        x="34"
        y="62"
        width="14"
        height="26"
        rx="4"
        style={{ fill: C.soft }}
      />
      <rect
        filter="url(#blink-il-3d)"
        x="56"
        y="48"
        width="14"
        height="40"
        rx="4"
        style={{ fill: C.mid }}
      />
      <rect
        filter="url(#blink-il-3d)"
        x="78"
        y="36"
        width="14"
        height="52"
        rx="4"
        style={{ fill: C.strong }}
      />
      <rect
        filter="url(#blink-il-3d)"
        x="100"
        y="54"
        width="14"
        height="34"
        rx="4"
        style={{ fill: C.soft }}
      />
      <path
        filter="url(#blink-il-3d)"
        d="M30 56 54 42l22 6 26-22"
        strokeWidth="3"
        strokeLinecap="round"
        style={{ stroke: C.strong, fill: "none" }}
      />
      <circle
        filter="url(#blink-il-3d)"
        cx="102"
        cy="26"
        r="5"
        style={{ fill: C.strong }}
      />
      <circle
        filter="url(#blink-il-3d)"
        cx="140"
        cy="28"
        r="10"
        strokeWidth="3"
        style={{ fill: C.paper, stroke: C.mid }}
      />
      <path
        filter="url(#blink-il-3d)"
        d="m137 28 2 2 4-4"
        strokeWidth="2.5"
        strokeLinecap="round"
        style={{ stroke: C.strong, fill: "none" }}
      />
    </svg>
  );
}

export function IlBoxes(props: IlProps) {
  return (
    <svg viewBox="0 0 160 110" aria-hidden focusable="false" {...props}>
      <rect
        filter="url(#blink-il-3d)"
        x="20"
        y="58"
        width="48"
        height="42"
        rx="6"
        style={{ fill: C.soft }}
      />
      <rect
        filter="url(#blink-il-3d)"
        x="72"
        y="58"
        width="48"
        height="42"
        rx="6"
        strokeWidth="3"
        style={{ fill: C.faint, stroke: C.mid }}
      />
      <rect
        filter="url(#blink-il-3d)"
        x="46"
        y="18"
        width="48"
        height="42"
        rx="6"
        strokeWidth="3"
        style={{ fill: C.faint, stroke: C.strong }}
      />
      <path
        filter="url(#blink-il-3d)"
        d="M62 18v14h16V18M36 58v12h16V58M88 58v12h16V58"
        strokeWidth="3"
        style={{ stroke: C.strong, fill: "none" }}
      />
      <rect
        filter="url(#blink-il-3d)"
        x="126"
        y="70"
        width="22"
        height="30"
        rx="4"
        style={{ fill: C.strong }}
      />
      <path
        filter="url(#blink-il-3d)"
        d="M131 80h12M131 88h8"
        strokeWidth="2.5"
        strokeLinecap="round"
        style={{ stroke: C.paper }}
      />
    </svg>
  );
}

export function IlPeople(props: IlProps) {
  return (
    <svg viewBox="0 0 160 110" aria-hidden focusable="false" {...props}>
      <circle
        filter="url(#blink-il-3d)"
        cx="58"
        cy="40"
        r="16"
        style={{ fill: C.soft }}
      />
      <path
        filter="url(#blink-il-3d)"
        d="M28 100c0-20 14-34 30-34s30 14 30 34z"
        style={{ fill: C.soft }}
      />
      <circle
        filter="url(#blink-il-3d)"
        cx="104"
        cy="34"
        r="18"
        strokeWidth="3"
        style={{ fill: C.faint, stroke: C.strong }}
      />
      <path
        filter="url(#blink-il-3d)"
        d="M70 104c0-22 16-38 34-38s34 16 34 38z"
        strokeWidth="3"
        style={{ fill: C.faint, stroke: C.strong }}
      />
      <circle
        filter="url(#blink-il-3d)"
        cx="140"
        cy="22"
        r="9"
        style={{ fill: C.strong }}
      />
      <path
        filter="url(#blink-il-3d)"
        d="M136 22h8M140 18v8"
        strokeWidth="2.5"
        strokeLinecap="round"
        style={{ stroke: C.paper }}
      />
    </svg>
  );
}

export function IlCoins(props: IlProps) {
  return (
    <svg viewBox="0 0 160 110" aria-hidden focusable="false" {...props}>
      <ellipse
        filter="url(#blink-il-3d)"
        cx="60"
        cy="92"
        rx="34"
        ry="9"
        style={{ fill: C.soft }}
      />
      <rect
        filter="url(#blink-il-3d)"
        x="26"
        y="66"
        width="68"
        height="26"
        style={{ fill: C.soft }}
      />
      <ellipse
        filter="url(#blink-il-3d)"
        cx="60"
        cy="66"
        rx="34"
        ry="9"
        strokeWidth="3"
        style={{ fill: C.faint, stroke: C.strong }}
      />
      <ellipse
        filter="url(#blink-il-3d)"
        cx="60"
        cy="52"
        rx="34"
        ry="9"
        strokeWidth="3"
        style={{ fill: C.faint, stroke: C.mid }}
      />
      <ellipse
        filter="url(#blink-il-3d)"
        cx="60"
        cy="38"
        rx="34"
        ry="9"
        strokeWidth="3"
        style={{ fill: C.faint, stroke: C.strong }}
      />
      <circle
        filter="url(#blink-il-3d)"
        cx="118"
        cy="48"
        r="24"
        style={{ fill: C.strong }}
      />
    </svg>
  );
}

export function IlHand(props: IlProps) {
  return (
    <svg viewBox="0 0 160 110" aria-hidden focusable="false" {...props}>
      <path
        filter="url(#blink-il-3d)"
        d="M14 92h34l30 6 46-20c8-4 4-14-4-12l-34 10"
        strokeWidth="3"
        strokeLinejoin="round"
        style={{ fill: C.faint, stroke: C.mid }}
      />
      <path
        filter="url(#blink-il-3d)"
        d="M48 80h40c6 0 6 10 0 10H66"
        strokeWidth="3"
        strokeLinecap="round"
        style={{ fill: "none", stroke: C.strong }}
      />
      <circle
        filter="url(#blink-il-3d)"
        cx="96"
        cy="40"
        r="18"
        style={{ fill: C.strong }}
      />
      <circle
        filter="url(#blink-il-3d)"
        cx="124"
        cy="26"
        r="13"
        style={{ fill: C.soft }}
      />
      <circle
        filter="url(#blink-il-3d)"
        cx="72"
        cy="22"
        r="10"
        style={{ fill: C.soft }}
      />
      <path
        filter="url(#blink-il-3d)"
        d="M90 40h12M96 34v12"
        strokeWidth="3"
        strokeLinecap="round"
        style={{ stroke: C.paper }}
      />
    </svg>
  );
}

export function IlTruck(props: IlProps) {
  return (
    <svg viewBox="0 0 160 110" aria-hidden focusable="false" {...props}>
      <rect
        filter="url(#blink-il-3d)"
        x="14"
        y="34"
        width="82"
        height="50"
        rx="8"
        strokeWidth="3"
        style={{ fill: C.faint, stroke: C.strong }}
      />
      <path
        filter="url(#blink-il-3d)"
        d="M96 48h26l18 18v18H96z"
        style={{ fill: C.soft }}
      />
      <rect
        filter="url(#blink-il-3d)"
        x="104"
        y="54"
        width="16"
        height="12"
        rx="2"
        style={{ fill: C.paper }}
      />
      <circle
        filter="url(#blink-il-3d)"
        cx="40"
        cy="88"
        r="11"
        style={{ fill: C.strong }}
      />
      <circle
        filter="url(#blink-il-3d)"
        cx="118"
        cy="88"
        r="11"
        style={{ fill: C.strong }}
      />
      <circle
        filter="url(#blink-il-3d)"
        cx="40"
        cy="88"
        r="4"
        style={{ fill: C.paper }}
      />
      <circle
        filter="url(#blink-il-3d)"
        cx="118"
        cy="88"
        r="4"
        style={{ fill: C.paper }}
      />
      <path
        filter="url(#blink-il-3d)"
        d="M28 50h36M28 62h24"
        strokeWidth="4"
        strokeLinecap="round"
        style={{ stroke: C.mid }}
      />
    </svg>
  );
}

export function IlBoxPlus(props: IlProps) {
  return (
    <svg viewBox="0 0 160 110" aria-hidden focusable="false" {...props}>
      <path
        filter="url(#blink-il-3d)"
        d="M30 44 76 26l46 18v46L76 108 30 90z"
        strokeWidth="3"
        strokeLinejoin="round"
        style={{ fill: C.faint, stroke: C.mid }}
      />
      <path
        filter="url(#blink-il-3d)"
        d="M30 44l46 18 46-18M76 62v46"
        strokeWidth="3"
        style={{ stroke: C.mid, fill: "none" }}
      />
      <path
        filter="url(#blink-il-3d)"
        d="M53 35l46 18"
        strokeWidth="5"
        style={{ stroke: C.strong }}
      />
      <circle
        filter="url(#blink-il-3d)"
        cx="128"
        cy="30"
        r="16"
        style={{ fill: C.strong }}
      />
      <path
        filter="url(#blink-il-3d)"
        d="M120 30h16M128 22v16"
        strokeWidth="3.5"
        strokeLinecap="round"
        style={{ stroke: C.paper }}
      />
    </svg>
  );
}

export function IlIncome(props: IlProps) {
  return (
    <svg viewBox="0 0 160 110" aria-hidden focusable="false" {...props}>
      <rect
        filter="url(#blink-il-3d)"
        x="16"
        y="46"
        width="96"
        height="54"
        rx="8"
        style={{ fill: C.soft }}
      />
      <rect
        filter="url(#blink-il-3d)"
        x="26"
        y="36"
        width="96"
        height="54"
        rx="8"
        strokeWidth="3"
        style={{ fill: C.faint, stroke: C.strong }}
      />
      <circle
        filter="url(#blink-il-3d)"
        cx="74"
        cy="63"
        r="12"
        strokeWidth="3"
        style={{ fill: C.paper, stroke: C.mid }}
      />
      <path
        filter="url(#blink-il-3d)"
        d="M130 86V30m0 0-12 12m12-12 12 12"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{ stroke: C.strong, fill: "none" }}
      />
    </svg>
  );
}

export function IlWallet(props: IlProps) {
  return (
    <svg viewBox="0 0 160 110" aria-hidden focusable="false" {...props}>
      <rect
        filter="url(#blink-il-3d)"
        x="16"
        y="34"
        width="100"
        height="64"
        rx="12"
        strokeWidth="3"
        style={{ fill: C.faint, stroke: C.strong }}
      />
      <rect
        filter="url(#blink-il-3d)"
        x="80"
        y="52"
        width="40"
        height="26"
        rx="8"
        style={{ fill: C.soft }}
      />
      <circle
        filter="url(#blink-il-3d)"
        cx="96"
        cy="65"
        r="5"
        style={{ fill: C.strong }}
      />
      <path
        filter="url(#blink-il-3d)"
        d="M24 34l58-18 10 18"
        style={{ fill: C.soft }}
      />
      <path
        filter="url(#blink-il-3d)"
        d="M138 40v46m0 0-12-12m12 12 12-12"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{ stroke: C.mid, fill: "none" }}
      />
    </svg>
  );
}

export function IlStats(props: IlProps) {
  return (
    <svg viewBox="0 0 160 110" aria-hidden focusable="false" {...props}>
      <circle
        filter="url(#blink-il-3d)"
        cx="64"
        cy="58"
        r="40"
        style={{ fill: C.faint }}
      />
      <path
        filter="url(#blink-il-3d)"
        d="M64 58V18a40 40 0 0 1 38 28z"
        style={{ fill: C.strong }}
      />
      <path
        filter="url(#blink-il-3d)"
        d="M64 58l38-12a40 40 0 0 1-14 44z"
        style={{ fill: C.soft }}
      />
      <circle
        filter="url(#blink-il-3d)"
        cx="118"
        cy="78"
        r="18"
        strokeWidth="4"
        style={{ fill: C.paper, stroke: C.strong }}
      />
      <path
        filter="url(#blink-il-3d)"
        d="m131 91 14 14"
        strokeWidth="6"
        strokeLinecap="round"
        style={{ stroke: C.strong }}
      />
    </svg>
  );
}

export function IlReceipt(props: IlProps) {
  return (
    <svg viewBox="0 0 160 110" aria-hidden focusable="false" {...props}>
      <path
        filter="url(#blink-il-3d)"
        d="M34 12h64v90l-8-6-8 6-8-6-8 6-8-6-8 6-8-6-8 6z"
        strokeWidth="3"
        strokeLinejoin="round"
        style={{ fill: C.paper, stroke: C.mid }}
      />
      <path
        filter="url(#blink-il-3d)"
        d="M46 30h40M46 42h28M46 54h36M46 66h22"
        strokeWidth="5"
        strokeLinecap="round"
        style={{ stroke: C.soft }}
      />
      <circle
        filter="url(#blink-il-3d)"
        cx="118"
        cy="62"
        r="26"
        strokeWidth="3"
        style={{ fill: C.faint, stroke: C.strong }}
      />
      <path
        filter="url(#blink-il-3d)"
        d="M118 48v14l10 6"
        strokeWidth="4"
        strokeLinecap="round"
        style={{ stroke: C.strong, fill: "none" }}
      />
    </svg>
  );
}

export function IlAi(props: IlProps) {
  return (
    <svg viewBox="0 0 160 110" aria-hidden focusable="false" {...props}>
      <rect
        filter="url(#blink-il-3d)"
        x="28"
        y="34"
        width="72"
        height="58"
        rx="16"
        strokeWidth="3"
        style={{ fill: C.faint, stroke: C.strong }}
      />
      <circle
        filter="url(#blink-il-3d)"
        cx="50"
        cy="62"
        r="7"
        style={{ fill: C.strong }}
      />
      <circle
        filter="url(#blink-il-3d)"
        cx="78"
        cy="62"
        r="7"
        style={{ fill: C.strong }}
      />
      <path
        filter="url(#blink-il-3d)"
        d="M54 78h20"
        strokeWidth="4"
        strokeLinecap="round"
        style={{ stroke: C.mid }}
      />
      <path
        filter="url(#blink-il-3d)"
        d="M64 34V20"
        strokeWidth="3"
        style={{ stroke: C.strong }}
      />
      <circle
        filter="url(#blink-il-3d)"
        cx="64"
        cy="16"
        r="5"
        style={{ fill: C.strong }}
      />
      <path
        filter="url(#blink-il-3d)"
        d="M122 26l5 12 12 5-12 5-5 12-5-12-12-5 12-5z"
        style={{ fill: C.strong }}
      />
      <path
        filter="url(#blink-il-3d)"
        d="M134 66l3 7 7 3-7 3-3 7-3-7-7-3 7-3z"
        style={{ fill: C.soft }}
      />
    </svg>
  );
}

export function IlScope(props: IlProps) {
  return (
    <svg viewBox="0 0 160 110" aria-hidden focusable="false" {...props}>
      <path
        filter="url(#blink-il-3d)"
        d="M24 70 96 34l10 20-72 36z"
        strokeWidth="3"
        strokeLinejoin="round"
        style={{ fill: C.faint, stroke: C.strong }}
      />
      <path
        filter="url(#blink-il-3d)"
        d="M96 34l14-7 10 20-14 7"
        strokeWidth="3"
        strokeLinejoin="round"
        style={{ fill: C.soft, stroke: C.strong }}
      />
      <path
        filter="url(#blink-il-3d)"
        d="M62 80l-14 24M70 76l14 28"
        strokeWidth="4"
        strokeLinecap="round"
        style={{ stroke: C.mid }}
      />
      <path
        filter="url(#blink-il-3d)"
        d="M132 14l3 7 7 3-7 3-3 7-3-7-7-3 7-3z"
        style={{ fill: C.strong }}
      />
      <circle
        filter="url(#blink-il-3d)"
        cx="146"
        cy="44"
        r="4"
        style={{ fill: C.soft }}
      />
      <circle
        filter="url(#blink-il-3d)"
        cx="118"
        cy="12"
        r="3"
        style={{ fill: C.soft }}
      />
    </svg>
  );
}

export function IlBag(props: IlProps) {
  return (
    <svg viewBox="0 0 160 110" aria-hidden focusable="false" {...props}>
      <path
        filter="url(#blink-il-3d)"
        d="M40 40h64l8 62H32z"
        strokeWidth="3"
        strokeLinejoin="round"
        style={{ fill: C.faint, stroke: C.strong }}
      />
      <path
        filter="url(#blink-il-3d)"
        d="M56 48V36a16 16 0 0 1 32 0v12"
        strokeWidth="3"
        style={{ stroke: C.strong, fill: "none" }}
      />
      <circle
        filter="url(#blink-il-3d)"
        cx="126"
        cy="70"
        r="18"
        style={{ fill: C.soft }}
      />
    </svg>
  );
}

export function IlShop({ className }: IlRenderProps) {
  return (
    <Image
      src="/images/pos-hero-3d.png"
      alt=""
      width={571}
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
