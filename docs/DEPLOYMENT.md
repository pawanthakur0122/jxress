# Zero-cost deployment guidance

For the authenticated **Supabase + Vercel** deployment, use
[this setup guide](SUPABASE_VERCEL.md). The guidance below covers the standalone
device application and alternative static hosts.

No deployment or infrastructure provisioning was performed. Device mode is a static
application: there is no paid database, account service, hosted transcription or AI requirement.

## Local production preview

```bash
npm run build
npm run preview
```

This uses your existing computer and the production service worker. `localhost` and
`127.0.0.1` support secure-context browser APIs; public deployments need HTTPS. Browser
storage belongs to each exact origin, so changing a hostname or port opens a different
local workspace. A deployed site does not automatically contain your development data.

## Cloudflare Pages Free

Publish `frontend/dist`, or connect the repository with build command
`npm --prefix frontend ci && npm run build`, output directory `frontend/dist`,
Node 22.12+ and `VITE_APP_MODE=local`. Do not configure Functions, R2, AI bindings or
paid workers for the device build. Configure the host manually; this repository does
not create accounts, provide billing details or run a deploy command automatically.

The official [Pages limits](https://developers.cloudflare.com/pages/platform/limits/)
currently list 500 builds/month and 20,000 files for Free, with a 25 MiB per-asset limit.
Verify these limits when deploying. Pages has a documented
[SPA fallback](https://developers.cloudflare.com/pages/configuration/serving-pages/)
when a top-level 404 page is absent; preserve that behavior for `/app/*` routes.

## Netlify static Free plan

A second candidate is Netlify's static Free plan. Upload `frontend/dist` and use the
included `_redirects` file to rewrite SPA routes to `index.html`. Credit-based plans
have finite allowances, so verify the current [Free-plan terms and limits](https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/credit-based-pricing-plans/)
before choosing it. Do not activate paid top-ups, paid add-ons or functions. The
fundamental device workflows require only static files.

## Security and configuration

The default build has no AI keys. Do not put secrets in `VITE_` environment variables.
The loopback intelligence adapter is a developer enhancement, not a public API with
multi-user authorization. Deploying that adapter publicly requires real server-side
authentication, user-scoped request accounting and consent. Static device mode is
fully usable without it.

The inherited AWS Serverless configuration can provision billable resources and is
outside this zero-cost deployment path. Keep it as an explicit, manually reviewed
cloud option. MongoDB/TimescaleDB schemas and migrations apply only to that path.
