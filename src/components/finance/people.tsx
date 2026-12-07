"use client";

import { ArrowDownLeft, ArrowUpRight, Users } from "lucide-react";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useTranslation } from "@/hooks/use-translation";
import { useCurrency } from "@/hooks/use-currency";
import { cn } from "@/lib/utils";
import { roundMoney } from "@/lib/money";
import { personKey, type PersonTotals } from "@/lib/people";

/**
 * Who put the money in or took it out. Everyone shares one login, so this is
 * a typed name; people already used are one tap away.
 */
export function PersonNameField({
  label,
  value,
  onChange,
  names,
  error,
}: {
  label: string;
  value: string;
  onChange: (name: string) => void;
  names: string[];
  error?: string;
}) {
  const { t } = useTranslation();
  const selected = personKey(value);
  return (
    <div className="space-y-2">
      <Label htmlFor="personName">{label}</Label>
      {names.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {names.map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => onChange(name)}
              className={cn(
                "rounded-full border px-3 py-1 text-sm transition-colors",
                personKey(name) === selected
                  ? "border-primary bg-primary text-primary-foreground"
                  : "hover:bg-muted"
              )}
            >
              {name}
            </button>
          ))}
        </div>
      )}
      <Input
        id="personName"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={names.length > 0 ? t("people.orTypeName") : t("people.namePlaceholder")}
        autoComplete="off"
        maxLength={60}
      />
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}

/**
 * What each person has put in and taken out, across income and expenses.
 * Tapping a person filters the list below to their entries.
 */
export function PeopleSummary({
  people,
  selected,
  onSelect,
}: {
  people: PersonTotals[];
  selected: string | null;
  onSelect: (name: string | null) => void;
}) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  if (people.length === 0) return null;

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Users className="h-4 w-4" />
          {t("people.title")}
        </CardTitle>
        <CardDescription>{t("people.description")}</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="stagger stagger-scale grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {people.map((person) => {
            const net = roundMoney(person.putIn - person.takenOut);
            const isSelected = selected !== null && personKey(selected) === personKey(person.name);
            return (
              <button
                key={person.name}
                type="button"
                onClick={() => onSelect(isSelected ? null : person.name)}
                aria-pressed={isSelected}
                className={cn(
                  "rounded-lg border p-3 text-start transition-colors hover:bg-muted/60",
                  isSelected && "border-primary ring-1 ring-primary"
                )}
              >
                <p className="truncate font-semibold">{person.name}</p>
                <div className="mt-1 space-y-0.5 text-sm tabular-nums">
                  <p className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1 text-muted-foreground">
                      <ArrowDownLeft className="h-3.5 w-3.5 text-emerald-600" />
                      {t("people.putIn")}
                    </span>
                    {formatCurrency(person.putIn)}
                  </p>
                  <p className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1 text-muted-foreground">
                      <ArrowUpRight className="h-3.5 w-3.5 text-red-600" />
                      {t("people.takenOut")}
                    </span>
                    {formatCurrency(person.takenOut)}
                  </p>
                  <p className="flex items-center justify-between gap-2 border-t pt-1 font-semibold">
                    <span className="text-muted-foreground">{t("people.net")}</span>
                    <span className={net < 0 ? "text-red-600" : net > 0 ? "text-emerald-600" : undefined}>
                      {formatCurrency(net)}
                    </span>
                  </p>
                </div>
              </button>
            );
          })}
        </div>
        {selected && (
          <button type="button" onClick={() => onSelect(null)} className="mt-3 text-sm text-primary hover:underline">
            {t("people.showEveryone")}
          </button>
        )}
      </CardContent>
    </Card>
  );
}
