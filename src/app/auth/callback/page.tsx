import { Suspense } from "react";

import { CallbackClient } from "@/app/auth/callback/callback-client";

export default function OAuthCallbackPage() {
  return (
    <Suspense fallback={null}>
      <CallbackClient />
    </Suspense>
  );
}
