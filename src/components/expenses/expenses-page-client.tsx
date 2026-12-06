"use client";

import { useMemo, useState } from "react";
import type { Expense, ExpenseCategory, ExpenseWithCategory } from "@/lib/blink/types/finance";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PlusCircle, Folder } from "lucide-react";
import { useTranslation } from "@/hooks/use-translation";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ExpenseTable } from "./expense-table";
import { ExpenseCategoryManager } from "./expense-category-manager";
import { ExpenseSheet } from "./expense-sheet";
import { useDeepLink } from "@/hooks/use-deep-link";
import { PeopleSummary } from "@/components/finance/people";
import { personKey, type PersonTotals } from "@/lib/people";

interface ExpensesPageClientProps {
  initialExpenses: (Expense & { category: ExpenseCategory })[];
  initialCategories: ExpenseCategory[];
  people: PersonTotals[];
}

export function ExpensesPageClient({ initialExpenses, initialCategories, people }: ExpensesPageClientProps) {
  const { t } = useTranslation();
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [person, setPerson] = useState<string | null>(null);

  const visibleExpenses = useMemo(
    () => (person ? initialExpenses.filter((e) => e.personName && personKey(e.personName) === personKey(person)) : initialExpenses),
    [initialExpenses, person]
  );

  const handleAddExpense = () => {
    setEditingExpense(null);
    setIsSheetOpen(true);
  };

  const handleEditExpense = (expense: Expense) => {
    setEditingExpense(expense);
    setIsSheetOpen(true);
  };

  // Search palette "Add expense" (/expenses?new=1)
  useDeepLink("new", () => handleAddExpense());
  // /expenses?expense=<id>: open that expense
  useDeepLink("expense", (id) => {
    const e = initialExpenses.find((x) => x.id === id);
    if (e) handleEditExpense(e);
  });

  const onSheetClose = () => {
    setEditingExpense(null);
    setIsSheetOpen(false);
  };

  return (
    <div className="p-4 md:p-6 space-y-6">
      <PeopleSummary people={people} selected={person} onSelect={setPerson} />

      <Card className="shadow-lg">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle>{t("expenses.title")}</CardTitle>
            <CardDescription>{t("expenses.description")}</CardDescription>
          </div>
          <Button onClick={handleAddExpense}>
            <PlusCircle className="me-2 h-4 w-4" />
            {t("expenses.add")}
          </Button>
        </CardHeader>
        <CardContent>
          <Tabs defaultValue="expenses">
            <TabsList>
              <TabsTrigger value="expenses">{t('expenses.title')}</TabsTrigger>
              <TabsTrigger value="categories">{t('expenses.manageCategories')}</TabsTrigger>
            </TabsList>
            <TabsContent value="expenses" className="pt-4">
              <ExpenseTable
                expenses={visibleExpenses}
                onEdit={handleEditExpense}
              />
            </TabsContent>
            <TabsContent value="categories" className="pt-4">
              <ExpenseCategoryManager initialCategories={initialCategories} />
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>
      
      <ExpenseSheet 
        isOpen={isSheetOpen}
        onOpenChange={onSheetClose}
        expense={editingExpense}
        categories={initialCategories}
        names={people.map((p) => p.name)}
      />
    </div>
  );
}
