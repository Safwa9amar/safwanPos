import { redirect } from "next/navigation";

import { SignupClient } from "@/app/signup/signup-client";
import { getOnboardingToken } from "@/lib/blink/auth-cookies";

// Merchant sign-up: reached after an OTP / Google / Apple sign-in for someone who is not a merchant yet.
// The state itself loads in the client through the `getOnboarding` action, because that call rotates
// the onboarding cookie (and may mint the session), which a server component render cannot write.
export default async function SignupPage() {
  if (!(await getOnboardingToken())) redirect("/login");
  return <SignupClient />;
}
