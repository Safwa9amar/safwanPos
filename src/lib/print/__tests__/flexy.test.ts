import { describe, expect, it } from "vitest";

import { flexyBody, flexyRef, type FlexyTicketOrder } from "../templates/flexy";

const base: FlexyTicketOrder = {
  id: "abcdef12-0000-4000-8000-000000000000",
  kind: "topup",
  operator: "djezzy",
  phone: "0771234567",
  voucher_name: null,
  voucher_category: null,
  quantity: 1,
  face_value: 500,
  voucher_serial: null,
  voucher_key: null,
  created_at: "2026-11-30T10:00:00Z",
};
const t = (k: string) => k;
const money = (n: number) => `${n} DA`;

describe("Flexy tickets", () => {
  it("prints a top-up on a roll: number, operator, amount, date, ref (numbers isolated LTR)", () => {
    const html = flexyBody({ order: base, shopName: "Shop", lang: "ar", t, money, paper: "80mm" });
    expect(html).toContain("DJEZZY");
    expect(html).toContain('<bdi dir="ltr">0771234567</bdi>');
    expect(html).toContain("500 DA");
    expect(html).toContain(`#${flexyRef(base.id)}`);
    expect(html).toContain("30/11/2026");
  });

  it("prints a card with serial, key and redeem info, all escaped", () => {
    const order: FlexyTicketOrder = { ...base, kind: "voucher", voucher_name: "Idoom <b>1000", voucher_category: "Idoom ADSL", voucher_serial: "S-1", voucher_key: 'K"<script>' };
    const html = flexyBody({ order, shopName: "A&B", lang: "fr", t, money, paper: "58mm", redeem: { link: "https://x.dz/r?a=1&b=2", instructions: "Enter <code>" } });
    expect(html).toContain("Idoom &lt;b&gt;1000");
    expect(html).toContain("K&quot;&lt;script&gt;");
    expect(html).toContain("A&amp;B");
    expect(html).toContain("Enter &lt;code&gt;");
    expect(html).toContain("x.dz/r?a=1&amp;b=2");
    expect(html).not.toContain("<script>");
    expect(html).toContain("direction:ltr");
  });

  it("omits the key block when no key is passed (a masked reprint)", () => {
    const html = flexyBody({ order: { ...base, kind: "voucher", voucher_name: "Card", voucher_key: null }, shopName: null, lang: "en", t, money, paper: "A4" });
    expect(html).not.toContain("flexy.print.key");
  });
});
