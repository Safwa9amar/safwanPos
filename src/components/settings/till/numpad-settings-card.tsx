"use client";

import { Keyboard } from "lucide-react";
import { useSyncExternalStore } from "react";

import { useMobileOs } from "@/components/numpad";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useTranslation } from "@/hooks/use-translation";
import { currentPadMode, PAD_MODES, subscribePadMode, writePadMode, type PadMode } from "@/lib/numpad";

/** The on-screen number pad choice. Kept on this device only (localStorage), so it applies at once and is not part of the till form's save. */
export function NumpadSettingsCard() {
  const { t } = useTranslation();
  const mode = useSyncExternalStore(subscribePadMode, currentPadMode, (): PadMode => "auto");
  const mobileOs = useMobileOs();

  return (
    <Card className="shadow-lg">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Keyboard className="h-5 w-5" aria-hidden />
          {t("numpad.settings.title")}
        </CardTitle>
        <CardDescription>{t("numpad.settings.description")}</CardDescription>
      </CardHeader>
      <CardContent>
        {mobileOs === null ? null : mobileOs ? (
          <p className="text-sm text-muted-foreground">{t("numpad.settings.mobile")}</p>
        ) : (
          <RadioGroup value={mode} onValueChange={(v) => writePadMode(v as PadMode)} className="gap-3">
            {PAD_MODES.map((m) => (
              <div key={m} className="flex items-start gap-3">
                <RadioGroupItem value={m} id={`numpad-${m}`} className="mt-1" />
                <Label htmlFor={`numpad-${m}`} className="font-normal leading-snug">
                  <span className="block font-medium">{t(`numpad.settings.${m}`)}</span>
                  <span className="block text-sm text-muted-foreground">{t(`numpad.settings.${m}Help`)}</span>
                </Label>
              </div>
            ))}
          </RadioGroup>
        )}
      </CardContent>
    </Card>
  );
}
