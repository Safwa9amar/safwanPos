import { redirect } from "next/navigation";

import { LockScreen } from "@/app/lock/lock-screen";
import { getPosSession } from "@/lib/blink/session";

/**
 * Thin page: who can unlock comes from this PC's copy of the staff list (and the cached session),
 * so the PIN screen also opens with no internet.
 */
export default async function LockPage() {
  if (!(await getPosSession())) redirect("/login");
  return <LockScreen />;
}
