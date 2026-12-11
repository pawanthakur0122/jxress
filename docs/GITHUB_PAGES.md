# GitHub Pages frontend and separate Gemini backend

The deployment files are ready locally. Publishing requires signing in to your
GitHub and backend hosting accounts. No account or hosted resource is created by
installing or building this repository.

## 1. Publish the frontend

Push the deployment changes to `main`, then open:

https://github.com/pawanthakur0122/jxress/settings/pages

Select **GitHub Actions** under **Build and deployment → Source**. Run
**Deploy ReCall to GitHub Pages** in the repository's Actions tab if needed.
The workflow builds only the frontend and publishes `frontend/dist`.

The expected site URL is **https://pawanthakur0122.github.io/jxress/**.
Until a successful Pages deployment completes, this URL is not a verified live site.

With no repository variables, the workflow deploys device mode. Notes, maps,
manual capture and local review work in that browser. AI requires step 2;
hosted AI uses authenticated Supabase accounts, not device identities.

## 2. Deploy the AI server

The repository includes `backend/Dockerfile` and a `render.yaml` Blueprint.
In [Render](https://dashboard.render.com), sign in and select **New → Blueprint**,
connect `pawanthakur0122/jxress`, and use `render.yaml` from `main`.
It describes one free web service, `recall-ai`; no database is provisioned.
You can also run the Dockerfile on another container host.

Enter these server environment variables in the hosting dashboard. Reuse your
existing Gemini project and Supabase project configuration:

| Variable | Value |
| --- | --- |
| `GEMINI_API_KEY` | Existing Gemini API key; server only |
| `GEMINI_MODEL` | Your working Gemini text model |
| `GEMINI_LIVE_MODEL` | Your working Gemini Live model |
| `GEMINI_FREE_TIER_ACK` | `true` after the same project/billing verification used locally |
| `SUPABASE_URL` | Your Supabase project URL |
| `SUPABASE_PUBLISHABLE_KEY` | Its public publishable key |

The Blueprint configures `AI_HOST=0.0.0.0`, `AI_REQUIRE_AUTH=true`,
`AI_PROVIDER=gemini`, and `APP_ORIGINS=https://pawanthakur0122.github.io`.
`APP_ORIGINS` takes exact origins separated by commas, without paths/trailing
slashes. Update it if you add a custom frontend domain. The server binds to the
hosting provider's `PORT` and has a public `/health` endpoint.

After deployment, open `https://YOUR-SERVICE.onrender.com/health` and check for
`{"status":"ok"}`. Copy your actual service origin for step 3; the example
hostname is not a provisioned service.

Render's free service sleeps after inactivity and can take about a minute to wake.
Open `/health` first and retry if a cold start outlasts the app's request timeout.
AI limits and course-processing jobs are held in process memory and reset on
restart/sleep; saved workspace data stays in Supabase. This setup is suitable for
a personal/demo deployment, rather than durable background processing or enforced
billing quotas. See [Render's free service limits](https://render.com/docs/free).

## 3. Connect Pages to Supabase and the AI server

In GitHub, open **Settings → Secrets and variables → Actions → Variables**.
Add these **repository variables**:

| Variable | Value |
| --- | --- |
| `VITE_APP_MODE` | `supabase` |
| `VITE_SUPABASE_URL` | Your Supabase project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Its publishable key |
| `VITE_AI_API_BASE_URL` | Your deployed AI server's HTTPS origin, with no `/api/v1` suffix |

These frontend values are public. Never add a Gemini API key or Supabase
service-role key to a `VITE_` variable. The workflow derives `VITE_BASE_PATH`
from GitHub Pages metadata, so project sites and custom domains use the right base.

In Supabase **Authentication → URL Configuration**, set the Site URL to
`https://pawanthakur0122.github.io/jxress/` and allow these redirect URLs:

- `https://pawanthakur0122.github.io/jxress/login`
- `https://pawanthakur0122.github.io/jxress/forgot?recovery=1`

The workspace migration must already be applied to that Supabase project; see
[Supabase setup](SUPABASE_VERCEL.md). Re-run the Pages workflow after changing
repository variables because Vite embeds them at build time.

## Verify

Open the deployed site, sign in, import notes and save/reload a review. Open a
direct link such as `/jxress/app/map` in a new tab. Check signup confirmation and
password reset links, then Ask AI and Voice Studio through the hosted backend.

`npm --prefix frontend run test:pages` checks a production build under `/jxress/`
using a static server that returns the actual `404.html` for deep links. It checks
assets, route/query/fragment restoration, navigation, worklet paths, PWA scope and
offline reload without contacting real cloud services. Existing product/Supabase
tests cover the default root deployment. Hosted email, Gemini quotas and service
availability still need checking after the account setup above.
