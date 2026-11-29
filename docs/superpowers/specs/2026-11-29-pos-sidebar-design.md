# Blink POS sidebar redesign (approved 2026-11-29)

Visual reference: `.superpowers/brainstorm/*/content/sidebar-full.html` (expanded and collapsed, 1194×834 tablet frame).

## Goal
Replace today's flat sidebar (about 20 links in 6 text sections) with a sidebar that looks like the Blink app. It has 6 areas that expand like an accordion, live counters, the store card on top, and the person at the till with a lock button at the bottom. It collapses to an 84px icon rail.

## Information architecture
| Area | Icon | Pages (role gate = `src/middleware.ts`) | Counter on area / page |
|---|---|---|---|
| Sell | ShoppingBag | Till `/pos` (all), Online orders `/orders` (all), Sales history `/reports/history` (owner/manager/repair) | pending online orders (red) |
| Catalog | Package | Products `/inventory` (all), Packs `/packs` (owner/manager), Blink library `/product-discovery` (all), Suppliers & purchases `/suppliers` (all; `/purchases` lights it too) | low-stock products (amber), packs in review (grey) |
| Customers | Users | Customers `/customers`, Debts `/debts` (all) | customers who owe (grey) |
| Repairs | Wrench | Repair jobs `/repairs`, Part purchases `/repairs/purchases`, Repair stats `/repairs/stats` (owner/manager/repair) | repairs ready for pickup (grey) |
| Money | Wallet | Statistics `/stats`, Income `/income`, Expenses `/expenses`, AI reports `/reports` (+ saved `/reports/ai-history`) (owner/manager/repair) | none |
| Store | Store | Store settings `/store`, Strategy & Blink AI `/strategy`, Staff `/settings/users`, Invoice `/settings/invoice`, Settings `/settings` (owner/manager) | none |

`/home` (dashboard) stays reachable from the logo link. It becomes the first page of Sell only if it's still used; the Figma sales dashboard will replace it later. Areas and pages a role can't open are hidden.

## Layout (expanded, 264px)
1. **Brand row**: Blink wordmark, plus a collapse button (panel icon) that toggles the rail; the state is remembered in a cookie.
2. **Store card**: store logo (40px, rounded 12), name, a live dot showing open (green) or closed (grey) with the city/wilaya. The pink-tint gradient card has a `tint300` border. Clicking it opens the existing store switcher for owners with several stores; otherwise it links to `/store` for owner/manager.
3. **Find a page** (⌘K / Ctrl+K): a command palette listing every page the role can open (shadcn `CommandDialog`, already a dependency through `cmdk`).
4. **Areas**: an accordion where the area of the current route is open by default. An area row has a 32px icon tile, which is pink with a glow when active and slate otherwise, the label, an optional counter and a chevron. Pages are indented under a 2px pink guide line, each a pill-shaped link with a 16px icon; the active page has a `tint50` background and `primary-600` bold text. Several areas can be open at once.
5. **Footer**:
   - Alerts (the existing `NotificationsBell` sheet), To do (the existing `RequiredActionsIndicator` sheet), and the language switcher, as three compact buttons with count dots.
   - A user card with avatar, name and a role chip, plus a dark **Lock till** button (existing `lockTill`). Clicking the card opens the existing user menu (switch store, logout).

## Collapsed (84px rail)
The Blink "B" mark, the store logo, the 6 area tiles (icon plus short label, counter dot), then alerts and the avatar. Tapping an area tile opens a floating flyout with that area's pages; it closes on outside click, Escape or navigation. The tooltip shows the area name.

## Header
The top header keeps only the menu trigger (mobile), breadcrumbs, online-orders quick link, theme toggle and lock. The store switcher, notifications, required actions, language and user menu move into the sidebar. On a phone (<768px) the sidebar is an off-canvas sheet in the expanded layout.

## Data: `GET /pos/nav` (blink-server, tag `pos`, any till role)
Returns `{ store: { open: boolean, next_open_at: string|null, city: string|null }, counts: { orders_pending, low_stock, packs_in_review, customers_owing, repairs_ready } }`.
- **Store open state**: `storeOpenState()` on the token's store.
- **Counts**: each is a `head`/count query scoped to `store_id`, using the same rules as the screens:
  - orders pending: `merchant_status = pending` on active orders, the same set as `/pos/orders/count`
  - low stock: `stock <= min_stock` when `min_stock > 0`, else `stock <= 5`, the low-stock rule in `lib/low-stock.ts`
  - packs in review: `store_packs.status = under_review`
  - customers owing: `pos_customers.balance > 0`
  - repairs ready: `pos_repair_jobs.status = 'READY'`
- **Roles**: `packs_in_review` is `null` for cashier and repair staff, and `repairs_ready` is `null` for cashiers.

The POS polls it every 60s, pausing while the tab is hidden (reuse `src/components/store/use-polled.ts`), and refreshes on navigation. If it fails, counters are hidden and nothing else changes.

## Styling
Blink tokens only: `primary`, `primary-hover`, the tints, slate, `success`, `warning`, set in `globals.css`/Tailwind by the shell. Fonts are Inter for UI and Poppins for the brand. RTL uses logical properties only, so the guide line and indentation mirror correctly. Dark theme comes from the existing CSS variables.

## i18n
New `sidebar.*` keys for area names, page names and footer labels in en, fr and ar. Existing keys are reused where they exist.

## Out of scope
The till, payment and dashboard redesign, which are the next brainstorm steps.

## Testing
- Pure helpers get vitest: the nav model filtered by role, active area/page from a pathname (including `/purchases` lighting Suppliers & purchases and `/repairs/stats` not lighting Repair jobs), and counter formatting.
- The server count rules get a node test where they're pure.
- `tsc`, lint, build, a production smoke of the role gates and the pages.
