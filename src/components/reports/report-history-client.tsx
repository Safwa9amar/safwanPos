
"use client";

import { useState, useMemo, useEffect } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Eye, Trash2 } from "lucide-react";
import { useTranslation } from "@/hooks/use-translation";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { format } from "date-fns";
import { getReportHistory, deleteReport } from "@/app/reports/actions";
import { NotSavedYet, SavedDataNote } from "@/components/offline/saved-data-note";
import { useQueueApiCall } from "@/hooks/use-queue-api-call";
import { useSnapshot } from "@/hooks/use-snapshot";
import { deleteReportCall } from "@/lib/offline/reports-calls";
import { AI_HISTORY_KEY } from "@/lib/offline/reports-keys";
import { ensureOk } from "@/lib/offline/snapshots";
import { useAuth } from "@/context/auth-context";
import { useToast } from "@/hooks/use-toast";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "../ui/dialog";
import { ScrollArea } from "../ui/scroll-area";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "../ui/alert-dialog";
import { sanitizeReportHtml } from "./sanitize-report-html";

/** A saved AI report (`pos_reports`). */
export interface Report {
  id: string;
  title: string;
  content: string;
  createdAt: Date;
}

/** What the saved copy holds (`reports.ai.history`): the same, with the date as an ISO string (JSON). */
type ReportJson = Omit<Report, "createdAt"> & { createdAt: string };

export function ReportHistoryClient() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { toast } = useToast();
  const queueApiCall = useQueueApiCall();
  const [selectedReport, setSelectedReport] = useState<Report | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [isAlertOpen, setIsAlertOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [reportToDelete, setReportToDelete] = useState<Report | null>(null);

  // The list is the saved copy (all reports, newest as the server sends them). A copy above 2 MB is not stored: the page then
  // works online only.
  const snap = useSnapshot<ReportJson[]>(
    AI_HISTORY_KEY,
    async () => {
      const { reports } = ensureOk(await getReportHistory());
      return reports.map((r) => ({ id: r.id, title: r.title, content: r.content, createdAt: new Date(r.createdAt).toISOString() }));
    },
    { minRole: "admin_repair" }
  );
  const reports = useMemo<Report[]>(() => (snap.data ?? []).map((r) => ({ ...r, createdAt: new Date(r.createdAt) })), [snap.data]);
  const isLoading = snap.loading;

  useEffect(() => {
    if (snap.error) toast({ variant: "destructive", title: "Error", description: snap.error });
  }, [snap.error, toast]);

  /*
   * Saved reports are model-written HTML built partly out of product names,
   * which any CASHIER can set, and this dialog renders them with
   * `dangerouslySetInnerHTML` in the owner's session. Rows written before the
   * fix went in were never sanitised on the way to the database, and a saved
   * report re-executes its payload on every view — so the sanitiser has to run
   * here, at the render site, not only on write. See sanitize-report-html.ts.
   */
  const safeReportHtml = useMemo(
    () => sanitizeReportHtml(selectedReport?.content),
    [selectedReport]
  );

  const handleViewDetails = (report: Report) => {
    setSelectedReport(report);
    setIsDetailOpen(true);
  };

  const handleDeleteClick = (report: Report) => {
    setReportToDelete(report);
    setIsAlertOpen(true);
  };
  
  const handleConfirmDelete = async () => {
    if (!reportToDelete || !user) return;
    setIsDeleting(true);
    // Online it is today's server action; offline it is saved on this PC and sent later. The row leaves the list at once either way.
    const result = await queueApiCall({ ...deleteReportCall(reportToDelete.id), direct: () => deleteReport(reportToDelete.id) });
    setIsDeleting(false);
    if (result.status !== "failed") {
      toast({ title: "Report Deleted", description: result.status === "queued" ? t("reports.savedOfflineDescription") : undefined });
      setIsAlertOpen(false);
    } else {
      toast({ variant: "destructive", title: "Error", description: result.error });
      setIsAlertOpen(false);
    }
  };

  return (
    <div className="p-4 md:p-6 space-y-6">
      <Card className="shadow-lg">
        <CardHeader>
          <CardTitle>{t('reports.history.title')}</CardTitle>
          <CardDescription>{t('reports.history.description')}</CardDescription>
        </CardHeader>
        <CardContent>
          <SavedDataNote savedAt={snap.savedAt} fromCache={snap.fromCache} className="mb-4" />
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('reports.history.title')}</TableHead>
                <TableHead>{t('reports.history.date')}</TableHead>
                <TableHead className="w-[80px] text-end">{t("inventory.actions")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {reports.map((report) => (
                <TableRow key={report.id}>
                  <TableCell className="font-medium">{report.title}</TableCell>
                  <TableCell>{format(new Date(report.createdAt), "PPp")}</TableCell>
                  <TableCell className="text-end">
                    <Button variant="ghost" size="icon" onClick={() => handleViewDetails(report)}>
                        <Eye className="h-4 w-4"/>
                    </Button>
                     <Button variant="ghost" size="icon" className="text-destructive" onClick={() => handleDeleteClick(report)}>
                        <Trash2 className="h-4 w-4"/>
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {snap.notSaved && <NotSavedYet onRetry={() => void snap.refresh()} />}
          {reports.length === 0 && !isLoading && !snap.notSaved && (
            <p className="text-center text-muted-foreground py-12">{t('reports.history.noReports')}</p>
          )}
          {isLoading && (
             <p className="text-center text-muted-foreground py-12">{t('inventory.saving')}</p>
          )}
        </CardContent>
      </Card>

      <Dialog open={isDetailOpen} onOpenChange={setIsDetailOpen}>
          <DialogContent className="max-w-4xl h-[90vh]">
              <DialogHeader>
                  <DialogTitle>{selectedReport?.title}</DialogTitle>
                  <DialogDescription>{selectedReport ? format(new Date(selectedReport.createdAt), "PPPP p") : null}</DialogDescription>
              </DialogHeader>
              <ScrollArea className="h-full">
                <div 
                    className="prose prose-sm dark:prose-invert max-w-none p-4"
                    dangerouslySetInnerHTML={{ __html: safeReportHtml }}
                />
              </ScrollArea>
              <DialogFooter>
                <Button variant="outline" onClick={() => setIsDetailOpen(false)}>{t('history.close')}</Button>
              </DialogFooter>
          </DialogContent>
      </Dialog>
      
      <AlertDialog open={isAlertOpen} onOpenChange={setIsAlertOpen}>
          <AlertDialogContent>
              <AlertDialogHeader>
                  <AlertDialogTitle>{t('reports.history.deleteConfirmTitle')}</AlertDialogTitle>
                  <AlertDialogDescription>{t('reports.history.deleteConfirmDescription')}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                  <AlertDialogCancel disabled={isDeleting}>{t('pos.cancelButton')}</AlertDialogCancel>
                  <AlertDialogAction onClick={handleConfirmDelete} disabled={isDeleting}>
                      {isDeleting ? t('inventory.saving') : t('inventory.delete')}
                  </AlertDialogAction>
              </AlertDialogFooter>
          </AlertDialogContent>
      </AlertDialog>

    </div>
  );
}
