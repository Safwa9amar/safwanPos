"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

/** Google/Apple sign-in needs the Supabase project; without it the buttons stay hidden. */
export const oauthConfigured = !!URL && !!ANON;

let client: SupabaseClient | null = null;

/** Browser-only Supabase client, used solely for the OAuth (PKCE) round trip. */
export function getSupabaseBrowser(): SupabaseClient {
  if (!URL || !ANON) throw new Error("Supabase is not configured.");
  client ??= createClient(URL, ANON, {
    auth: { flowType: "pkce", persistSession: true, detectSessionInUrl: false },
  });
  return client;
}
