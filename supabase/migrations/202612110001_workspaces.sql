-- Run in the new project's Supabase SQL Editor, or with `supabase db push`.
begin;

create table public.workspaces (
  user_id uuid primary key references auth.users(id) on delete cascade,
  document jsonb not null,
  revision bigint not null default 0 check (revision >= 0),
  updated_at timestamptz not null default now(),
  constraint valid_workspace check (
    jsonb_typeof(document) = 'object'
    and document ?& array['id', 'version', 'courses', 'concepts', 'reviews', 'sources', 'preferences']
    and document->>'id' = user_id::text
    and document->>'version' = '1'
  )
);

alter table public.workspaces enable row level security;
revoke all on public.workspaces from anon;
revoke all on public.workspaces from authenticated;
grant select, delete on public.workspaces to authenticated;

create policy "Read own workspace" on public.workspaces
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Delete own workspace" on public.workspaces
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Only this function may write. Ownership comes from the verified JWT, never a client ID.
-- Keeping writes here prevents callers from skipping the revision check.
create function public.save_workspace(p_document jsonb, p_expected_revision bigint)
returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  changed bigint;
begin
  if owner_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_document is null or p_document->>'id' is distinct from owner_id::text then
    raise exception 'Workspace owner mismatch' using errcode = '42501';
  end if;
  if p_expected_revision = -1 then
    insert into public.workspaces(user_id, document)
    values (owner_id, p_document) on conflict (user_id) do nothing;
  else
    update public.workspaces
      set document = p_document, revision = revision + 1, updated_at = now()
      where user_id = owner_id and revision = p_expected_revision;
  end if;
  get diagnostics changed = row_count;
  return changed = 1;
end;
$$;

revoke all on function public.save_workspace(jsonb, bigint) from public, anon;
grant execute on function public.save_workspace(jsonb, bigint) to authenticated;

commit;
