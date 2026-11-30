"use client";

import { plainText } from "@/lib/i18n";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BellRing, FileText, MessageCircle, MessageSquare } from "lucide-react";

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
import { markCustomerReminded } from "@/app/customers/actions";
import { toInternationalPhone } from "@/lib/debt-aging";

interface ReminderMenuProps {
  customer: { id: string; name: string; phone: string | null; balance: number };
  shopName: string | null;
  size?: "sm" | "default";
  /** Show the word "Remind" even on small screens. */
  labelAlways?: boolean;
}

/**
 * Sends a payment reminder through the customer's own messaging app.
 *
 * Nothing is sent by the server: the WhatsApp and SMS links open a pre-filled
 * message on the device, and the shop presses send. Choosing either records the
 * reminder so the debts page can show when the customer was last chased.
 */
export function ReminderMenu({ customer, shopName, size = "sm", labelAlways }: ReminderMenuProps) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const router = useRouter();

  const message = t("debts.reminderMessage", {
    name: customer.name,
    amount: formatCurrency(customer.balance),
    shop: shopName || t("debts.ourShop"),
  });
  const whatsappNumber = toInternationalPhone(customer.phone);
  const smsNumber = customer.phone?.replace(/[^\d+]/g, "");

  const send = (url: string) => {
    window.open(url, "_blank", "noopener,noreferrer");
    void markCustomerReminded(customer.id).then(() => router.refresh());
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
          disabled={!whatsappNumber}
          onSelect={() =>
            send(`https://wa.me/${whatsappNumber}?text=${encodeURIComponent(plainText(message))}`)
          }
        >
          <MessageCircle className="me-2 h-4 w-4" />
          {t("debts.remindWhatsApp")}
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={!smsNumber}
          onSelect={() => send(`sms:${smsNumber}?body=${encodeURIComponent(plainText(message))}`)}
        >
          <MessageSquare className="me-2 h-4 w-4" />
          {t("debts.remindSms")}
        </DropdownMenuItem>
        {!customer.phone && (
          <p className="px-2 py-1.5 text-xs text-muted-foreground">{t("debts.noPhone")}</p>
        )}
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
