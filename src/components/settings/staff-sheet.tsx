"use client";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useTranslation } from "@/hooks/use-translation";
import type { StaffMember } from "@/lib/blink/types/settings";
import { StaffForm } from "./staff-form";

interface StaffSheetProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  member: StaffMember | null;
}

export function StaffSheet({ isOpen, onOpenChange, member }: StaffSheetProps) {
  const { t } = useTranslation();

  return (
    <Sheet open={isOpen} onOpenChange={onOpenChange}>
      <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-xl">
        <SheetHeader className="px-4 pt-6 text-start">
          <SheetTitle>{member ? t("staff.edit") : t("staff.add")}</SheetTitle>
          <SheetDescription>{member ? t("staff.editDescription") : t("staff.addDescription")}</SheetDescription>
        </SheetHeader>
        {/* Remounted per member so the form's defaults always match the row. */}
        <StaffForm key={member?.id ?? "new"} member={member} onFinished={() => onOpenChange(false)} />
      </SheetContent>
    </Sheet>
  );
}
