"use client";

import { trackFeature } from "@/lib/usage";
import { MonitorSmartphone } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useTranslation } from "@/hooks/use-translation";

/** Opens the customer display window (`openDisplay` of `useCustomerDisplayPublisher`). */
export function OpenDisplayButton({ onOpen, className }: { onOpen: () => void; className?: string }) {
  const { t } = useTranslation();
  return (
    <Button type="button" variant="outline" size="sm" onClick={() => { trackFeature("display.open"); onOpen(); }} className={className}>
      <MonitorSmartphone className="me-2 h-4 w-4" aria-hidden />
      {(t as unknown as (k: string) => string)("display.open")}
    </Button>
  );
}
