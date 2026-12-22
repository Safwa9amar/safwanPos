# POS till on a phone: compact list + glass mini-cart

Date: 2026-12-22 · Branch: `feat/pos-phone-layout`

## Goal

Make the till quick to use on a phone (width below 768px, the Blink app's WebView included). Tablets and desktops keep their layout.

## Phone layout (below `md`, 768px)

- **Scan row:** the scan / find box alone, with no title or tip. The cash drawer chip (icon only) sits at the start of the row. The Add button shows only its icon.
- **Chips:** "Products | Packs (n)" pills replace the tab buttons. The product title, product search, category filter and favourites row are gone. The scan box's dropdown finds products, and a search or category set on a wider screen is ignored.
- **Product list:** one row per product (`ProductRow`): a 48px thumbnail, the name, price · stock (red when out, amber when low), the unit for weighed products, and a round `+` at the end. Tapping the row adds one, and a weighed product still asks for its weight. Once the product is in the cart, the `+` shows the count in the primary colour. Products with a carton keep a separate carton button.
- **Removed earlier on phones:** customer display, this till's sales, the star pins, online orders and search in the header.

## Glass mini-cart (below `lg`, 1024px)

`MobileCartBar` is a frosted panel stuck to the bottom of the screen:

- Top part (a button): a grab handle, thumbnails of the first 3 lines (+N), "Cart · N items" and "Tap or swipe up to see the cart". A tap, or a swipe up of more than 30px on the panel, opens the existing cart sheet.
- Empty: "Your cart is empty" / "Scan a product to begin a new sale." The pay button is disabled.
- A full-width "Complete sale" button with the total in a pill. It opens the payment dialog through `openRequest`, and the dialog has no button of its own here (`hideTrigger`). F12 still works.
- Cart lines carry no picture, so the thumbnails look up `initialProducts` by `productId`.

## Unchanged

Wide layout (≥1024px: cart column with its own pay button), the cart sheet, the payment flow, the 768–1023px header and grid.

## Not done

The till has no camera scanning, so the mockup's camera button was not built.

## Checks

`tsc`, `eslint` (no new warnings), `vitest` (168 files / 1998 tests), `next build`. In the browser at 360, 390, 800 and 1100px: no side scroll, rows add and count, tap and swipe open the sheet, the sheet's pay button and the panel's pay button open the payment, and closing leaves the page clickable.
