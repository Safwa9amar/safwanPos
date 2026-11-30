"use client";

import { useState } from "react";
import { PlusCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useTranslation } from "@/hooks/use-translation";
import type { StaffMember } from "@/lib/blink/types/settings";
import { StaffSheet } from "./staff-sheet";
import { StaffTable } from "./staff-table";

export function StaffPageClient({ initialStaff }: { initialStaff: StaffMember[] }) {
  const { t } = useTranslation();
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const [editing, setEditing] = useState<StaffMember | null>(null);

  const openNew = () => {
    setEditing(null);
    setIsSheetOpen(true);
  };
  const openEdit = (member: StaffMember) => {
    setEditing(member);
    setIsSheetOpen(true);
  };
  const onSheetChange = (open: boolean) => {
    setIsSheetOpen(open);
    if (!open) setEditing(null);
  };

  return (
    <div className="p-4 md:p-6 space-y-6">
      <Card className="shadow-lg">
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>{t("staff.title")}</CardTitle>
            <CardDescription>{t("staff.description")}</CardDescription>
          </div>
          <Button onClick={openNew}>
            <PlusCircle className="me-2 h-4 w-4" />
            {t("staff.add")}
          </Button>
        </CardHeader>
        <CardContent>
          <StaffTable staff={initialStaff} onEdit={openEdit} />
        </CardContent>
      </Card>

      <StaffSheet isOpen={isSheetOpen} onOpenChange={onSheetChange} member={editing} />
    </div>
  );
}
