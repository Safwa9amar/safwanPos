
"use client";

import { useMemo, useState } from "react";
import { useDeepLink } from "@/hooks/use-deep-link";
import type { IncomeEntryWithCategory, IncomeCategory } from "@/lib/blink/types/finance";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Banknote, PlusCircle, Lightbulb } from "lucide-react";
import { useTranslation } from "@/hooks/use-translation";
import { IncomeTable } from "./income-table";
import { IncomeSheet } from "./income-sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/tabs";
import { IncomeCategoryManager } from "./income-category-manager";
import { PeopleSummary } from "@/components/finance/people";
import { personKey, type PersonTotals } from "@/lib/people";


interface IncomePageClientProps {
  initialEntries: IncomeEntryWithCategory[];
  initialCategories: IncomeCategory[];
  people: PersonTotals[];
}

export function IncomePageClient({ initialEntries, initialCategories, people }: IncomePageClientProps) {
  const { t } = useTranslation();
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<IncomeEntryWithCategory | null>(null);
  const [person, setPerson] = useState<string | null>(null);

  const visibleEntries = useMemo(
    () => (person ? initialEntries.filter((e) => e.personName && personKey(e.personName) === personKey(person)) : initialEntries),
    [initialEntries, person]
  );

  const handleAddEntry = () => {
    setEditingEntry(null);
    setIsSheetOpen(true);
  };
  
  // `?new=1` (header "Create" menu, ⌘K) opens the new-income sheet.
  useDeepLink("new", () => handleAddEntry());

  const handleEditEntry = (entry: IncomeEntryWithCategory) => {
    setEditingEntry(entry);
    setIsSheetOpen(true);
  };

  const onSheetClose = () => {
    setEditingEntry(null);
    setIsSheetOpen(false);
  };


  return (
    <div className="p-4 md:p-6 space-y-6">
       <Alert>
        <Lightbulb className="h-4 w-4" />
        <AlertTitle>{t('income.addTitle')}</AlertTitle>
        <AlertDescription>
          {t('income.description')}
        </AlertDescription>
      </Alert>

      <PeopleSummary people={people} selected={person} onSelect={setPerson} />

      <Card className="shadow-lg">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <CardTitle className="flex items-center gap-2"><Banknote /> {t('income.title')}</CardTitle>
            <CardDescription>{t('income.addDescription')}</CardDescription>
          </div>
          <Button onClick={handleAddEntry}>
            <PlusCircle className="me-2 h-4 w-4" />
            {t("income.add")}
          </Button>
        </CardHeader>
        <CardContent>
           <Tabs defaultValue="entries">
            <TabsList>
              <TabsTrigger value="entries">{t('income.entries')}</TabsTrigger>
              <TabsTrigger value="categories">{t('income.manageCategories')}</TabsTrigger>
            </TabsList>
            <TabsContent value="entries" className="pt-4">
              <IncomeTable entries={visibleEntries} onEdit={handleEditEntry} />
            </TabsContent>
            <TabsContent value="categories" className="pt-4">
              <IncomeCategoryManager initialCategories={initialCategories} />
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>
      
      <IncomeSheet
        isOpen={isSheetOpen}
        onOpenChange={onSheetClose}
        entry={editingEntry}
        categories={initialCategories}
        names={people.map((p) => p.name)}
      />
    </div>
  );
}
