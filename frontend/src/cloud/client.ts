import {
  createClient,
  type Session as SupabaseSession,
  type SupabaseClient,
} from "@supabase/supabase-js";
import { AuthError, type Session } from "../auth/types";

let client: SupabaseClient | undefined;
let userId: string | null = null;

export function supabase(): SupabaseClient {
  if (!client) {
    const url = import.meta.env.VITE_SUPABASE_URL;
    const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key)
      throw new AuthError(
        "configuration",
        "Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY before building Supabase mode.",
      );
    client = createClient(url, key);
  }
  return client;
}

export function rememberSession(
  session: SupabaseSession | null,
): Session | null {
  userId = session?.user.id ?? null;
  return session
    ? { email: session.user.email ?? "", idToken: session.access_token }
    : null;
}

export function cloudWorkspaceId(): string {
  if (!userId) throw new Error("Sign in to open your Supabase workspace.");
  return userId;
}

export function authFailure(error: { message: string; code?: string }): never {
  throw new AuthError(error.code ?? "supabase", error.message);
}
