# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

GetQuoteFlow is a multi-tenant quotation SaaS for small contractors: Next.js App Router (TypeScript strict), Tailwind 4 + shadcn/ui, Supabase (Postgres, Auth, Storage), Zod + React Hook Form, @react-pdf/renderer, Resend, Stripe. The folder and package are still named `quoteflow`.

@AGENTS.md

## Commands

```bash
npx supabase start            # local Postgres/Auth/Storage/Mailpit (Docker); applies migrations
npm run dev                   # http://localhost:3000
npm run check                 # typecheck + lint + test; run before calling work done
npm run typecheck             # tsc --noEmit
npm run lint                  # eslint
npm test                      # vitest run (needs the local Supabase stack running)
npx vitest run tests/db/quotes.test.ts          # one file
npx vitest run tests/api/billing.test.ts -t "signature"   # tests matching a name
npm run smoke                 # HTTP walkthrough against a running dev server
npm run seed:demo             # demo workspace in the local database (prints the login)
npm run build                 # also regenerates .next/types after adding or removing routes
```

- Tests in `tests/db` and `tests/api` talk to the local database and refuse a non-local Supabase URL. Files run one at a time (`fileParallelism: false`).
- `tests/setup-env.ts` loads `.env.local`; `server-only` is stubbed for Node.
- Local sign-up and reset emails land in Mailpit at http://127.0.0.1:54324.
- New schema goes in a new file in `supabase/migrations/`; apply locally with `npx supabase migration up`. `src/lib/database.types.ts` holds the generated types.

## Architecture

**The database is the authority.** Totals, quote numbering, status transitions, the audit log and plan limits are enforced by Postgres triggers and functions in `supabase/migrations/`, not by application code. Application code calls RPCs (for example `save_quotation`, `apply_subscription_event`) and reads the result.

- **Tenancy.** Every tenant table has RLS; access derives only from an active row in `memberships`. Never accept an organization id or role from the client. Grants are default-deny and the anonymous role reads nothing.
- **Two Supabase clients.** `src/lib/supabase/server.ts` is the per-request client that runs as the signed-in user under RLS. `src/lib/supabase/admin.ts` uses the service-role key and is only for paths with no user session: the public quote page, the cron job and webhooks.
- **Layering.** `src/lib/domain` holds pure rules with no I/O (money, statuses, plans, tokens). `src/lib/services` is data access. Server Actions live beside their routes in `actions.ts`, validate with the Zod schemas in `src/lib/validation`, and return `ActionResult` from `src/lib/action-result.ts`.
- **Money.** `src/lib/domain/money.ts` (decimal.js) mirrors the database arithmetic for the live preview only. `tests/fixtures-quotes.ts` is shared by unit and database tests to prove both agree; change them together.
- **Quote lifecycle.** `draft → sent → viewed → accepted | rejected | expired`. Content is frozen once sent. Every change appends to an event log.
- **Public quote links.** `/q/<token>`, where the token is an HMAC of the quote id using `QUOTE_TOKEN_SECRET`; only its SHA-256 hash is stored. The page renders from an allow-listed document (`src/lib/domain/quote-document.ts`) that excludes internal notes and ids, and is rate limited. Rotating the secret breaks every sent link.
- **Routing.** Middleware is `src/proxy.ts`; its matcher skips `q/`, `api/cron` and `api/webhooks`, which authenticate themselves. `cacheComponents` is on, and Next keeps visited pages mounted but hidden, so DOM queries in browser tests must filter to visible elements.
- **Auth emails.** Links land on `src/app/auth/confirm/route.ts`, which accepts either a token hash (our templates in `supabase/templates/`) or a PKCE code (Supabase default templates, used on the hosted free tier).
- **Emails and reminders.** Queued in `follow_ups` and sent by `/api/cron/follow-ups` (bearer `CRON_SECRET`; atomic claim, backoff, provider idempotency key). Without `RESEND_API_KEY` and `EMAIL_FROM` nothing is sent and the UI says to share the link.
- **Billing.** `src/lib/billing/stripe.ts` calls Stripe's REST API with `fetch` (no SDK, no publishable key) for hosted Checkout and the customer portal. Plan state changes only in `handleStripeWebhook` after signature verification; returning from Checkout changes nothing. Billing is off (503 / "Paid plans are not available yet") unless every `STRIPE_*` variable is set. A workspace that never subscribed gets Professional limits ("early access"); a lapsed one gets Starter limits.
- **Environment.** Read variables through `src/lib/env.ts`, not `process.env` directly. `.env.example` documents each one.

## Rules carried over from the build plan

- Do not fake integration results: no simulated payment or subscription states, and no claiming a feature works unless it was run and tested.
- Keep `README.md`, `.env.example` and `docs/implementation-progress.md` in step with behaviour changes. `docs/deployment.md` covers hosting.
- Out of scope: native apps, accounting, an AI chatbot, an integrations marketplace.

## Hosting

Production runs on Vercel (project `getquoteflow`, deployed with `vercel deploy --prod`; GitHub auto-deploy is not connected) against a hosted Supabase project. The repo's `supabase/config.jsonc` describes the local stack; do not `supabase config push` it to the hosted project as-is.
