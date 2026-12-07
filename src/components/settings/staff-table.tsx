"use client";

import { useState } from "react";
import { format } from "date-fns";
import { KeyRound, MoreHorizontal, Pencil, Power, Trash2 } from "lucide-react";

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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import type { StaffMember } from "@/lib/blink/types/settings";

interface StaffTableProps {
  staff: StaffMember[];
  onEdit: (member: StaffMember) => void;
  /** Offline: nothing here can change (PINs, switching off and deleting all need Blink), so the actions column is hidden. */
  readOnly?: boolean;
  /** Called after a change was saved, so the list can refresh. */
  onChanged: () => void;
}

export function StaffTable({ staff, onEdit, readOnly = false, onChanged }: StaffTableProps) {
  const { t } = useTranslation();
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
      <div className="hidden md:block">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("staff.name")}</TableHead>
            <TableHead>{t("staff.role")}</TableHead>
            <TableHead>{t("staff.status")}</TableHead>
            <TableHead>{t("staff.added")}</TableHead>
            {!readOnly && <TableHead className="w-[80px] text-end">{t("inventory.actions")}</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {staff.map((member) => (
            <TableRow key={member.id}>
              <TableCell className="font-medium">{member.name}</TableCell>
              <TableCell>
                <Badge variant={member.role === "manager" ? "default" : "secondary"}>
                  {t(`staff.roles.${member.role}` as any)}
                </Badge>
              </TableCell>
              <TableCell>
                <Badge variant={member.isActive ? "outline" : "destructive"}>
                  {member.isActive ? t("staff.active") : t("staff.inactive")}
                </Badge>
              </TableCell>
              <TableCell>{format(member.createdAt, "PP")}</TableCell>
              {!readOnly && (
              <TableCell className="text-end">
                {renderMenu(member)}
              </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      </div>
      {/* Phone: one card per staff member (the table needs ~600px). */}
      <ul className="space-y-2 md:hidden">
        {staff.map((member) => (
          <li key={member.id} className="flex items-start gap-2 rounded-lg border p-3">
            <div className="min-w-0 flex-1 space-y-1.5">
              <p className="truncate font-medium">{member.name}</p>
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant={member.role === "manager" ? "default" : "secondary"}>
                  {t(`staff.roles.${member.role}` as any)}
                </Badge>
                <Badge variant={member.isActive ? "outline" : "destructive"}>
                  {member.isActive ? t("staff.active") : t("staff.inactive")}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">{t("staff.added")}: {format(member.createdAt, "PP")}</p>
            </div>
            {!readOnly && <div className="shrink-0">{renderMenu(member)}</div>}
          </li>
        ))}
      </ul>
      {staff.length === 0 && (
        <div className="empty-text text-center text-muted-foreground py-12">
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
