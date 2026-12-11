import type { AuthClient } from "../auth/types";
import { authFailure, rememberSession, supabase } from "./client";

export function createSupabaseAuth(): AuthClient {
  return {
    async getSession() {
      const { data, error } = await supabase().auth.getSession();
      if (error) authFailure(error);
      return rememberSession(data.session);
    },
    async signIn(email, password) {
      const { data, error } = await supabase().auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) authFailure(error);
      return rememberSession(data.session)!;
    },
    async signUp(email, password) {
      const { data, error } = await supabase().auth.signUp({
        email: email.trim(),
        password,
        options: { emailRedirectTo: `${window.location.origin}/login` },
      });
      if (error) authFailure(error);
      return rememberSession(data.session) ?? "confirm";
    },
    async confirmSignUp(email, code) {
      const { data, error } = await supabase().auth.verifyOtp({
        email,
        token: code,
        type: "signup",
      });
      if (error) authFailure(error);
      rememberSession(data.session);
    },
    async resendCode(email) {
      const { error } = await supabase().auth.resend({
        type: "signup",
        email,
        options: { emailRedirectTo: `${window.location.origin}/login` },
      });
      if (error) authFailure(error);
    },
    async forgotPassword(email) {
      const { error } = await supabase().auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/forgot?recovery=1`,
      });
      if (error) authFailure(error);
    },
    async resetPassword(_email, _code, password) {
      const { error } = await supabase().auth.updateUser({ password });
      if (error) authFailure(error);
    },
    signOut() {
      rememberSession(null);
      // Local scope clears this browser's session without signing out other devices.
      void supabase().auth.signOut({ scope: "local" });
    },
    async getIdToken() {
      const { data, error } = await supabase().auth.getSession();
      if (error) authFailure(error);
      return data.session?.access_token ?? null;
    },
    onSessionChange(listener) {
      try {
        const { data } = supabase().auth.onAuthStateChange(
          (_event, session) => {
            listener(rememberSession(session));
          },
        );
        return () => data.subscription.unsubscribe();
      } catch {
        return () => {};
      }
    },
  };
}
