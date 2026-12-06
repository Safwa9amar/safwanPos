'use client';

import { useEffect, useMemo, useState } from 'react';
import { Check, Loader2, PackageCheck, PackagePlus, Search, Telescope, X } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { NotSavedYet, SavedDataNote } from '@/components/offline/saved-data-note';
import { OfflineNote } from '@/components/stores/offline-note';
import { useCanActOnline } from '@/hooks/use-can-act-online';
import { useSnapshot } from '@/hooks/use-snapshot';
import { useToast } from '@/hooks/use-toast';
import { useTranslation } from '@/hooks/use-translation';
import { searchLibrary } from '@/app/product-discovery/actions';
import {
  localizedLibraryField,
  toLibraryCategories,
  type ApiLibraryList,
  type ApiLibraryProduct,
  type LibraryCategory,
} from '@/lib/blink/types/library';
import { ensureOk } from '@/lib/offline/snapshots';
import { libraryKey } from '@/lib/offline/stores-snapshots';
import { cn } from '@/lib/utils';
import type { Category } from '@/types';

import { BulkAddSheet } from './bulk-add-sheet';
import { CategoryIcon } from './category-icon';

/**
 * Blink Library browser: category chips (with icons), a photo grid, search, an
 * "already in my store" state and multi-select. The selection is added in one
 * sheet where each item gets its own price, stock and (optional) till price.
 */
export function ProductDiscoveryClient({ categories }: { categories: Category[] }) {
  const { t, language } = useTranslation();
  // The library is Blink's own catalog (remote only): the last search is kept on this PC to browse offline; adding is online only.
  const online = useCanActOnline();
  const { toast } = useToast();
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('');
  // The search is debounced: the snapshot key follows the settled query.
  const [settled, setSettled] = useState({ q: '', category: '' });
  const [added, setAdded] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<Record<string, ApiLibraryProduct>>({});
  const [sheetOpen, setSheetOpen] = useState(false);

  useEffect(() => {
    const handle = setTimeout(() => setSettled({ q: query, category: activeCategory }), query ? 350 : 0);
    return () => clearTimeout(handle);
  }, [query, activeCategory]);

  const snap = useSnapshot<Partial<ApiLibraryList>>(libraryKey(settled.q, settled.category), async () => ensureOk(await searchLibrary(settled.q, settled.category || undefined)), { minRole: 'all' });
  const isLoading = snap.loading || settled.q !== query || settled.category !== activeCategory;
  const failed = !snap.data && !!snap.error;
  const notSaved = !snap.data && snap.notSaved && !snap.error;
  useEffect(() => {
    if (snap.error && !snap.data) toast({ variant: 'destructive', title: t('inventory.discovery.errorTitle'), description: snap.error });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap.error]);
  const products = useMemo<ApiLibraryProduct[]>(() => (snap.data?.products ?? []).map((p) => (added.has(p.id) ? { ...p, in_store: true } : p)), [snap.data, added]);
  // The category list is the same for every query: keep the first full one.
  const [libraryCategories, setLibraryCategories] = useState<Pick<ApiLibraryList, 'categories' | 'category_details'>>({ categories: [] });
  if (snap.data?.categories?.length && !libraryCategories.categories.length) {
    setLibraryCategories({ categories: snap.data.categories, category_details: snap.data.category_details });
  }

  const chips: LibraryCategory[] = useMemo(() => toLibraryCategories(libraryCategories, language), [libraryCategories, language]);

  const selectable = products.filter((p) => !p.in_store);
  const selectedItems = Object.values(selected);
  const allVisibleSelected = selectable.length > 0 && selectable.every((p) => selected[p.id]);

  const toggle = (p: ApiLibraryProduct) =>
    setSelected((s) => {
      const next = { ...s };
      if (next[p.id]) delete next[p.id];
      else next[p.id] = p;
      return next;
    });

  const toggleAllVisible = () =>
    setSelected((s) => {
      const next = { ...s };
      for (const p of selectable) {
        if (allVisibleSelected) delete next[p.id];
        else next[p.id] = p;
      }
      return next;
    });

  const addOne = (p: ApiLibraryProduct) => {
    setSelected((s) => ({ ...s, [p.id]: p }));
    setSheetOpen(true);
  };

  const onAdded = (ids: string[]) => {
    const done = new Set(ids);
    setAdded((cur) => new Set([...cur, ...ids]));
    setSelected((s) => Object.fromEntries(Object.entries(s).filter(([id]) => !done.has(id))));
  };

  const removeFromSelection = (id: string) =>
    setSelected((s) => {
      const next = { ...s };
      delete next[id];
      if (Object.keys(next).length === 0) setSheetOpen(false);
      return next;
    });

  return (
    <div className="space-y-4 p-4 pb-28 md:p-6 md:pb-28">
      <Card className="shadow-lg">
        <CardHeader className="space-y-4">
          <div>
            <CardTitle>{t('inventory.discovery.title')}</CardTitle>
            <CardDescription>{t('inventory.discovery.description')}</CardDescription>
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('inventory.discovery.placeholder')}
              aria-label={t('inventory.discovery.search')}
              className="ps-9 pe-9"
            />
            {query && (
              <button type="button" onClick={() => setQuery('')} aria-label={t('inventory.discovery.clearSearch')}
                className="absolute end-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          {chips.length > 0 && (
            <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label={t('inventory.discovery.categories')}>
              <CategoryChip active={activeCategory === ''} onClick={() => setActiveCategory('')} icon="square.grid.2x2.fill" label={t('inventory.allCategories')} />
              {chips.map((c) => (
                <CategoryChip key={c.key} active={activeCategory === c.key} onClick={() => setActiveCategory(c.key)} icon={c.icon} label={c.label} />
              ))}
            </div>
          )}
        </CardHeader>
      </Card>

      {!online && <OfflineNote messageKey="storesArea.library.offline_note" />}
      {products.length > 0 && <SavedDataNote savedAt={snap.savedAt} fromCache={snap.fromCache} />}

      {!isLoading && selectable.length > 0 && (
        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <span>{t('inventory.discovery.resultCount', { count: products.length })}</span>
          <Button variant="ghost" size="sm" disabled={!online} onClick={toggleAllVisible}>
            {allVisibleSelected ? t('inventory.discovery.bulk.deselectAll') : t('inventory.discovery.bulk.selectAll', { count: selectable.length })}
          </Button>
        </div>
      )}

      {isLoading && products.length === 0 ? (
        <div className="flex justify-center py-20" aria-live="polite">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" aria-label={t('inventory.discovery.loading')} />
        </div>
      ) : products.length > 0 ? (
        <div className={cn('grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5', isLoading && 'opacity-60')}>
          {products.map((p) => {
            const isSel = !!selected[p.id];
            const name = localizedLibraryField(p, 'name', language);
            return (
              <Card key={p.id} className={cn('relative flex flex-col overflow-hidden', isSel && 'ring-2 ring-primary')}>
                <button
                  type="button"
                  disabled={p.in_store || !online}
                  onClick={() => toggle(p)}
                  aria-pressed={isSel}
                  aria-label={name}
                  className="relative block aspect-square w-full bg-muted text-start disabled:cursor-default"
                >
                  {p.photos[0] && (
                    // Library photos come from several hosts; a plain <img> avoids widening the next/image allowlist.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.photos[0]} alt="" loading="lazy" className={cn('h-full w-full object-cover', p.in_store && 'opacity-60')} />
                  )}
                  {!p.in_store && (
                    <span className={cn('absolute start-2 top-2 flex h-6 w-6 items-center justify-center rounded-full border-2 bg-background', isSel ? 'border-primary bg-primary text-primary-foreground' : 'border-muted-foreground/40')}>
                      {isSel && <Check className="h-4 w-4" />}
                    </span>
                  )}
                  {p.in_store && (
                    <Badge variant="secondary" className="absolute end-2 top-2">
                      <PackageCheck className="me-1 h-3 w-3" />
                      {t('inventory.discovery.inStore')}
                    </Badge>
                  )}
                </button>
                <div className="flex flex-1 flex-col gap-2 p-3">
                  <div className="space-y-0.5">
                    <p className="line-clamp-2 text-sm font-semibold leading-tight">{name}</p>
                    <p className="truncate text-xs text-muted-foreground">{[p.brand, p.category].filter(Boolean).join(' · ')}</p>
                  </div>
                  {!p.in_store && (
                    <Button size="sm" variant="outline" className="mt-auto w-full" disabled={!online} onClick={() => addOne(p)}>
                      <PackagePlus className="me-2 h-4 w-4" />
                      {t('inventory.discovery.add')}
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      ) : notSaved ? (
        <NotSavedYet onRetry={() => void snap.refresh()} />
      ) : (
        <div className="flex flex-col items-center py-20 text-center text-muted-foreground">
          <Telescope className="mb-4 h-16 w-16" />
          <p className="font-semibold">{failed ? t('inventory.discovery.loadError') : t('inventory.discovery.noResults')}</p>
          <p className="text-sm">{failed ? '' : t('inventory.discovery.noResultsHint')}</p>
          {failed && (
            <Button variant="outline" className="mt-4" onClick={() => void snap.refresh()}>{t('inventory.discovery.retry')}</Button>
          )}
        </div>
      )}

      {selectedItems.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 p-3 shadow-lg backdrop-blur">
          <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
            <span className="text-sm font-semibold">{t('inventory.discovery.bulk.selected', { count: selectedItems.length })}</span>
            <div className="flex gap-2">
              <Button variant="ghost" size="sm" onClick={() => setSelected({})}>{t('inventory.discovery.bulk.clear')}</Button>
              <Button size="sm" onClick={() => setSheetOpen(true)}>
                <PackagePlus className="me-2 h-4 w-4" />
                {t('inventory.discovery.bulk.setPriceStock')}
              </Button>
            </div>
          </div>
        </div>
      )}

      <BulkAddSheet
        items={selectedItems}
        categories={categories}
        open={sheetOpen && selectedItems.length > 0}
        onOpenChange={setSheetOpen}
        onAdded={onAdded}
        onRemove={removeFromSelection}
      />
    </div>
  );
}

function CategoryChip({ active, onClick, icon, label }: { active: boolean; onClick: () => void; icon: string; label: string }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        'flex shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-sm transition-colors',
        active ? 'border-primary bg-primary text-primary-foreground' : 'bg-background hover:bg-muted'
      )}
    >
      <CategoryIcon icon={icon} className="h-4 w-4" />
      {label}
    </button>
  );
}
