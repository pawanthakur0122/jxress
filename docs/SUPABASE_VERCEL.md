# Supabase database and Vercel hosting

This deployment uses Supabase Auth and PostgreSQL directly from the browser with
per-user authorization. Vercel serves the static Vite app. MongoDB, Tiger Data,
Cognito, AWS credentials and Supermemory are not required for this mode.

## 1. Create the Supabase project

Create a project at https://supabase.com/dashboard. Keep the database password
private; the frontend does not use it.

In **SQL Editor**, run the contents of
[`supabase/migrations/202612110001_workspaces.sql`](../supabase/migrations/202612110001_workspaces.sql).
Run this initial migration once against the new project. It creates the workspace
table, row-level security, and the atomic revision-checked save function.

From the project's **Connect** dialog or **Settings → API Keys**, copy the project
URL and **publishable** key. The legacy `anon` key also works. Never use a secret
key or `service_role` key in frontend configuration.

## 2. Configure local development

Create `frontend/.env.local` with:

```dotenv
VITE_APP_MODE=supabase
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_YOUR_KEY
```

Remove any `VITE_APP_MODE=local` setting from `frontend/.env.development`, since
Vite gives mode-specific files precedence over `.env.local`. Alternatively, place
the Supabase values in `frontend/.env.development.local`. Restart `npm run dev`
after changing environment variables.

In Supabase **Authentication → Providers**, enable Email and email confirmation.
The app uses confirmation links and password-reset links, so retain Supabase's
default link-based email templates. In **Authentication → URL Configuration**:

- Set **Site URL** to your production Vercel URL once it exists.
- Allow `http://127.0.0.1:5173/login` and `http://127.0.0.1:5173/forgot?recovery=1` for development.
- Add the equivalent `/login` and `/forgot?recovery=1` URLs on your production domain.
- Add explicit preview URLs if testing authentication on Vercel previews.

The built-in Supabase email sender has restrictions; configure your own SMTP
provider before inviting general users. See the official
[email guide](https://supabase.com/docs/guides/auth/auth-smtp) and
[redirect configuration](https://supabase.com/docs/guides/auth/redirect-urls).

## 3. Deploy to Vercel

Import this repository at https://vercel.com/new and keep the **Root Directory**
at the repository root. The committed `vercel.json` sets:

| Setting | Value |
| --- | --- |
| Framework | Vite |
| Install command | `npm --prefix frontend ci` |
| Build command | `npm run build` |
| Output directory | `frontend/dist` |
| Node.js | 24.x |

Add these variables in Vercel **Settings → Environment Variables** for Production
and any Preview environment you use:

```dotenv
VITE_APP_MODE=supabase
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_YOUR_KEY
```

Deploy, then set the production URL and allowed redirects in Supabase. Environment
variables are compiled into the frontend; redeploy after changing them. SPA
rewrites allow direct navigation to `/app/map`, `/login`, and other app routes.

No Vercel API token is needed for Git-based deployments. A `VERCEL_TOKEN` is only
needed for automated CLI/CI deployments. No Supabase service-role key or database
connection password is needed to run this app.

## Storage and limits

- Each user has one workspace document containing sources, concepts, reviews,
  exams, captures, drafts and preferences. A review and its memory update save
  together. Raw imported files and audio are not uploaded; extracted source text is saved.
- RLS permits reading/deleting only the signed-in user's row. Writes go through
  `save_workspace`, which derives the owner from `auth.uid()` and checks the revision.
  Conflicts reload and retry up to four times instead of silently replacing an
  intervening save. Clients refresh on navigation or every minute; this is not Realtime.
- This initial document model suits small personal workspaces. Each save sends the
  full document; large workspaces should move to normalized tables before scaling.
- Supabase mode needs internet to load and save. There is no offline write queue.
  Local mode remains available with `VITE_APP_MODE=local`.
- Existing device data is not automatically copied to Supabase. Export it before
  switching; importing workspace backups is not implemented.
- Deleting a workspace leaves the authentication account. Project administrators
  can delete that account in Supabase; the database row is removed on user deletion.
- Enhanced evaluation and the Synapse course-upload pipeline require the separately
  running local AI server. This static Vercel configuration does not host that server;
  its manual notes workflow remains usable. See [course ingestion](COURSE_INGESTION.md).

Supabase has a [Free plan](https://supabase.com/pricing), including finite database
and transfer allowances and possible inactivity pauses. Vercel's
[Hobby plan](https://vercel.com/docs/plans/hobby) is for personal, non-commercial
use and has usage limits. Review current terms before deployment.

## Verify after deployment

1. Sign up, follow the confirmation email, and log in.
2. Add notes, confirm concepts, commit a review, and reload.
3. Sign in on another device and check that your saved material loads.
4. Sign in as a second user; their workspace should start empty.
5. Open `/app/map` directly and test a password reset link.

Local checks: `npm run typecheck`, `npm test`, `npm run test:supabase`,
`npm run test:product`, `npm run build`.
The Supabase SQL test uses embedded PostgreSQL to verify ownership, anonymous
access rejection, stale revision handling, validation and deletion without touching
a hosted project. The Supabase browser check uses intercepted HTTP responses to
exercise the real SDK, login, persistence, conflict retries, failed saves and
sign-out. Hosted authentication/email and Vercel deployment still need
verification with the newly created accounts.
