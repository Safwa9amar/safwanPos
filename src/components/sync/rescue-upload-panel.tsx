"use client";

import { useRef } from "react";
import { FileUp } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { RescueTotals } from "@/lib/offline/rescue-format";

export interface RescueUploadPanelProps {
  /** The file the owner chose. The parent parses it (`parseRescueFile`), slices it and uploads it. */
  onPickFile: (file: File) => void;
  /** [done, total] while an upload runs. */
  progress?: [number, number] | null;
  /** A refusal or transport reason: `RescueRefusal` or a transport reason such as `offline`, `denied`, `server`. */
  errorReason?: string | null;
  totals?: RescueTotals | null;
  className?: string;
}

/** Upload card for a rescue file (owner / manager; the parent decides who sees it). All state comes by props. */
export function RescueUploadPanel({ onPickFile, progress = null, errorReason = null, totals = null, className }: RescueUploadPanelProps) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const busy = progress !== null;

  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle className="text-base">{t("offline.rescue.upload_title")}</CardTitle>
        <CardDescription>{t("offline.rescue.upload_hint")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <input
          ref={input}
          type="file"
          accept="application/json,.json"
          className="hidden"
          data-testid="rescue-file-input"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onPickFile(f);
            e.target.value = "";
          }}
        />
        <div>
          <Button variant="outline" onClick={() => input.current?.click()} disabled={busy}>
            <FileUp className="h-4 w-4" aria-hidden />
            {progress ? t("offline.rescue.uploading", { done: progress[0], total: progress[1] }) : t("offline.rescue.choose")}
          </Button>
        </div>
        {busy && (
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
            <div className="h-full origin-left bg-primary transition-transform rtl:origin-right" style={{ transform: `scaleX(${progress[1] > 0 ? progress[0] / progress[1] : 0})` }} />
          </div>
        )}
        {errorReason && (
          <p className="text-sm text-red-600" role="alert">
            {t(`offline.rescue.error.${errorReason}` as never)}
          </p>
        )}
        {totals && (
          <p className="text-sm" role="status">
            {t("offline.rescue.done", { applied: totals.applied, duplicate: totals.duplicate, review: totals.review, rejected: totals.rejected })}
            {!totals.complete && <span className="block text-amber-700">{t("offline.rescue.incomplete")}</span>}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
