import { emptyWorkspace } from "../local/seed";
import type { Workspace } from "../local/types";
import { cloudWorkspaceId, supabase } from "./client";

export interface WorkspaceRow {
  document: Workspace;
  revision: number;
}

async function checkIdentity(id: string) {
  const { data, error } = await supabase().auth.getSession();
  if (
    error ||
    !data.session ||
    data.session.user.id !== id ||
    cloudWorkspaceId() !== id
  )
    throw new Error("Your session changed. Sign in again before saving.");
}

async function load(id: string): Promise<WorkspaceRow | null> {
  await checkIdentity(id);
  const { data, error } = await supabase()
    .from("workspaces")
    .select("document, revision")
    .eq("user_id", id)
    .maybeSingle();
  if (error)
    throw new Error(`Could not load your Supabase workspace: ${error.message}`);
  return data as WorkspaceRow | null;
}

async function compareAndSave(
  id: string,
  document: Workspace,
  revision: number,
): Promise<boolean> {
  await checkIdentity(id);
  const { data, error } = await supabase().rpc("save_workspace", {
    p_document: document,
    p_expected_revision: revision,
  });
  if (error) throw new Error(`Your change was not saved: ${error.message}`);
  return data === true;
}

export async function readCloudWorkspace(id: string): Promise<WorkspaceRow> {
  const existing = await load(id);
  if (existing) return existing;
  await compareAndSave(id, emptyWorkspace(id), -1);
  const created = await load(id);
  if (!created)
    throw new Error("Your workspace could not be created. Please retry.");
  return created;
}

/** Retry pure mutations against fresh state; the server atomically checks the revision. */
export async function mutateCloudWorkspace<T>(
  id: string,
  fn: (workspace: Workspace) => T,
): Promise<T> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const row = await readCloudWorkspace(id);
    const document = structuredClone(row.document);
    const result = fn(document);
    if (await compareAndSave(id, document, row.revision)) return result;
  }
  throw new Error(
    "Your workspace changed on another device. Please retry this change.",
  );
}

export async function deleteCloudWorkspace(id: string) {
  await checkIdentity(id);
  const { error } = await supabase()
    .from("workspaces")
    .delete()
    .eq("user_id", id);
  if (error)
    throw new Error(`Workspace could not be deleted: ${error.message}`);
}
