import tailwindcssAnimate from 'tailwindcss-animate';
import plugin from 'tailwindcss/plugin';
import type {Config} from 'tailwindcss';

export default {
  darkMode: ['class'],
  // Every animation of the theme is ALWAYS emitted with its @keyframes. Several are used by plain CSS in globals.css
  // (`animation: pop-close …`) and by the Web Animations API, not through an `animate-*` class; Tailwind only writes the
  // @keyframes of utilities it sees, and a missing close keyframe makes Radix wait for ever for `animationend`
  // (popovers, menus and selects then never close).
  safelist: [{ pattern: /^animate-/ }],
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        body: ['var(--font-inter)', 'var(--font-cairo)', 'sans-serif'],
        inter: ['var(--font-inter)', 'system-ui', 'sans-serif'],
        cairo: ['var(--font-cairo)', 'system-ui', 'sans-serif'],
        poppins: ['var(--font-poppins)', 'var(--font-inter)', 'sans-serif'],
        headline: ['var(--font-poppins)', 'var(--font-inter)', 'sans-serif'],
        code: ['monospace'],
      },
      boxShadow: {
        sm: 'var(--shadow-sm)',
        DEFAULT: 'var(--shadow-sm)',
        md: 'var(--shadow-md)',
        lg: 'var(--shadow-lg)',
        brand: 'var(--shadow-brand)',
      },
      colors: {
        // Through the raw HSL so `bg-background/10`, `text-background/70`… exist (a plain var() gets no opacity variants).
        background: 'hsl(var(--background-hsl) / <alpha-value>)',
        foreground: 'hsl(var(--foreground))',
        card: {
          DEFAULT: 'hsl(var(--card))',
          foreground: 'hsl(var(--card-foreground))',
        },
        popover: {
          DEFAULT: 'hsl(var(--popover))',
          foreground: 'hsl(var(--popover-foreground))',
        },
        primary: {
          DEFAULT: 'hsl(var(--primary))',
          hover: 'hsl(var(--primary-hover))',
          foreground: 'hsl(var(--primary-foreground))',
        },
        success: {
          DEFAULT: 'hsl(var(--success))',
          foreground: 'hsl(var(--success-foreground))',
        },
        warning: {
          DEFAULT: 'hsl(var(--warning))',
          foreground: 'hsl(var(--warning-foreground))',
        },
        // Raw Blink brand scale, for the odd place a token doesn't fit.
        blink: {
          50: '#FFF1F2',
          100: '#FFE1E3',
          200: '#FDE8EE',
          400: '#FF5E84',
          500: '#EE335F',
          600: '#DE2555',
          700: '#B9003F',
        },
        secondary: {
          DEFAULT: 'hsl(var(--secondary))',
          foreground: 'hsl(var(--secondary-foreground))',
        },
        muted: {
          DEFAULT: 'hsl(var(--muted))',
          foreground: 'hsl(var(--muted-foreground))',
        },
        accent: {
          DEFAULT: 'hsl(var(--accent))',
          foreground: 'hsl(var(--accent-foreground))',
        },
        destructive: {
          DEFAULT: 'hsl(var(--destructive))',
          foreground: 'hsl(var(--destructive-foreground))',
        },
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        chart: {
          '1': 'hsl(var(--chart-1))',
          '2': 'hsl(var(--chart-2))',
          '3': 'hsl(var(--chart-3))',
          '4': 'hsl(var(--chart-4))',
          '5': 'hsl(var(--chart-5))',
        },
        sidebar: {
          DEFAULT: 'hsl(var(--sidebar-background))',
          foreground: 'hsl(var(--sidebar-foreground))',
          primary: 'hsl(var(--sidebar-primary))',
          'primary-foreground': 'hsl(var(--sidebar-primary-foreground))',
          accent: 'hsl(var(--sidebar-accent))',
          'accent-foreground': 'hsl(var(--sidebar-accent-foreground))',
          border: 'hsl(var(--sidebar-border))',
          ring: 'hsl(var(--sidebar-ring))',
        },
      },
      borderRadius: {
        xl: 'calc(var(--radius) + 8px)',
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 4px)',
        sm: 'calc(var(--radius) - 8px)',
      },
      keyframes: {
        'accordion-down': {
          from: {
            height: '0',
            opacity: '0',
          },
          to: {
            height: 'var(--radix-accordion-content-height)',
            opacity: '1',
          },
        },
        'accordion-up': {
          from: {
            height: 'var(--radix-accordion-content-height)',
            opacity: '1',
          },
          to: {
            height: '0',
            opacity: '0',
          },
        },
        'collapsible-down': {
          from: { height: '0', opacity: '0' },
          to: { height: 'var(--radix-collapsible-content-height)', opacity: '1' },
        },
        'collapsible-up': {
          from: { height: 'var(--radix-collapsible-content-height)', opacity: '1' },
          to: { height: '0', opacity: '0' },
        },
        // Pop on a number that changed (quantity, in-cart badge).
        pop: {
          '0%': { transform: 'scale(1)' },
          '40%': { transform: 'scale(1.15)' },
          '100%': { transform: 'scale(1)' },
        },
        // Tint that fades out: a cart line that was just added or grew.
        flash: {
          from: { backgroundColor: 'hsl(var(--primary) / 0.14)' },
          to: { backgroundColor: 'hsl(var(--primary) / 0)' },
        },
        // Enters from the start edge (mirrors in RTL through the --slide-from variable set by the rtl: variant).
        'slide-in': {
          from: { opacity: '0', transform: 'translateX(calc(var(--slide-dir, 1) * -10px))' },
          to: { opacity: '1', transform: 'translateX(0)' },
        },
        'fade-up': {
          from: { opacity: '0', transform: 'translateY(4px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        'fade-in': {
          from: { opacity: '0' },
          to: { opacity: '1' },
        },
        // Scan found nothing. Symmetric, so the same in RTL.
        shake: {
          '0%, 100%': { transform: 'translateX(0)' },
          '20%': { transform: 'translateX(-6px)' },
          '40%': { transform: 'translateX(6px)' },
          '60%': { transform: 'translateX(-4px)' },
          '80%': { transform: 'translateX(3px)' },
        },
        // SVG check mark drawn on (needs pathLength="1" and stroke-dasharray 1).
        check: {
          from: { strokeDashoffset: '1' },
          to: { strokeDashoffset: '0' },
        },
        // The sale-done circle.
        'pop-in': {
          '0%': { opacity: '0', transform: 'scale(0.6)' },
          '60%': { opacity: '1', transform: 'scale(1.06)' },
          '100%': { opacity: '1', transform: 'scale(1)' },
        },
        'pad-in': {
          from: { opacity: '0', transform: 'scale(0.96) translateY(6px)' },
          to: { opacity: '1', transform: 'scale(1) translateY(0)' },
        },
        'fade-out': {
          from: { opacity: '1' },
          to: { opacity: '0' },
        },
        'soft-pulse': {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0.6' },
        },
        // Page sections / list rows entering. Use the individual `translate` / `scale` properties so they compose with
        // elements that already position themselves with `transform`, and so nothing is left behind after the animation.
        'reveal-up': {
          from: { opacity: '0', translate: '0 8px' },
          to: { opacity: '1', translate: '0 0' },
        },
        'reveal-scale': {
          from: { opacity: '0', scale: '0.96' },
          to: { opacity: '1', scale: '1' },
        },
        // Dialog: fade + scale from 0.96 + a slight rise. Exit is shorter and plainer.
        'dialog-in': {
          from: { opacity: '0', scale: '0.96', translate: '0 8px' },
          to: { opacity: '1', scale: '1', translate: '0 0' },
        },
        'dialog-out': {
          from: { opacity: '1', scale: '1' },
          to: { opacity: '0', scale: '0.98' },
        },
        // Popovers / menus / selects / tooltips: scale from the trigger side (--motion-origin) with a 4px nudge (--pop-y).
        'pop-open': {
          from: { opacity: '0', scale: '0.96', translate: '0 var(--pop-y, 0px)' },
          to: { opacity: '1', scale: '1', translate: '0 0' },
        },
        'pop-close': {
          from: { opacity: '1', scale: '1' },
          to: { opacity: '0', scale: '0.97' },
        },
        // Skeleton shimmer: a highlight band travelling across (reversed in RTL from the stylesheet).
        shimmer: {
          from: { translate: '-100% 0' },
          to: { translate: '100% 0' },
        },
        // Bell: one short wiggle when the unread count goes up.
        wiggle: {
          '0%, 100%': { rotate: '0deg' },
          '20%': { rotate: '-14deg' },
          '40%': { rotate: '12deg' },
          '60%': { rotate: '-8deg' },
          '80%': { rotate: '4deg' },
        },
        // A ring that blooms and fades around a tile that was just added to (till).
        'ring-out': {
          '0%': { boxShadow: '0 0 0 0 hsl(var(--primary) / 0.45)' },
          '100%': { boxShadow: '0 0 0 6px hsl(var(--primary) / 0)' },
        },
        // Bars grow from their start edge.
        'grow-x': {
          from: { scale: '0 1' },
          to: { scale: '1 1' },
        },
        // Check mark pop for checkbox / radio indicators.
        'indicator-in': {
          from: { opacity: '0', scale: '0.5' },
          to: { opacity: '1', scale: '1' },
        },
        // Toast progress line (auto-dismiss countdown).
        'drain-x': {
          from: { scale: '1 1' },
          to: { scale: '0 1' },
        },
      },
      animation: {
        'collapsible-down': 'collapsible-down 180ms var(--ease-out)',
        'collapsible-up': 'collapsible-up 160ms var(--ease-in)',
        pop: 'pop 200ms var(--ease-out)',
        flash: 'flash 500ms ease-out both',
        'slide-in': 'slide-in 180ms var(--ease-out) both',
        'fade-up': 'fade-up 160ms var(--ease-out) both',
        'fade-in': 'fade-in 160ms var(--ease-out) both',
        shake: 'shake 300ms ease-in-out',
        check: 'check 320ms var(--ease-out) 140ms both',
        'pop-in': 'pop-in 260ms var(--ease-out) both',
        'pad-in': 'pad-in 140ms var(--ease-out) both',
        'sale-out': 'fade-out 150ms var(--ease-in) 550ms both',
        'soft-pulse': 'soft-pulse 1.4s ease-in-out infinite',
        'reveal-up': 'reveal-up 220ms var(--ease-out) backwards',
        'reveal-scale': 'reveal-scale 220ms var(--ease-out) backwards',
        'dialog-in': 'dialog-in 200ms var(--ease-out) backwards',
        'dialog-out': 'dialog-out 120ms var(--ease-in) both',
        'pop-open': 'pop-open 160ms var(--ease-out) backwards',
        'pop-close': 'pop-close 110ms var(--ease-in) both',
        shimmer: 'shimmer 1.6s ease-in-out infinite',
        wiggle: 'wiggle 450ms ease-in-out',
        'ring-out': 'ring-out 420ms ease-out',
        'grow-x': 'grow-x 500ms var(--ease-out) backwards',
        'indicator-in': 'indicator-in 180ms var(--ease-out) both',
        'drain-x': 'drain-x linear forwards',
        'accordion-down': 'accordion-down 200ms var(--ease-out)',
        'accordion-up': 'accordion-up 160ms var(--ease-in)',
      },
    },
  },
  plugins: [
    tailwindcssAnimate,
    // `kbd:` = a device with a mouse or trackpad (so most likely a keyboard). Keyboard-shortcut hints use it instead of
    // a screen width: a phone or touch tablet never shows them, a narrow desktop window still does.
    plugin(({ addVariant }) => addVariant('kbd', '@media (hover: hover) and (pointer: fine)')),
  ],
} satisfies Config;
