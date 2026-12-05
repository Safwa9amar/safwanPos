import { NextResponse } from "next/server";

import { loadAuthUser } from "@/lib/blink/auth-user";

/** Current POS session for client components (`useAuth().checkUser`). 503 = the API is unreachable (NOT signed out). */
export async function GET() {
  const auth = await loadAuthUser();
  if (auth.user) return NextResponse.json({ user: auth.user });
  if (auth.reason === "unreachable") return NextResponse.json({ user: null, code: "unreachable" }, { status: 503 });
  return NextResponse.json({ user: null }, { status: 401 });
}
