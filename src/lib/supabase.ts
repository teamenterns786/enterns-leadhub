import { createBrowserClient } from "@supabase/ssr";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
const key = (
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
)?.trim();

// The browser client only accepts a publishable/anon key. Never place a
// Supabase secret or service-role key in a NEXT_PUBLIC_ variable.
export const supabase =
  url && key
    ? createBrowserClient(url, key, { cookieOptions: { maxAge: 86400 } })
    : null;
