# GetQuoteFlow

Quotation software for small contractors: create a quote, send it as a link and PDF, let the customer accept or decline online, follow up automatically, and track quote value and conversion.

Multi-tenant SaaS built with Next.js (App Router, TypeScript strict), Tailwind + shadcn/ui, Supabase (Postgres, Auth, Storage), Zod, React Hook Form, Recharts, @react-pdf/renderer, Resend and Stripe.

**Status:** MVP feature-complete and tested locally. Email sending and billing are implemented behind integration boundaries and are **off until you add credentials**; neither has been exercised against the real provider. See [docs/implementation-progress.md](docs/implementation-progress.md) for exactly what is and is not verified.

## Quick start (local)

Requirements: Node 20.9+, Docker (for the local Supabase stack).

```bash
npm install
npx supabase start          # local Postgres, Auth, Storage, mail catcher; applies migrations
cp .env.example .env.local  # then fill in the values printed by `npx supabase status`
npm run dev                 # http://localhost:3000
npm run seed:demo           # optional: demo workspace + sample quotes (prints the login)
```

Sign-up confirmation emails are caught locally by Mailpit at http://127.0.0.1:54324.

The app has a **Help** page (sidebar) with a two-minute video tutorial and written steps. The video is `public/tutorial/quoteflow-tutorial.mp4`.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` / `build` / `start` | Develop, build, serve |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint |
| `npm test` | Vitest: unit, database (RLS/workflows) and service integration tests. Needs the local Supabase stack. |
| `npm run check` | typecheck + lint + test |
| `npm run smoke` | End-to-end HTTP walkthrough against a running dev server |
| `npm run seed:demo` | Demo data in the local database |
| `npm run record:tutorial` | Re-records the Help page video from the demo workspace (needs Google Chrome; run `seed:demo` first) |

Database tests and scripts refuse to run against a non-local Supabase URL.

## Environment variables

Documented in [.env.example](.env.example).

| Variable | Required | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_APP_URL` | yes | Public base URL; used in customer links and emails |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | yes | Supabase project (browser-safe) |
| `SUPABASE_SERVICE_ROLE_KEY` | yes | Server only. Used for the public quote page, scheduled job and webhooks. Never exposed to the browser. |
| `QUOTE_TOKEN_SECRET` | yes | ≥32 random chars. Derives customer link tokens. **Rotating it invalidates every sent link.** |
| `CRON_SECRET` | for reminders | Bearer secret for `/api/cron/follow-ups` |
| `RESEND_API_KEY`, `EMAIL_FROM` | for email | Without them no email is sent; quotes are shared by link |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_*` | for billing | Without all of them billing is disabled and the webhook returns 503 |
| `TEST_DATABASE_URL` | tests | Defaults to the local stack |

## How it works

- **Tenancy and security.** Every tenant table has Row Level Security; access comes only from an active row in `memberships`. Client-supplied organization ids and roles are never trusted. Grants are default-deny; the anonymous role can read nothing.
- **Totals.** Computed by Postgres triggers with `numeric` arithmetic; the server is authoritative. `src/lib/domain/money.ts` mirrors the rules for the live preview and shared fixtures assert both agree.
- **Quote lifecycle.** `draft → sent → viewed → accepted | rejected | expired`, enforced in the database. Content is frozen once sent. Every change is written to an append-only event log.
- **Customer links.** `/q/<token>`; the token is an HMAC of the quote id (256 bits). Only its SHA-256 hash is stored. The public page is rendered from an allow-listed document that excludes internal notes and ids, and is rate limited.
- **Emails and reminders.** Queued in `follow_ups` and sent by `/api/cron/follow-ups` (atomic claim, retries with backoff, provider idempotency key), so a reminder is never sent twice and none is sent after a response or expiry.
- **Billing.** Plan state changes only from a Stripe webhook with a verified signature. A workspace that has never subscribed is in clearly labelled "early access"; nothing in the app fakes a paid state.

## Project layout

```
src/app            routes: (auth), (app) dashboard/quotes/customers/settings, q/[token], api
src/lib/domain     pure business rules (money, statuses, plans, tokens)
src/lib/services   data access used by Server Actions and routes
src/lib/billing    Stripe boundary        src/lib/email, src/lib/pdf
supabase/migrations  schema, triggers, RLS, workflows
tests/unit, tests/db, tests/api   scripts/smoke.mjs
```

## Deploying

See [docs/deployment.md](docs/deployment.md) for Supabase, Vercel, email, scheduled job, billing, backups, monitoring and the production checklist.
