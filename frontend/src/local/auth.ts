import type { AuthClient, Session } from "../auth/types";
import { LOCAL_SESSION, personalId } from "./identity";
export function createDeviceAuth(): AuthClient {
  let current: Session | null = null;
  try {
    current = JSON.parse(sessionStorage.getItem(LOCAL_SESSION) ?? "null");
  } catch {
    /*invalid local session*/
  }
  const start = async (email: string) => {
    const demo = email.startsWith("demo@");
    current = {
      email: demo ? "Sample workspace" : "Personal workspace",
      idToken: "device:" + (demo ? "sample" : personalId()),
    };
    sessionStorage.setItem(LOCAL_SESSION, JSON.stringify(current));
    return current;
  };
  const unavailable = async (): Promise<never> => {
    throw new Error(
      "Device workspaces do not use email accounts or passwords.",
    );
  };
  return {
    getSession: async () => current,
    signIn: start,
    signUp: start,
    signOut: () => {
      sessionStorage.removeItem(LOCAL_SESSION);
      current = null;
    },
    getIdToken: async () => null,
    confirmSignUp: unavailable,
    resendCode: unavailable,
    forgotPassword: unavailable,
    resetPassword: unavailable,
  };
}
