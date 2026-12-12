"use client";

import { trackFeature } from "@/lib/usage";
import { ChevronRight, CornerDownLeft, Loader2, Search as SearchIcon, X } from "lucide-react";
import { useLiveQuery } from "dexie-react-hooks";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { searchAll } from "@/app/search/actions";
import {
  INTENT_ICON,
  KIND_ICON,
  PREFIXES,
  assembleItems,
  detectIntent,
  effectiveSearchText,
  isNewSection,
  keyCommand,
  moveIndex,
  parseQuery,
  quickBasketOf,
  sellHighlight,
  type PaletteItem,
  type QuickSellProduct,
} from "@/components/search/palette-model";
import { RecordPeek } from "@/components/search/record-peek";
import { actionsForRole } from "@/components/search/search-actions";
import { statusLabel, formatPeekValue } from "@/components/search/search-format";
import { startNavigationProgress } from "@/components/shell/navigation-progress";
import { useAuth } from "@/context/auth-context";
import { useLanguage } from "@/context/language-context";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import { switchStore } from "@/lib/blink/auth-actions";
import { useSupportChatPanel } from "@/context/support-chat-context";
import { useLockTill } from "@/hooks/use-lock-till";
import type { SearchResponse } from "@/lib/blink/types/search";
import { navForRole } from "@/lib/nav-model";
import { addChip, chipsTotal, missingTerms, planEnter, planTab, quickBasketHref, type BasketChip, type BasketHighlight } from "@/lib/quick-basket";
import { normalizeSearch } from "@/lib/search-normalize";
import {
  pushRecentPage,
  pushRecentRecord,
  readRecentPages,
  readRecentRecords,
} from "@/lib/search-recent";
import { cn } from "@/lib/utils";
import { clearLocalSession } from "@/lib/offline/session";
import { useActor } from "@/hooks/use-permission";
import { useSync } from "@/context/sync-context";
import { useCurrency } from "@/hooks/use-currency";
import { can } from "@/lib/permissions";

const DEBOUNCE_MS = 200;
const MIN_CHARS = 2;

type Loaded = { key: string; data: SearchResponse | null };

/** The palette body. Mounted only while open, so every opening starts from fresh state. */
export function SearchPaletteDialog({ close }: { close: () => void }) {
  const { t, i18n, language } = useTranslation();
  const tt = t as unknown as (k: string, o?: Record<string, unknown>) => string;
  const { dir } = useLanguage();
  const rtl = dir === "rtl";
  const router = useRouter();
  useEffect(() => { trackFeature("search.open"); }, []);
  const { toast } = useToast();
  const { user } = useAuth();
  const { lock } = useLockTill();
  const support = useSupportChatPanel();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [peekOpen, setPeekOpen] = useState(false);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  // Quick-sell basket: products added with Tab, waiting for Enter to open the sale.
  const [chips, setChips] = useState<BasketChip[]>([]);
  const [missing, setMissing] = useState<string[]>([]);
  const { db } = useSync();
  const [recents] = useState(() => ({ pages: readRecentPages(), records: readRecentRecords() }));

  /* -------- static index: pages and actions (instant, client-side) -------- */
  const actor = useActor();
  const enT = useMemo(() => i18n.getFixedT("en"), [i18n]);
  const { pages, actions } = useMemo(() => {
    const pageItems: PaletteItem[] = [];
    for (const area of navForRole(actor)) {
      for (const p of area.pages) {
        const label = tt(p.labelKey);
        pageItems.push({
          id: `page:${p.href}`,
          section: "pages",
          icon: p.icon,
          title: label,
          subtitle: tt(area.labelKey),
          href: p.href,
          haystack: normalizeSearch(`${label} ${enT(p.labelKey as never)} ${tt(area.labelKey)} ${enT(area.labelKey as never)}`),
        });
      }
    }
    const actionItems: PaletteItem[] = actionsForRole(actor).map((a) => {
      const label = tt(a.labelKey);
      return {
        id: `action:${a.id}`,
        section: "actions",
        icon: a.icon,
        title: label,
        href: a.href,
        run: a.run === "lock" ? { type: "lock" } : a.run === "support" ? { type: "support" } : undefined,
        haystack: normalizeSearch(`${label} ${enT(a.labelKey as never)}`),
      };
    });
    if (user?.posRole === "owner" && user.stores.length > 1) {
      for (const s of user.stores) {
        if (s.id === user.storeId) continue;
        const label = tt("search.switch_store", { name: s.name });
        actionItems.push({
          id: `action:switch:${s.id}`,
          section: "actions",
          icon: actionsForRole("owner").find((a) => a.id === "create_store")!.icon,
          title: label,
          run: { type: "switch_store", storeId: s.id },
          haystack: normalizeSearch(`${label} ${enT("search.switch_store" as never, { name: s.name })}`),
        });
      }
    }
    return { pages: pageItems, actions: actionItems };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actor, user?.posRole, user?.storeId, user?.stores, language, enT]);

  const recentPageItems = useMemo(() => {
    const byHref = new Map(pages.map((p) => [p.href, p]));
    return recents.pages.flatMap((h) => (byHref.has(h) ? [byHref.get(h)!] : []));
  }, [pages, recents.pages]);

  const recentRecordItems = useMemo<PaletteItem[]>(
    () =>
      recents.records.map((r) => ({
        id: `recent:${r.kind}:${r.id}`,
        section: "recent",
        icon: KIND_ICONS(r.kind),
        title: r.title,
        subtitle: r.subtitle,
        href: r.href,
        record: { kind: r.kind as never, id: r.id },
      })),
    [recents.records]
  );

  /* ------- quick sell (`3 * cannete`): the local catalog, so it also works offline ------- */
  const canSell = can(actor, "till_sell");
  const localProducts = useLiveQuery(async () => (db && canSell ? db.products.toArray() : []), [db, canSell]);
  const sellable = useMemo<QuickSellProduct[] | null>(() => {
    if (!canSell || !localProducts) return null;
    return localProducts.map((p) => ({
      id: p.id,
      name: p.title,
      barcodes: p.barcodes,
      also: [p.category, p.brand],
      price: p.price,
      stock: p.stock,
      unit: (p.sale_unit || "EACH").toUpperCase(),
    }));
  }, [canSell, localProducts]);

  /* ---------------------- debounced server search ----------------------- */
  const parsed = useMemo(() => parseQuery(query), [query]);
  // A quick sell searches the records for its product term ("cannete"), not for "3 * cannete".
  const searchText = parsed.prefix ? parsed.text : effectiveSearchText(parsed.text, canSell, sellable);
  const basket = useMemo(() => (canSell && sellable && !parsed.prefix ? quickBasketOf(parsed.text, sellable) : null), [canSell, sellable, parsed.prefix, parsed.text]);
  const searchKey = `${parsed.prefix ?? ""}|${searchText}`;
  const wantsServer = searchText.length >= MIN_CHARS;

  useEffect(() => {
    if (!wantsServer) return;
    let live = true;
    const timer = setTimeout(() => {
      searchAll(searchText, parsed.kinds)
        .then((data) => live && setLoaded({ key: searchKey, data }))
        .catch(() => live && setLoaded({ key: searchKey, data: null }));
    }, DEBOUNCE_MS);
    return () => {
      live = false; // a stale response (older query) is dropped
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchKey, wantsServer]);

  const current = wantsServer && loaded?.key === searchKey ? loaded : null;
  const response = current?.data ?? null;
  const searching = wantsServer && !current;
  const unavailable = !!current && current.data === null;
  const intent = response?.intent ?? detectIntent(searchText);

  const items = useMemo(
    () =>
      assembleItems({
        query,
        actions,
        pages,
        recentPages: recentPageItems,
        recentRecords: recentRecordItems,
        response,
        sellable,
      }),
    [query, actions, pages, recentPageItems, recentRecordItems, response, sellable]
  );
  const activeIdx = Math.min(active, Math.max(0, items.length - 1));
  const activeItem: PaletteItem | undefined = items[activeIdx];

  useEffect(() => {
    const id = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, []);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-idx="${activeIdx}"]`)?.scrollIntoView({ block: "nearest" });
  }, [activeIdx]);

  /* ------------------------ quick-sell basket (Tab / Enter) ------------------------ */
  const { formatCurrency } = useCurrency();
  // The quick-sell row pointed at: which typed item it answers and which product.
  const activeId = activeItem?.id;
  const activeSection = activeItem?.section;
  const highlight = useMemo(() => sellHighlight(activeId ? { id: activeId, section: activeSection! } : null), [activeId, activeSection]);
  // Typed items (all but the one still being typed) that find no product: named at once, the others stay sellable.
  const typedMissing = useMemo(() => (basket && sellable ? missingTerms(basket, sellable, true) : []), [basket, sellable]);
  const shownMissing = missing.length > 0 ? missing : typedMissing;
  // Tab adds an item while a basket is typed and the highlighted row is a quick-sell row (or there is none): else it keeps peeking.
  const quickAdd = !!basket && (activeItem?.section === "sell" || !items.some((i) => i.section === "sell"));

  const addItem = useCallback(() => {
    if (!basket || !sellable) return;
    const plan = planTab(basket, sellable, highlight);
    if (!plan) return;
    if (plan.kind === "missing") {
      setMissing([plan.term]);
      return;
    }
    const p = plan.product;
    setChips((c) => addChip(c, { productId: p.id, name: p.name, quantity: plan.quantity, unitPrice: p.price, unit: p.unit }));
    setQuery(plan.rest);
    setMissing([]);
    setActive(0);
  }, [basket, sellable, highlight]);

  /** Enter: the typed items (best match each) plus the chips go to the till; an item with no match is named and nothing navigates. */
  const commitBasket = useCallback(
    (picked: BasketHighlight | null) => {
      const plan = basket && sellable ? planEnter(basket, sellable, picked) : { added: [], missing: [] as string[], rest: "" };
      if (plan.missing.length > 0) {
        setMissing(plan.missing);
        return;
      }
      const lines = [
        ...chips.map((c) => ({ productId: c.productId, quantity: c.quantity })),
        ...plan.added.map((a) => ({ productId: a.product.id, quantity: a.quantity })),
      ];
      const href = quickBasketHref(lines);
      if (!href) return;
      close();
      startNavigationProgress();
      router.push(href);
    },
    [basket, sellable, chips, close, router]
  );

  /* ------------------------------ navigation ---------------------------- */
  const go = useCallback(
    (item: PaletteItem, href: string) => {
      if (item.record) {
        pushRecentRecord({
          kind: item.record.kind,
          id: item.record.id,
          title: item.title,
          subtitle: item.subtitle,
          href: item.href ?? href,
        });
      } else if (item.section === "pages" || item.id.startsWith("page:")) {
        pushRecentPage(href);
      }
      close();
      startNavigationProgress();
      router.push(href);
    },
    [close, router]
  );

  const goHref = useCallback(
    (href: string) => {
      if (activeItem) go(activeItem, href);
      else {
        close();
        startNavigationProgress();
        router.push(href);
      }
    },
    [activeItem, go, close, router]
  );

  const run = useCallback(
    (item: PaletteItem | undefined, secondary: boolean) => {
      if (!item) return;
      if (!secondary && item.section === "sell") {
        commitBasket(sellHighlight(item));
        return;
      }
      if (secondary) {
        if (item.secondary) go(item, item.secondary.href);
        return;
      }
      if (item.run?.type === "support") {
        close();
        support?.openPanel();
        return;
      }
      if (item.run?.type === "lock") {
        close();
        lock();
        return;
      }
      if (item.run?.type === "switch_store") {
        const id = item.run.storeId;
        close();
        void switchStore(id).then((res) => {
          if (!res.ok) {
            toast({ variant: "destructive", title: tt("user.storeSwitchFailed"), description: res.error });
            return;
          }
          void clearLocalSession();
          startNavigationProgress();
          router.replace("/pos");
          router.refresh();
        });
        return;
      }
      if (item.href) go(item, item.href);
    },
    [go, close, lock, support, router, toast, tt, commitBasket]
  );

  /* ------------------------------- keyboard ----------------------------- */
  const onKeyDown = (e: React.KeyboardEvent) => {
    const el = inputRef.current;
    const caretAtEnd = !el || (el.selectionStart === el.value.length && el.selectionEnd === el.value.length);
    const cmd = keyCommand(e, { rtl, peekOpen, caretAtEnd, canPeek: !!activeItem?.record, quickAdd });
    if (cmd === "none") {
      if (e.key === "Tab") e.preventDefault(); // focus trap: the input is the only tab stop
      return;
    }
    e.preventDefault();
    switch (cmd) {
      case "next":
      case "prev":
        setActive(moveIndex(activeIdx, items.length, cmd));
        break;
      case "run":
        // Chips waiting and nothing else typed: Enter opens the sale with them.
        if (quickAdd) commitBasket(highlight);
        else if (!basket && chips.length > 0 && !parsed.text) commitBasket(null);
        else run(activeItem, false);
        break;
      case "add_item":
        addItem();
        break;
      case "run_secondary":
        run(activeItem, true);
        break;
      case "peek":
        setPeekOpen(true);
        break;
      case "close_peek":
        setPeekOpen(false);
        break;
      case "close":
        close();
        break;
    }
  };

  const setPrefix = (key: string) => {
    setQuery(`${key}: `);
    setActive(0);
    inputRef.current?.focus();
  };

  const prefixDef = PREFIXES.find((p) => p.key === parsed.prefix);
  const peekTarget = peekOpen ? activeItem?.record : undefined;
  const listId = "search-palette-list";

  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center sm:px-4 sm:pt-[8vh]" onKeyDown={onKeyDown}>
      <div className="absolute inset-0 bg-foreground/40 backdrop-blur-[2px]" onClick={close} aria-hidden />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={tt("search.open_search")}
        className={cn(
          "relative z-10 flex h-full w-full flex-col overflow-hidden bg-card shadow-2xl",
          "sm:h-auto sm:max-h-[78vh] sm:rounded-2xl sm:border",
          peekOpen ? "sm:max-w-4xl" : "sm:max-w-2xl"
        )}
      >
        {/* input */}
        <div className="flex items-center gap-2 border-b px-4">
          <SearchIcon className="h-4 w-4 shrink-0 text-muted-foreground" />
          {prefixDef && (
            <button
              type="button"
              onClick={() => setQuery(parsed.text)}
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-xs font-semibold text-primary"
              title={tt(`search.prefix.${prefixDef.key}`)}
            >
              {tt(prefixDef.labelKey)}
              <X className="h-3 w-3" />
            </button>
          )}
          <input
            ref={inputRef}
            value={prefixDef ? parsed.text : query}
            onChange={(e) => {
              setQuery(prefixDef ? `${prefixDef.key}: ${e.target.value}` : e.target.value);
              setActive(0);
              setMissing([]);
            }}
            onKeyDown={(e) => {
              // Backspace on an empty filtered input drops the prefix chip.
              if (e.key === "Backspace" && prefixDef && !parsed.text) {
                e.preventDefault();
                setQuery("");
              }
              // Backspace on an empty input takes the last basket chip back out.
              if (e.key === "Backspace" && !prefixDef && !query && chips.length > 0) {
                e.preventDefault();
                setChips((c) => c.slice(0, -1));
              }
            }}
            placeholder={tt("search.placeholder")}
            aria-label={tt("search.placeholder")}
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={activeItem ? `search-item-${activeIdx}` : undefined}
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="search"
            className="h-12 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
          {intent !== "text" && parsed.text && (
            <IntentBadge intent={intent} label={tt(`search.intent.${intent}`)} />
          )}
          {searching && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" />}
          <button
            type="button"
            onClick={close}
            className="shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold text-muted-foreground transition hover:text-foreground"
          >
            {tt("search.esc")}
          </button>
        </div>

        {(chips.length > 0 || shownMissing.length > 0) && (
          <div className="border-b px-4 py-2">
            {chips.length > 0 && (
              <>
                <div className="flex flex-wrap items-center gap-1.5">
                  {chips.map((c) => (
                    <span key={c.productId} className="inline-flex max-w-full items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-xs font-semibold text-primary">
                      <bdi dir="ltr" className="tabular-nums">
                        {c.quantity} ×
                      </bdi>
                      <bdi dir="auto" className="truncate">
                        {c.name}
                      </bdi>
                      <button
                        type="button"
                        onClick={() => setChips((all) => all.filter((x) => x.productId !== c.productId))}
                        aria-label={tt("search.basket_remove", { name: c.name })}
                        className="rounded-full p-0.5 hover:bg-card"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
                <p className="pt-1 text-xs text-muted-foreground">
                  {tt("search.basket_summary", { count: chips.length })}
                  {" · "}
                  <bdi dir="ltr" className="font-semibold tabular-nums text-foreground">
                    {formatCurrency(chipsTotal(chips))}
                  </bdi>
                </p>
              </>
            )}
            {shownMissing.length > 0 && (
              <p role="alert" className="pt-1 text-xs font-medium text-destructive">
                {tt("search.basket_missing", { terms: shownMissing.join(", ") })}
              </p>
            )}
          </div>
        )}

        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          {/* results */}
          <ul id={listId} ref={listRef} role="listbox" className="min-h-0 flex-1 overflow-y-auto p-2">
            {!parsed.text && (
              <li role="presentation" className="px-2 pb-2 pt-1">
                <PrefixChips onPick={setPrefix} activeKey={parsed.prefix} tt={tt} />
                {canSell && <p className="px-0.5 pt-2 text-xs text-muted-foreground">{tt("search.quick_sell_hint")}</p>}
              </li>
            )}
            {items.map((item, idx) => (
              <li key={item.id} role="presentation">
                {isNewSection(items, idx) && (
                  <p className="px-2.5 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    {tt(`search.groups.${item.section}`)}
                  </p>
                )}
                {item.quickSell?.multi && items[idx - 1]?.quickSell?.itemIndex !== item.quickSell.itemIndex && (
                  // Several items typed: each group of rows is headed by the item it answers.
                  <p className="px-2.5 pb-0.5 pt-1.5 text-xs font-semibold text-primary">
                    <bdi dir="auto">{item.quickSell.typed}</bdi>
                  </p>
                )}
                <Row
                  item={item}
                  idx={idx}
                  active={idx === activeIdx}
                  peeked={peekOpen && idx === activeIdx}
                  onHover={() => setActive(idx)}
                  onRun={() => run(item, false)}
                  onSecondary={() => run(item, true)}
                  onPeek={() => {
                    setActive(idx);
                    setPeekOpen(true);
                  }}
                  tt={tt}
                  has={(k) => i18n.exists(k)}
                  language={language}
                />
              </li>
            ))}

            {items.length === 0 && (
              <li role="presentation" className="px-3 py-10 text-center text-sm text-muted-foreground">
                {parsed.prefix && !parsed.text
                  ? tt("search.prefix_type_more", { kind: tt(prefixDef!.labelKey) })
                  : !parsed.text
                    ? tt("search.hint")
                    : searching
                      ? tt("search.searching")
                      : tt("search.empty", { query: parsed.text })}
              </li>
            )}
            {items.length > 0 && searching && (
              <li role="presentation" className="px-3 py-2 text-xs text-muted-foreground">
                {tt("search.searching")}
              </li>
            )}
            {unavailable && (
              <li role="presentation" className="px-3 py-2 text-xs text-muted-foreground">
                {tt("search.records_unavailable")}
              </li>
            )}
          </ul>

          {peekTarget && (
            <RecordPeek
              kind={peekTarget.kind}
              id={peekTarget.id}
              onClose={() => {
                setPeekOpen(false);
                inputRef.current?.focus();
              }}
              onOpen={goHref}
            />
          )}
        </div>

        {/* footer hints (hidden on touch-size screens) */}
        <div className="hidden items-center gap-4 border-t px-4 py-2 text-[11px] text-muted-foreground sm:flex">
          <span className="inline-flex items-center gap-1">
            <CornerDownLeft className="h-3 w-3 rtl:-scale-x-100" />
            {tt(activeItem?.section === "sell" || (!basket && chips.length > 0 && !parsed.text) ? "search.hint_sell" : "search.hint_run")}
          </span>
          {quickAdd && <span>{tt("search.hint_tab_add")}</span>}
          {activeItem?.secondary && <span>{tt("search.hint_secondary")}</span>}
          {activeItem?.record && <span>{tt("search.hint_peek")}</span>}
        </div>
      </div>
    </div>
  );
}

function KIND_ICONS(kind: string) {
  return KIND_ICON[kind as keyof typeof KIND_ICON] ?? SearchIcon;
}

function IntentBadge({ intent, label }: { intent: "barcode" | "phone" | "ref"; label: string }) {
  const Icon = INTENT_ICON[intent];
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-[11px] font-semibold text-primary">
      <Icon className="h-3 w-3" />
      {label}
    </span>
  );
}

function PrefixChips({
  onPick,
  activeKey,
  tt,
}: {
  onPick: (key: string) => void;
  activeKey: string | null;
  tt: (k: string, o?: Record<string, unknown>) => string;
}) {
  return (
    <div>
      <p className="px-0.5 pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        {tt("search.prefix_title")}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {PREFIXES.map((p) => (
          <button
            key={p.key}
            type="button"
            onClick={() => onPick(p.key)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition hover:border-primary/40 hover:text-primary",
              activeKey === p.key && "border-primary/40 bg-accent text-primary"
            )}
          >
            <kbd className="rounded bg-muted px-1 font-sans text-[10px] font-bold" dir="ltr">
              {p.key}:
            </kbd>
            {tt(`search.prefix.${p.key}`)}
          </button>
        ))}
      </div>
    </div>
  );
}

function Row({
  item,
  idx,
  active,
  peeked,
  onHover,
  onRun,
  onSecondary,
  onPeek,
  tt,
  has,
  language,
}: {
  item: PaletteItem;
  idx: number;
  active: boolean;
  peeked: boolean;
  onHover: () => void;
  onRun: () => void;
  onSecondary: () => void;
  onPeek: () => void;
  tt: (k: string, o?: Record<string, unknown>) => string;
  has: (k: string) => boolean;
  language: string;
}) {
  const Icon = item.icon;
  const { formatCurrency } = useCurrency();
  const sell = item.quickSell;
  return (
    <div
      id={`search-item-${idx}`}
      role="option"
      aria-selected={active}
      data-idx={idx}
      onMouseMove={onHover}
      onClick={onRun}
      className={cn(
        "group flex cursor-pointer items-center gap-3 rounded-2xl px-2.5 py-2 transition-colors",
        active ? "bg-accent" : "hover:bg-muted/60",
        peeked && "ring-1 ring-primary/30"
      )}
    >
      {item.image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={item.image} alt="" className="h-9 w-9 shrink-0 rounded-xl border object-cover" />
      ) : (
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent text-primary">
          <Icon className="h-4 w-4" />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="truncate text-[13px] font-medium" dir="auto">
            {item.title}
          </span>
          {item.fuzzy && (
            <span className="shrink-0 rounded-full border border-dashed px-1.5 py-px text-[10px] text-muted-foreground">
              {tt("search.close_match")}
            </span>
          )}
        </span>
        {sell ? (
          <span className="block truncate text-xs text-muted-foreground">
            {/* Numbers keep their left-to-right order in Arabic: one isolate for the whole sum. */}
            <bdi dir="ltr" className="font-semibold tabular-nums text-foreground">
              {sell.quantity} × {formatCurrency(sell.unitPrice)} = {formatCurrency(sell.total)}
            </bdi>
            {" · "}
            {tt("pos.inStock", { count: Math.round(sell.stock * 1000) / 1000 })}
          </span>
        ) : (
          item.subtitle && (
            <span className="block truncate text-xs text-muted-foreground" dir="auto">
              {item.subtitle}
            </span>
          )
        )}
      </span>

      {item.amount !== undefined && (
        <span className="shrink-0 text-xs font-semibold tabular-nums" dir="ltr">
          {formatPeekValue({ type: "money", value: item.amount }, language, tt, has).text}
        </span>
      )}
      {item.status && (
        <span className="shrink-0 rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
          {statusLabel(tt, has, item.status)}
        </span>
      )}
      {item.secondary && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSecondary();
          }}
          className={cn(
            "shrink-0 rounded-full border bg-card px-2.5 py-1 text-[11px] font-semibold transition hover:border-primary/40 hover:text-primary",
            active ? "opacity-100" : "opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
          )}
        >
          {tt(`search.secondary.${item.secondary.id}`)}
        </button>
      )}
      {item.record && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onPeek();
          }}
          aria-label={tt("search.peek")}
          title={tt("search.peek")}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:bg-card hover:text-foreground"
        >
          <ChevronRight className="h-4 w-4 rtl:-scale-x-100" />
        </button>
      )}
    </div>
  );
}
