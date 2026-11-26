// Supabase Auth client (browser). Uses the publishable key only; the backend
// verifies session tokens server-side via the Auth API.
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";
const ref = url.match(/https:\/\/([^.]+)\./)?.[1] || "";

export const supabase = url && key ? createClient(url, key) : null;

/** Persisted-session fallback: read the stored access token if getSession stalls. */
function persistedToken(): string | null {
  if (typeof window === "undefined" || !ref) return null;
  try {
    const raw = window.localStorage.getItem(`sb-${ref}-auth-token`);
    if (!raw) return null;
    const s = JSON.parse(raw);
    if (s?.access_token && (s.expires_at ?? 0) * 1000 > Date.now() + 5000) {
      return s.access_token;
    }
  } catch {
    /* ignore */
  }
  return null;
}

export async function getToken(): Promise<string | null> {
  if (!supabase) return persistedToken();
  try {
    const result = await Promise.race([
      supabase.auth.getSession(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
    ]);
    const token = (result as { data?: { session?: { access_token?: string } } } | null)
      ?.data?.session?.access_token;
    return token ?? persistedToken();
  } catch {
    return persistedToken();
  }
}
