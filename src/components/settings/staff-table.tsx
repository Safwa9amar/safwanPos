"use client";

import { useState } from "react";
import { format } from "date-fns";
import { KeyRound, MoreHorizontal, Pencil, Power, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";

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
}

export function StaffTable({ staff, onEdit }: StaffTableProps) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const router = useRouter();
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
      router.refresh();
    } else {
      toast({ variant: "destructive", title: t("staff.deleteFailed"), description: result.error });
    }
    setIsAlertOpen(false);
  };

  const toggleActive = async (member: StaffMember) => {
    const result = await setStaffActive(member.id, !member.isActive);
    if (result.success) {
      toast({ title: member.isActive ? t("staff.deactivated") : t("staff.activated") });
      router.refresh();
    } else {
      toast({ variant: "destructive", title: t("staff.saveFailed"), description: result.error });
    }
  };

  return (
    <>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("staff.name")}</TableHead>
            <TableHead>{t("staff.role")}</TableHead>
            <TableHead>{t("staff.status")}</TableHead>
            <TableHead>{t("staff.added")}</TableHead>
            <TableHead className="w-[80px] text-right">{t("inventory.actions")}</TableHead>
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
              <TableCell className="text-right">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" className="h-8 w-8 p-0">
                      <span className="sr-only">{t("staff.openMenu")}</span>
                      <MoreHorizontal className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => onEdit(member)}>
                      <Pencil className="mr-2 h-4 w-4" />
                      {t("inventory.edit")}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => onEdit(member)}>
                      <KeyRound className="mr-2 h-4 w-4" />
                      {t("staff.resetPin")}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => toggleActive(member)}>
                      <Power className="mr-2 h-4 w-4" />
                      {member.isActive ? t("staff.deactivate") : t("staff.activate")}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() => {
                        setSelected(member);
                        setIsAlertOpen(true);
                      }}
                      className="text-destructive focus:text-destructive"
                    >
                      <Trash2 className="mr-2 h-4 w-4" />
                      {t("inventory.delete")}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {staff.length === 0 && (
        <div className="text-center text-muted-foreground py-12">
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
