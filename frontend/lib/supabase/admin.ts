import { createClient } from "@supabase/supabase-js";

/**
 * Server-only Supabase client for API routes (service role recommended for uploads).
 * Falls back to anon key only if SERVICE_ROLE missing — ensure RLS/storage policies permit it for MVP demos.
 */
export function getServiceSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const key = service || anon;
  if (!url || !key) {
    throw new Error("Missing Supabase environment variables.");
  }
  return createClient(url, key);
}
