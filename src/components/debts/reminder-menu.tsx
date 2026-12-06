"use client";

import { plainText } from "@/lib/i18n";
import Link from "next/link";
import { BellRing, FileText, MessageCircle, MessageSquare, Phone } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useTranslation } from "@/hooks/use-translation";
import { useCurrency } from "@/hooks/use-currency";
import { NeedsInternetNote } from "@/components/offline/needs-internet-note";
import { useSync } from "@/context/sync-context";
import { canSendReminder } from "@/lib/offline/reminder-gate";
import { useMoneyWrites } from "@/hooks/use-money-writes";
import { toInternationalPhone } from "@/lib/debt-aging";

interface ReminderMenuProps {
  customer: { id: string; name: string; phone: string | null; balance: number };
  shopName: string | null;
  size?: "sm" | "default";
  /** Show the word "Remind" even on small screens. */
  labelAlways?: boolean;
  /** Opens the customer's edit form right here. Without it, "Add phone number" goes to the customer's page. */
  onAddPhone?: () => void;
}

/**
 * Sends a payment reminder through the customer's own messaging app.
 *
 * Nothing is sent by the server: the WhatsApp and SMS links open a pre-filled
 * message on the device, and the shop presses send. Choosing either records the
 * reminder so the debts page can show when the customer was last chased.
 */
export function ReminderMenu({ customer, shopName, size = "sm", labelAlways, onAddPhone }: ReminderMenuProps) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const writes = useMoneyWrites();
  // WhatsApp / SMS links need the internet; the statement and the "reminded" mark do not.
  const online = canSendReminder(useSync().state.connectivity);

  const message = t("debts.reminderMessage", {
    name: customer.name,
    amount: formatCurrency(customer.balance),
    shop: shopName || t("debts.ourShop"),
  });
  const whatsappNumber = toInternationalPhone(customer.phone);
  const smsNumber = customer.phone?.replace(/[^\d+]/g, "");

  const send = (url: string) => {
    // Not online: nothing is opened and nobody is marked as reminded.
    if (!online) return;
    window.open(url, "_blank", "noopener,noreferrer");
    void writes.markCustomerReminded(customer.id);
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size={size}>
          <BellRing className={labelAlways ? "me-2 h-4 w-4" : "h-4 w-4 sm:me-2"} />
          <span className={labelAlways ? undefined : "hidden sm:inline"}>{t("debts.remind")}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem
          disabled={!online || !whatsappNumber}
          onSelect={() =>
            send(`https://wa.me/${whatsappNumber}?text=${encodeURIComponent(plainText(message))}`)
          }
        >
          <MessageCircle className="me-2 h-4 w-4" />
          {t("debts.remindWhatsApp")}
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={!online || !smsNumber}
          onSelect={() => send(`sms:${smsNumber}?body=${encodeURIComponent(plainText(message))}`)}
        >
          <MessageSquare className="me-2 h-4 w-4" />
          {t("debts.remindSms")}
        </DropdownMenuItem>
        {/* No number: say why both are greyed out, and offer the fix in one click. */}
        {!customer.phone && (
          <>
            <p className="px-2 py-1.5 text-xs text-muted-foreground">{t("debts.noPhone")}</p>
            {onAddPhone ? (
              <DropdownMenuItem className="font-semibold text-primary focus:text-primary" onSelect={onAddPhone}>
                <Phone className="me-2 h-4 w-4" />
                {t("debts.addPhone")}
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem asChild className="font-semibold text-primary focus:text-primary">
                <Link href={`/customers/${customer.id}`}>
                  <Phone className="me-2 h-4 w-4" />
                  {t("debts.addPhone")}
                </Link>
              </DropdownMenuItem>
            )}
          </>
        )}
        {!online && <NeedsInternetNote messageKey="sync.needsInternet.remind" />}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href={`/customers/${customer.id}/statement`} target="_blank">
            <FileText className="me-2 h-4 w-4" />
            {t("debts.printStatement")}
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
