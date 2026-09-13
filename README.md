# SafwanPOS

A multi-tenant Point-of-Sale system for small retail shops and repair businesses.
One deployment serves many shops: the owner who registers becomes a tenant, and
every cashier or technician they create reads and writes that tenant's data.

The app covers the full shop workflow — selling at the till, inventory and
barcodes, customers and their balances, suppliers and purchase orders, repair
jobs, expenses and other income, and reporting on top of all of it. The UI is
bilingual **English / Arabic** with full right-to-left support.

---

## Stack

| Area | Choice |
| --- | --- |
| Framework | Next.js 15 (App Router, React Server Components, server actions) |
| Language | TypeScript, `strict` |
| UI | React 18, Tailwind CSS, [shadcn/ui](https://ui.shadcn.com) on Radix primitives, `lucide-react` icons |
| Data | Prisma 5 against MySQL |
| Auth | Own implementation — bcrypt password hashes, a signed JWT in an `httpOnly` cookie, `src/middleware.ts` guarding routes |
| i18n | `i18next` + `react-i18next`, JSON resources in `src/locales/{en,ar}` |
| AI | Genkit + Google Gemini — business reports and product discovery (optional) |
| Email | Nodemailer over SMTP — email verification and password reset |
| Charts / PDF / CSV | Recharts, jsPDF + autotable, PapaParse |

---

## Prerequisites

- **Node.js 20** or newer (CI pins 20)
- **npm** (the repo ships a `package-lock.json`; use `npm ci` for reproducible installs)
- **A MySQL 8 database** you can point `DATABASE_URL` at
- Optional: an SMTP account (verification + reset mail) and a **Google Gemini
  API key** (AI features). Both degrade gracefully when absent.

---

## Getting started

```bash
git clone <this-repo> && cd safwanPos
npm ci

cp .env.example .env      # then fill it in — see below
npx prisma migrate dev    # creates the schema and generates the client

npm run dev               # http://localhost:3100
```

The **first account ever registered** becomes the system's `ADMIN` and is the
only one that has to verify its email; every user that admin creates afterwards
is auto-verified and scoped to the admin's tenant.

### `.env`

`.env.example` is the canonical list. Copy it and fill in the values.
`src/lib/env.ts` validates the environment at import time and fails the boot
with a readable message rather than letting a missing variable turn into a
confusing runtime bug later.

| Variable | Required | Notes |
| --- | --- | --- |
| `DATABASE_URL` | yes | MySQL connection string |
| `SHADOW_DATABASE_URL` | for `migrate dev` | A second, empty database Prisma uses to diff migrations |
| `JWT_SECRET` | yes | **At least 32 characters.** Generate with `openssl rand -base64 48` |
| `NEXT_PUBLIC_SITE_URL` | yes | Public base URL; used to build links in outgoing email |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASSWORD` / `EMAIL_FROM` | production | Without these, verification and reset mail cannot be sent |
| `GEMINI_API_KEY` | optional | AI report and product discovery are disabled without it |

Never commit `.env`.

### Database migrations

```bash
npx prisma migrate dev --name describe_your_change   # development
npx prisma migrate deploy                            # production / CI
npx prisma studio                                    # browse the data
```

The schema is **split across files** in `prisma/schema/` (`user.prisma`,
`product.prisma`, `sale.prisma`, `purchase.prisma`, `customer.prisma`,
`supplier.prisma`, `finance.prisma`, `enums.prisma`, …) rather than living in a
single `schema.prisma`. `prisma generate` runs automatically on `postinstall`
and again as part of `npm run build`.

---

## npm scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Next dev server with Turbopack |
| `npm run build` | `prisma generate` then a production `next build` |
| `npm start` | Serve the production build |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | `eslint .` using the flat config in `eslint.config.mjs` |
| `npm run genkit:dev` | Genkit dev UI for the AI flows |
| `npm run genkit:watch` | Same, reloading on change |

CI (`.github/workflows/ci.yml`) runs install → typecheck → lint → build on every
push and pull request, on Node 20, with throwaway `DATABASE_URL` / `JWT_SECRET`
values so `prisma generate` and the env validation pass without secrets.

---

## English / Arabic and RTL conventions

- Translations live in `src/locales/en/*.json` and `src/locales/ar/*.json`,
  namespaced by feature (`pos`, `inventory`, `reports`, …) and merged into one
  flat resource bundle in `src/lib/i18n.ts`. **Add every new key to both
  languages** — a missing Arabic key falls back to the raw key, not to English.
- Read strings with the `useTranslation` hook from `src/hooks/use-translation`.
- The chosen language is stored in `localStorage` **and mirrored into a
  `language` cookie**. The cookie is what `src/app/layout.tsx` reads on the
  server to emit `<html lang dir>` in the first byte of HTML, so Arabic renders
  right-to-left immediately instead of flipping after hydration. If you add
  another place that changes the language, write the cookie there too.
- Direction is carried by the `dir` attribute. In Tailwind, prefer **logical
  properties** — `ms-*`/`me-*`, `ps-*`/`pe-*`, `start-*`/`end-*`, `text-start`
  — over `ml-*`/`mr-*`/`left-*`/`right-*`, so a component mirrors for free.
- Arabic uses the `font-cairo` family, English `font-inter`; the root layout
  picks the right one server-side.

---

## Project layout

```
prisma/
  schema/                Prisma models, split by domain
  migrations/            Generated SQL migrations
src/
  app/                   App Router. One folder per feature area:
    api/auth/*           Login, logout, register, verify-email,
                         request-password-reset, reset-password
    api/products/*       Barcode lookup
    pos/ inventory/      The till, and stock + barcodes
    customers/ suppliers/ purchases/ repairs/
    expenses/ income/ reports/ stats/ billing/ settings/ home/
    login/ forgot-password/ reset-password/ verify-email/
    layout.tsx           Server component — emits lang/dir, exports metadata
    error.tsx            Route-level error boundary (with a reset button)
    global-error.tsx     Last-resort boundary; replaces the root layout
    not-found.tsx        404
  components/
    ui/                  Vendored shadcn/ui primitives — do not hand-edit
    <feature>/           Feature components, mirroring src/app
    root-layout-client.tsx  All client providers, in one wrapper
  context/               React contexts: auth, language, theme, currency,
                         navigation, sound
  hooks/                 Shared hooks (use-translation, use-toast, …)
  lib/
    auth.ts              getSession / requireSession / requireTenantId
    env.ts               Validated environment; isEmailConfigured, isAiConfigured
    prisma.ts            Prisma client singleton
    rate-limit.ts        In-process sliding-window rate limiter
    server-auth.ts       Request-scoped auth helpers
    money.ts i18n.ts email.ts utils.ts
  ai/flows/              Genkit flows (business report, product discovery)
  locales/{en,ar}/       Translation resources
  types/                 Shared TypeScript types
  middleware.ts          Route protection
```

### Two rules worth knowing before you write a query

1. **Scope on `tenantId`, never on the user's own `id`.** `getSession()` in
   `src/lib/auth.ts` returns both; `tenantId` is the owning account. Scoping on
   `id` turns every cashier account into an isolated silo that cannot see the
   shop's own products or sales.
2. **Server actions are public endpoints.** A page being behind `AuthGuard`
   proves nothing about who can POST to the action it imports. Every server
   action and route handler authorises for itself.

---

## Running locally against your own database

The Vercel project uses **one database for Production, Preview and Development**,
so `vercel env pull` gives you production credentials and `npm run dev` would
read and write live shop data. Use a local database instead.

```bash
# 1. Create the databases (MySQL running locally)
mysql -u root -p -e "CREATE DATABASE safwanpos_local; CREATE DATABASE safwanpos_local_shadow;"

# 2. Point local development at them. Next.js loads .env.development.local
#    ahead of .env.local in `next dev`, so this overrides the pulled values.
cat > .env.development.local <<'ENV'
DATABASE_URL="mysql://root:root@127.0.0.1:3306/safwanpos_local"
SHADOW_DATABASE_URL="mysql://root:root@127.0.0.1:3306/safwanpos_local_shadow"
JWT_SECRET="local-development-only-secret-do-not-use-anywhere-else-32plus"
NEXT_PUBLIC_SITE_URL="http://localhost:3100"
ENV

# 3. Create the tables and fill them with demo data
npm run db:push
npm run db:seed

# 4. Start the app
npm run dev
```

`prisma/seed.mjs` refuses to run unless `DATABASE_URL` points at localhost, so it
cannot be aimed at the shared database by accident. It is destructive: it clears
every table before seeding.

### Demo accounts

All four use the password `PosTest!2026`.

| Email | Role | What it is for |
| --- | --- | --- |
| `admin@local.test` | ADMIN | Owns the shop and its data. Full access except `/repairs`. |
| `cashier@local.test` | CASHIER | Staff of the same shop. Should see the owner's catalogue, and be blocked from reports, stats and settings. |
| `repair@local.test` | PHONE_REPAIR | Staff of the same shop, and the only role that can open `/repairs`. |
| `other-shop@local.test` | ADMIN | A separate shop. Must never see any of the data above — this is the account to test tenant isolation with. |

Delete `.env.development.local` to go back to the shared database.

## Deploying this change

This release adds database columns, so production needs a migration. It is
additive only — every new column is nullable or has a default, and no data is
rewritten:

```bash
npx prisma migrate deploy
```

| Column | Purpose |
| --- | --- |
| `Sale.cashierId`, `Payment.cashierId` | Who personally rang up the sale or took the payment. Null on rows recorded before this change. |
| `Customer.creditLimit` | Ceiling on what a customer may owe. Null means no limit. |
| `Product.minStock` | Stock at or below this shows a low-stock warning. Zero disables it. |
| `Customer` unique index | Moves from a global unique email to `(email, userId)`, so two shops can have a customer with the same address. |

**After deploying, six of the seven existing accounts will still be locked out**
of everything except `/billing`, because their trials expired months ago and
nothing in the app can end that state. The billing page's payment buttons are
not wired to anything. Until a payment flow exists, the only way to restore an
account is to set its subscription directly:

```sql
UPDATE User SET subscriptionStatus = 'ACTIVE', trialEndsAt = NULL
WHERE email = 'someone@example.com';
```

The change takes effect at their next sign-in, because the subscription is
carried in the session token.

## Data corrections needed after this change

Two fixes changed how existing rows should be read. The code is correct now;
the historical data is not, and neither can be repaired automatically because
the right answer depends on what actually happened in the shop.

- **Supplier balances are overstated.** Purchase orders used to charge the
  supplier the full order value the moment the order was placed, and receiving
  stock never adjusted it — so an order of 100 units of which 30 arrived still
  owed for all 100. Suppliers are now charged for what actually arrives. At the
  time of the change one supplier's balance was overstated by **7,124**, against
  a total owed of 9,800. Reconcile each supplier against their delivered goods
  and set the balance to the true figure before relying on the purchases pages.

- **Credit sales before this change recorded no debt.** A blank deposit box sent
  `undefined`, which the server read as "paid in full", so the sale was stored as
  settled and the customer's balance never moved. Both credit sales in the
  database show `amountPaid` equal to the full sale value and a customer balance
  of zero. If either customer genuinely still owes money, correct their balance
  by hand; new credit sales record the debt correctly.

## Known gaps / follow-ups

These are known, deliberate, and not yet done. Roughly in order of how much
they will hurt.

- **Money is stored as `Float`.** Every price, cost, total and balance column in
  `prisma/schema/` is a double. Binary floating point cannot represent `0.10`
  exactly, so totals drift by fractions of a cent and then by cents once they
  are summed over a day's sales — in a system whose entire job is counting
  money. These should become `Decimal(12, 2)` via a migration, with the
  application code moved onto a decimal type at the same time.
- **`emailVerificationToken` has no expiry.** Unlike password reset, which has
  `passwordResetTokenExpires` and a one-hour window, a verification link stays
  valid forever until it is used. Needs a schema migration to add an expiry
  column plus a check in `src/app/api/auth/verify-email/route.ts`.
- **Rate limiting is in-process only.** `src/lib/rate-limit.ts` keeps its
  counters in a single Node process's memory, so the effective limit multiplies
  by the instance count and resets on every deploy and cold start. A shared
  store — Redis / Upstash, or the platform's own edge rate limiting — is the
  production answer. The call sites do not need to change.
- **`next/image` remote hosts are an explicit allowlist.** Product image URLs
  are free-text user input, so an image pasted from a host that is not in
  `next.config.ts` will not render. Add hosts there as needed — and read the
  comment above the list before adding a wildcard.
- **No payment integration.** `/billing` shows Stripe and Chargily buttons with
  no handler behind them, and nothing in the app ever moves a subscription off
  `TRIAL`. Until this exists, every account eventually locks itself out and can
  only be restored with the SQL above. This is the largest product gap.
- **No returns or refunds.** The only way to reverse a sale is to delete it,
  which erases the record, restores every line in full so partial returns are
  impossible, and leaves no trace that money left the till.
- **No cash drawer, shift or end-of-day report.** Statistics cannot even split
  revenue by payment type, so "how much cash should be in the drawer" has no
  answer.
- **No tax modelling and no invoice numbering.** The two tax-ID fields are
  identifiers, not a calculation, and sales are identified by a random id rather
  than a sequence — so nothing the app produces is a legal invoice.
- **Repair revenue reaches no report.** `RepairJob.finalCost` is recorded and
  read by nothing outside the repairs page, so a repair shop books no revenue.
- **Stock can only be corrected by overwriting the number** on the product form.
  There is no adjustment reason and no trail, so breakage cannot be told apart
  from theft or a miscount.
- **Test coverage is thin.** Unit tests sit under `src/lib/__tests__/` covering
  the money, checkout and subscription rules; nothing else is covered. The highest-value targets are
  the money maths, the tenant-scoping rules above, and the auth routes (the
  timing-equalised login path in particular deserves a regression test).
- **Notification permission is never requested.** The expiry notifier
  (`src/components/product-expiration-notifier.tsx`) no longer prompts on page
  load, but nothing yet calls
  `requestExpirationNotificationPermission()` from a user gesture. It needs a
  toggle in Settings.
