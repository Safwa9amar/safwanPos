import { redirect } from "next/navigation";

import { LockScreen } from "@/app/lock/lock-screen";
import { getLockOptions } from "@/lib/blink/auth-actions";

export default async function LockPage() {
  const options = await getLockOptions();
  if (!options) redirect("/login");
  return <LockScreen options={options} />;
}
