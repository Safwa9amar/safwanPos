import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { FlexyPageClient } from "@/components/flexy/flexy-page-client";
import { MainLayout } from "@/components/main-layout";
import { getSession } from "@/lib/blink/session";

import { getFlexyOverview } from "./actions";

export default async function FlexyPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.posRole === "repair") redirect("/");

  const result = await getFlexyOverview();
  // Switched off on the server: the area is hidden, send direct visits back to the till.
  if (!result.ok && result.code === "flexy_unavailable") redirect("/pos");

  return (
    <AuthGuard>
      <MainLayout>
        <FlexyPageClient result={result} />
      </MainLayout>
    </AuthGuard>
  );
}
