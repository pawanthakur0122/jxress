// A device workspace is not a remotely authenticated account. No passwords are stored.
export const LOCAL_SESSION = "recall.device-session";
import { USE_SUPABASE } from "../config";
import { cloudWorkspaceId } from "../cloud/client";
export function workspaceId(): string {
  if (USE_SUPABASE) return cloudWorkspaceId();
  const session = JSON.parse(sessionStorage.getItem(LOCAL_SESSION) ?? "null");
  if (!session?.idToken?.startsWith("device:"))
    throw new Error("Open a device workspace first.");
  return session.idToken.slice(7);
}
export function personalId(): string {
  let id = localStorage.getItem("recall.personal-id");
  if (!id) {
    id = "personal-" + crypto.randomUUID();
    localStorage.setItem("recall.personal-id", id);
  }
  return id;
}
