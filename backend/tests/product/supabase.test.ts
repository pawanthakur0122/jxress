import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
let db: PGlite;
const document = (id = A, draft = "") => ({
  id,
  version: 1,
  courses: [],
  concepts: [],
  reviews: [],
  sources: [],
  preferences: {},
  draft,
});
async function user(id: string, role = "authenticated") {
  await db.exec("reset role");
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id]);
  await db.exec(`set role ${role}`);
}
async function save(doc: unknown, revision: number) {
  const result = await db.query<{ saved: boolean }>(
    "select public.save_workspace($1::jsonb, $2::bigint) as saved",
    [JSON.stringify(doc), revision],
  );
  return result.rows[0].saved;
}

describe("Supabase migration against PostgreSQL", () => {
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      grant usage on schema auth to authenticated, anon;
      grant execute on function auth.uid() to authenticated, anon;
    `);
    await db.exec(
      readFileSync(
        new URL(
          "../../../supabase/migrations/202612110001_workspaces.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
  }, 30_000);
  beforeEach(async () => {
    await db.exec(
      `reset role; truncate auth.users cascade; insert into auth.users values ('${A}'), ('${B}');`,
    );
    await user(A);
  });
  afterAll(async () => {
    await db?.close();
  });

  it("isolates users and prevents reading/deleting another user's workspace", async () => {
    expect(await save(document(), -1)).toBe(true);
    await user(B);
    expect((await db.query("select * from public.workspaces")).rows).toEqual(
      [],
    );
    expect(
      (await db.query("delete from public.workspaces returning user_id")).rows,
    ).toEqual([]);
    expect(await save(document(B), -1)).toBe(true);
    expect(
      (await db.query("select user_id from public.workspaces")).rows,
    ).toEqual([{ user_id: B }]);
    await user(A);
    expect(
      (await db.query("select user_id from public.workspaces")).rows,
    ).toEqual([{ user_id: A }]);
  });
  it("rejects forged ownership and unauthenticated function calls", async () => {
    await expect(save(document(B), -1)).rejects.toThrow(
      "Workspace owner mismatch",
    );
    await user("");
    await expect(save(document(), -1)).rejects.toThrow(
      "Authentication required",
    );
    await user("", "anon");
    await expect(save(document(), -1)).rejects.toThrow("permission denied");
    await expect(db.query("select * from public.workspaces")).rejects.toThrow(
      "permission denied",
    );
  });
  it("rejects stale revisions without losing an accepted change", async () => {
    expect(await save(document(), -1)).toBe(true);
    expect(await save(document(A, "duplicate create"), -1)).toBe(false);
    expect(await save(document(A, "accepted"), 0)).toBe(true);
    expect(await save(document(A, "stale"), 0)).toBe(false);
    expect(
      (
        await db.query(
          "select document->>'draft' as draft, revision from public.workspaces",
        )
      ).rows,
    ).toEqual([{ draft: "accepted", revision: 1 }]);
  });
  it("prevents bypassing the revision check with direct writes", async () => {
    await save(document(), -1);
    await expect(
      db.query("update public.workspaces set revision = 999"),
    ).rejects.toThrow("permission denied");
    await expect(
      db.query(
        "insert into public.workspaces(user_id, document) values ($1, $2)",
        [B, document(B)],
      ),
    ).rejects.toThrow("permission denied");
  });
  it("validates document shape and allows deleting one's own workspace", async () => {
    await expect(save({ id: A }, -1)).rejects.toThrow("valid_workspace");
    await expect(save(null, -1)).rejects.toThrow("Workspace owner mismatch");
    await save(document(), -1);
    expect(
      (await db.query("delete from public.workspaces returning user_id")).rows,
    ).toEqual([{ user_id: A }]);
  });
});
