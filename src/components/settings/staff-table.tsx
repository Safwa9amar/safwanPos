"use client";

import { useState } from "react";
import { Clock, KeyRound, MoreHorizontal, Pencil, Power, ShieldCheck, Trash2 } from "lucide-react";

import { deleteStaff, setStaffActive } from "@/app/settings/users/actions";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import type { StaffMember } from "@/lib/blink/types/settings";
import { PERMISSION_KEYS, countGranted, presetOf } from "@/lib/permissions";
import { toLocaleTag } from "@/lib/money";
import { cn } from "@/lib/utils";
import { PRESET_ICONS, staffTypeLabel } from "./staff-types";

interface StaffTableProps {
  staff: StaffMember[];
  onEdit: (member: StaffMember) => void;
  /** Offline: nothing here can change (PINs, switching off and deleting all need Blink), so the actions are hidden. */
  readOnly?: boolean;
  /** Called after a change was saved, so the list can refresh. */
  onChanged: () => void;
}

/** One card per staff member: name, type, state, a short summary of their access and their last unlock. */
export function StaffTable({ staff, onEdit, readOnly = false, onChanged }: StaffTableProps) {
  const { t, language } = useTranslation();
  const { toast } = useToast();
  const [isAlertOpen, setIsAlertOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [selected, setSelected] = useState<StaffMember | null>(null);

  const handleConfirmDelete = async () => {
    if (!selected) return;
    setIsDeleting(true);
    const result = await deleteStaff(selected.id);
    setIsDeleting(false);
    if (result.success) {
      toast({ title: t("staff.deleteSuccess") });
      setSelected(null);
      onChanged();
    } else {
      toast({ variant: "destructive", title: t("staff.deleteFailed"), description: result.error });
    }
    setIsAlertOpen(false);
  };

  const toggleActive = async (member: StaffMember) => {
    const result = await setStaffActive(member.id, !member.isActive);
    if (result.success) {
      toast({ title: member.isActive ? t("staff.deactivated") : t("staff.activated") });
      onChanged();
    } else {
      toast({ variant: "destructive", title: t("staff.saveFailed"), description: result.error });
    }
  };

  const lastUnlock = (member: StaffMember) => {
    if (!member.lastUnlockAt) return null;
    const d = new Date(member.lastUnlockAt);
    if (Number.isNaN(d.getTime())) return null;
    return t("staff.perm.lastUnlock", { when: d.toLocaleString(toLocaleTag(language), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) });
  };

  const renderMenu = (member: StaffMember) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="h-9 w-9 p-0">
          <span className="sr-only">{t("staff.openMenu")}</span>
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={() => onEdit(member)}>
          <Pencil className="me-2 h-4 w-4" />
          {t("inventory.edit")}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => onEdit(member)}>
          <KeyRound className="me-2 h-4 w-4" />
          {t("staff.resetPin")}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => toggleActive(member)}>
          <Power className="me-2 h-4 w-4" />
          {member.isActive ? t("staff.deactivate") : t("staff.activate")}
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => {
            setSelected(member);
            setIsAlertOpen(true);
          }}
          className="text-destructive focus:text-destructive"
        >
          <Trash2 className="me-2 h-4 w-4" />
          {t("inventory.delete")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <>
      <ul className="stagger grid gap-3 md:grid-cols-2">
        {staff.map((member) => {
          const preset = presetOf(member);
          const Icon = PRESET_ICONS[preset];
          const unlocked = lastUnlock(member);
          return (
            <li key={member.id} className={cn("flex items-start gap-3 rounded-2xl border bg-card p-4", !member.isActive && "opacity-70")}>
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-accent text-primary">
                <Icon className="h-5 w-5" aria-hidden />
              </span>
              <div className="min-w-0 flex-1 space-y-2">
                <div className="min-w-0">
                  <p dir="auto" className="truncate font-bold">{member.name}</p>
                  <p dir="auto" className="truncate text-sm text-muted-foreground">{staffTypeLabel(t, member)}</p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant={member.isActive ? "outline" : "destructive"}>{member.isActive ? t("staff.active") : t("staff.inactive")}</Badge>
                  <Badge variant="secondary" className="gap-1">
                    <ShieldCheck className="h-3 w-3" aria-hidden />
                    {t("staff.perm.summary", { count: countGranted(member.role, member.permissions), total: PERMISSION_KEYS.length })}
                  </Badge>
                </div>
                {unlocked && (
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Clock className="h-3 w-3 shrink-0" aria-hidden />
                    <span className="truncate">{unlocked}</span>
                  </p>
                )}
              </div>
              {!readOnly && <div className="shrink-0">{renderMenu(member)}</div>}
            </li>
          );
        })}
      </ul>
      {staff.length === 0 && (
        <div className="empty-text py-12 text-center text-muted-foreground">
          <p>{t("staff.empty")}</p>
        </div>
      )}
      <AlertDialog open={isAlertOpen} onOpenChange={setIsAlertOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("staff.deleteConfirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("staff.deleteConfirmDescription")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>{t("pos.cancelButton")}</AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmDelete} disabled={isDeleting}>
              {isDeleting ? t("inventory.saving") : t("inventory.delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
