import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { ProfilePageClient } from "@/components/settings/profile-page-client";
import { getPosSession } from "@/lib/blink/session";
import { getProfile } from "./actions";

// The merchant's profile: editable for the owner, read-only for staff.
export default async function ProfilePage() {
  const session = await getPosSession();
  // Only the owner's token reaches /auth/profile.
  const result = session?.posRole === "owner" ? await getProfile() : null;

  return (
    <AuthGuard>
      <MainLayout>
        <ProfilePageClient
          initialUser={result && "user" in result ? result.user : null}
          initialError={result && "error" in result ? result.error : null}
        />
      </MainLayout>
    </AuthGuard>
  );
}
