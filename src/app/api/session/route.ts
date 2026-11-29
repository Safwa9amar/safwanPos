import { NextResponse } from "next/server";

import { loadAuthUser } from "@/lib/blink/auth-user";

/** Current POS session for client components (`useAuth().checkUser`). */
export async function GET() {
  const user = await loadAuthUser();
  if (!user) return NextResponse.json({ user: null }, { status: 401 });
  return NextResponse.json({ user });
}
