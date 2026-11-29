import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { StaffPageClient } from "@/components/settings/staff-page-client";
import { getStaff } from "./actions";
import { getSession } from "@/lib/blink/session";
import { redirect } from "next/navigation";

export default async function StaffPage() {
    const session = await getSession();
    if (!session) {
      redirect('/login');
    }

    const { staff, error } = await getStaff();

    if (error) {
        return (
            <AuthGuard>
                <MainLayout>
                    <div className="p-4">Error: {error}</div>
                </MainLayout>
            </AuthGuard>
        );
    }
  
    return (
        <AuthGuard>
            <MainLayout>
                <StaffPageClient initialStaff={staff || []} />
            </MainLayout>
        </AuthGuard>
    );
}
