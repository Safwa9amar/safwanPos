import { redirect } from "next/navigation";

import { getReviewItems } from "@/app/settings/sync/review/actions";
import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { ReviewLoadError } from "@/components/sync/review-load-error";
import { ReviewList } from "@/components/sync/review-list";
import { getSession } from "@/lib/auth";

export const metadata = { title: "To review" };

export default async function ReviewPage() {
  if (!(await getSession())) redirect("/login");
  const res = await getReviewItems();
  return (
    <AuthGuard>
      <MainLayout>
        {res.items ? <ReviewList initialItems={res.items} /> : <ReviewLoadError />}
      </MainLayout>
    </AuthGuard>
  );
}
