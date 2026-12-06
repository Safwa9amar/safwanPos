"use client";

import { plainText } from "@/lib/i18n";
import Link from "next/link";
import { useState } from "react";
import { BellRing, FileText, Loader2, MessageCircle, MessageSquare, Phone } from "lucide-react";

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
import { useToast } from "@/hooks/use-toast";
import { sendReminderSms, type ReminderSmsLang } from "@/app/debts/actions";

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
 * Sends a payment reminder.
 *
 * WhatsApp opens a pre-filled message on the device and the shop presses send. SMS is sent by Blink
 * itself (the server's SMS gateway writes and sends the text), so it works from a PC. Either one
 * records the reminder so the debts page can show when the customer was last chased.
 */
export function ReminderMenu({ customer, shopName, size = "sm", labelAlways, onAddPhone }: ReminderMenuProps) {
  const { t, i18n } = useTranslation();
  const { toast } = useToast();
  const [sending, setSending] = useState(false);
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

  // The SMS goes out from Blink's server: the till only says which customer and which language.
  const sendSms = async () => {
    if (!online || sending) return;
    setSending(true);
    const lang: ReminderSmsLang = i18n.language?.startsWith("fr") ? "fr" : i18n.language?.startsWith("en") ? "en" : "ar";
    const result = await sendReminderSms(customer.id, lang).catch(() => ({ success: false as const, code: "network" }));
    setSending(false);
    if (result.success) {
      toast({ title: t("debts.sms.sent"), description: t("debts.sms.sentDesc", { name: customer.name }) });
      // The server already marked the customer; this refreshes this PC's copy.
      void writes.markCustomerReminded(customer.id);
      return;
    }
    const known = ["no_phone", "no_debt", "reminded_recently", "daily_cap", "sms_unavailable", "network"];
    toast({ variant: "destructive", title: t("debts.sms.failed"), description: t(`debts.sms.err.${known.includes(result.code) ? result.code : "sms_failed"}` as never) });
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size={size} disabled={sending}>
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
        <DropdownMenuItem disabled={!online || !smsNumber || sending} onSelect={() => void sendSms()}>
          {sending ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : <MessageSquare className="me-2 h-4 w-4" />}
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
