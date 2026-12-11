import type { AuthClient } from "./types";
export function lazyCognito(poolId: string, clientId: string): AuthClient {
  let pending: Promise<AuthClient> | null = null,
    loaded: AuthClient | null = null;
  const load = () =>
    (pending ??= import("./cognitoAuth").then(
      (m) => (loaded = m.createCognitoAuth(poolId, clientId)),
    ));
  return {
    getSession: async () => (await load()).getSession(),
    signIn: async (e, p) => (await load()).signIn(e, p),
    signUp: async (e, p) => (await load()).signUp(e, p),
    confirmSignUp: async (e, c) => (await load()).confirmSignUp(e, c),
    resendCode: async (e) => (await load()).resendCode(e),
    forgotPassword: async (e) => (await load()).forgotPassword(e),
    resetPassword: async (e, c, p) => (await load()).resetPassword(e, c, p),
    signOut: () => loaded?.signOut(),
    getIdToken: async () => (await load()).getIdToken(),
  };
}
