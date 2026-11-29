'use client';

import { useState } from 'react';
import { Loader2, PackageCheck, PackagePlus, Search, Telescope } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { useTranslation } from '@/hooks/use-translation';
import { addLibraryProduct, searchLibrary } from '@/app/product-discovery/actions';
import type { ApiLibraryProduct } from '@/lib/blink/types/catalog';
import type { Category } from '@/types';

/** Library item name / description in the UI language, falling back to the others. */
function localized(p: ApiLibraryProduct, field: 'name' | 'description', lang: string): string {
  const order = lang === 'ar' ? ['ar', 'en', 'fr'] : lang === 'fr' ? ['fr', 'en', 'ar'] : ['en', 'fr', 'ar'];
  for (const l of order) {
    const v = p[`${field}_${l}` as keyof ApiLibraryProduct] as string | null;
    if (v) return v;
  }
  return '';
}

export function ProductDiscoveryClient({ categories }: { categories: Category[] }) {
  const { toast } = useToast();
  const { t, language } = useTranslation();
  const [query, setQuery] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [results, setResults] = useState<ApiLibraryProduct[]>([]);

  const [adding, setAdding] = useState<ApiLibraryProduct | null>(null);
  const [onlinePrice, setOnlinePrice] = useState('');
  const [posPrice, setPosPrice] = useState('');
  const [costPrice, setCostPrice] = useState('');
  const [stock, setStock] = useState('');
  const [category, setCategory] = useState('__none__');
  const [isSaving, setIsSaving] = useState(false);

  const onSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    const res = await searchLibrary(query);
    setIsLoading(false);
    setSearched(true);
    if (res.error) {
      setResults([]);
      toast({ variant: 'destructive', title: t('inventory.discovery.errorTitle'), description: res.error });
      return;
    }
    setResults(res.products ?? []);
  };

  const openAdd = (p: ApiLibraryProduct) => {
    setAdding(p);
    setOnlinePrice('');
    setPosPrice('');
    setCostPrice('');
    setStock('');
    const match = categories.find((c) => c.name.toLowerCase() === (p.category ?? '').toLowerCase());
    setCategory(match?.name ?? '__none__');
  };

  const onConfirmAdd = async () => {
    if (!adding) return;
    const online = Number.parseFloat(onlinePrice);
    if (!(online > 0)) {
      toast({ variant: 'destructive', title: t('inventory.discovery.errorTitle'), description: t('inventory.discovery.priceRequired') });
      return;
    }
    setIsSaving(true);
    const res = await addLibraryProduct({
      libraryId: adding.id,
      onlinePrice: online,
      posPrice: posPrice ? Number.parseFloat(posPrice) : undefined,
      costPrice: costPrice ? Number.parseFloat(costPrice) : undefined,
      stock: stock ? Number.parseFloat(stock) : undefined,
      // A library category the store does not have yet is created with the product.
      category: category === '__none__' ? (adding.category ?? undefined) : category,
    });
    setIsSaving(false);
    if (res.success) {
      toast({ title: t('inventory.discovery.added'), description: localized(adding, 'name', language) });
      setResults((rs) => rs.map((r) => (r.id === adding.id ? { ...r, in_store: true } : r)));
      setAdding(null);
    } else {
      toast({ variant: 'destructive', title: t('inventory.discovery.errorTitle'), description: res.error });
    }
  };

  return (
    <div className="p-4 md:p-6 space-y-6">
      <Card className="shadow-lg">
        <CardHeader>
          <CardTitle>{t('inventory.discovery.title')}</CardTitle>
          <CardDescription>{t('inventory.discovery.description')}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={onSearch} className="flex items-start gap-2">
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('inventory.discovery.placeholder')}
              disabled={isLoading}
              className="flex-1"
            />
            <Button type="submit" disabled={isLoading} className="w-32">
              {isLoading ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : <Search className="me-2 h-4 w-4" />}
              {t('inventory.discovery.search')}
            </Button>
          </form>
        </CardContent>
      </Card>

      {results.length > 0 && (
        <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-4">
          {results.map((product) => (
            <Card key={product.id} className="flex flex-col">
              <CardHeader className="p-0 relative h-40">
                {product.photos[0] ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={product.photos[0]} alt={localized(product, 'name', language)} className="h-full w-full object-cover rounded-t-lg bg-muted" />
                ) : (
                  <div className="h-full w-full rounded-t-lg bg-muted" />
                )}
              </CardHeader>
              <CardContent className="p-4 flex-grow space-y-1">
                <CardTitle className="text-base">{localized(product, 'name', language)}</CardTitle>
                <CardDescription className="line-clamp-2">{localized(product, 'description', language)}</CardDescription>
                <div className="text-xs text-muted-foreground">
                  {[product.brand, product.category, product.barcode].filter(Boolean).join(' · ')}
                </div>
              </CardContent>
              <CardContent className="p-4 pt-0">
                {product.in_store ? (
                  <Badge variant="secondary" className="w-full justify-center py-2">
                    <PackageCheck className="me-2 h-4 w-4" />
                    {t('inventory.discovery.inStore')}
                  </Badge>
                ) : (
                  <Button className="w-full" onClick={() => openAdd(product)}>
                    <PackagePlus className="me-2 h-4 w-4" />
                    {t('inventory.discovery.add')}
                  </Button>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {!isLoading && results.length === 0 && (
        <div className="text-center text-muted-foreground py-20 flex flex-col items-center">
          <Telescope className="h-16 w-16 mb-4" />
          <p className="font-semibold">{searched ? t('inventory.discovery.noResults') : t('inventory.discovery.ready')}</p>
          <p className="text-sm">{searched ? t('inventory.discovery.noResultsHint') : t('inventory.discovery.readyHint')}</p>
        </div>
      )}

      <Dialog open={!!adding} onOpenChange={(open) => !open && !isSaving && setAdding(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{adding ? localized(adding, 'name', language) : ''}</DialogTitle>
            <DialogDescription>{t('inventory.discovery.addDescription')}</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="d-online">{t('inventory.onlinePrice')}</Label>
              <Input id="d-online" type="number" step="0.01" min="0" value={onlinePrice} onChange={(e) => setOnlinePrice(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="d-pos">{t('inventory.price')}</Label>
              <Input id="d-pos" type="number" step="0.01" min="0" value={posPrice} onChange={(e) => setPosPrice(e.target.value)} placeholder={onlinePrice} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="d-cost">{t('inventory.costPrice')}</Label>
              <Input id="d-cost" type="number" step="0.01" min="0" value={costPrice} onChange={(e) => setCostPrice(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="d-stock">{t('inventory.stock')}</Label>
              <Input id="d-stock" type="number" step="0.001" min="0" value={stock} onChange={(e) => setStock(e.target.value)} />
            </div>
            <div className="space-y-2 col-span-2">
              <Label>{t('inventory.category')}</Label>
              <Select value={category} onValueChange={setCategory}>
                <SelectTrigger>
                  <SelectValue placeholder={t('inventory.selectCategory')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">{adding?.category ?? t('inventory.noCategory')}</SelectItem>
                  {categories.map((c) => (
                    <SelectItem key={c.id} value={c.name}>{c.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">{t('inventory.onlinePriceHelp')}</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAdding(null)} disabled={isSaving}>{t('inventory.discovery.cancel')}</Button>
            <Button onClick={onConfirmAdd} disabled={isSaving}>
              {isSaving && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
              {t('inventory.discovery.add')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
