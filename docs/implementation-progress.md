# Implementation progress

Source plan: `QuoteFlow_Claude_Code_Build_Plan.pdf`. Branch: `build/mvp`. Last updated 2026-12-15.

"Tested" below means an automated test or the smoke script ran and passed in this build, against the **local** Supabase stack. Nothing has been deployed or run against hosted services.

## Phases

| # | Phase | State | Evidence |
| --- | --- | --- | --- |
| 1 | Foundation (Next.js, TS strict, Tailwind, shadcn/ui, tooling) | Done, tested | typecheck, lint, build |
| 2 | Database and auth (schema, sign-up, email confirmation, reset) | Done, tested | `tests/db`, smoke: sign-up → confirm → onboarding |
| 3 | Multi-tenancy and RLS | Done, tested | `tests/db/tenancy` (43 isolation tests; verified they fail when RLS is disabled) |
| 4 | Customers | Done, tested | `tests/api/services`, smoke |
| 5 | Quotations, calculations, PDF | Done, tested | `tests/unit/money`, `tests/db/quotes`, `tests/unit/quote-pdf`, smoke |
| 6 | Public quote approval | Done, tested | `tests/db/public-quote`, `tests/api/services`, smoke |
| 7 | Email and scheduled reminders | Done; tested with a fake transport only | `tests/db/follow-ups`, `tests/api/services`, `tests/unit/email-templates`, smoke (cron auth) |
| 8 | Dashboard analytics | Done, tested | `tests/db/dashboard` reconciles every figure with fixtures |
| 9 | Billing (Paddle) | Boundary done and tested; **disabled**, never run against Paddle | `tests/api/billing` |
| 10 | Security, QA, deployment docs | Done | this file, README, `docs/deployment.md` |

Final check run: 227 tests in 13 files pass; `tsc --noEmit` clean; ESLint clean; `next build` succeeds; `npm run smoke` passes all checks; desktop and 390px mobile screenshots of every main screen reviewed (no console errors, no horizontal overflow).

## Not verified / not done

- **Real email delivery.** No Resend credentials were available. The transport is a thin wrapper tested only through a fake.
- **Real Paddle checkout, portal and live webhook payloads.** No credentials or merchant approval. Parsing follows Paddle Billing's documented webhook shape but has not seen a real event.
- **Hosted deployment.** No Supabase project, Vercel project or domain was created.
- **Interactive browser testing** was limited to login plus screenshots. Forms (quote builder, send dialog, accept/decline buttons, logo upload, team) are covered at the service/database level and by HTTP smoke checks, not by clicking through them in a browser. There are no browser end-to-end tests.
- **Accessibility**: semantic markup, labels, focus styles, skip link and a table alternative for the chart are in place; no screen-reader or automated axe audit was run.
- No Content-Security-Policy header (other security headers are set).
- No error tracking/monitoring wired up; no privacy policy or terms pages.
- Out of scope per the plan and not built: native apps, accounting, AI chatbot, integrations marketplace, online payment of quotes.

## Decisions (rulings)

Each: what was decided — why — cost if wrong.

1. **New project in `quoteflow/`, branch `build/mvp`.** No existing repo was found. — Low.
2. **Next.js 16 / React 19 / Tailwind 4 / shadcn "base-nova" (Base UI) / Zod 4**, i.e. current versions from the scaffolders, with Cache Components on. — The plan names the stack, not versions. — Some APIs differ from older tutorials (`src/proxy.ts` instead of middleware; pages wrap data in `<Suspense>`).
3. **The database is the authority** for totals, quote numbers, status transitions, freezing sent quotes, plan limits and audit events (triggers and functions), mirrored in TypeScript only for preview. — Satisfies "server-authoritative, decimal-safe" even if a client bypasses the app. — More logic in SQL to maintain.
4. **Rounding:** each line rounded to cents; quote discount applied to the subtotal; tax computed per line rate and scaled by the discount, rounded once. — The plan does not specify. — Totals could differ by a cent from another convention; change in one SQL function and `money.ts`.
5. **One workspace per user; teammates are added by email and must already have an account.** No invitation emails. — Keeps the MVP small and avoids an unauthenticated invite flow. — Less convenient onboarding of teammates.
6. **Roles:** owner (everything, team, billing), admin (settings), member (customers and quotes). Members may mark a sent quote accepted/rejected manually. — Plan lists roles without a matrix. — Adjust RLS policies if you want it stricter.
7. **Customer link token = HMAC-SHA256(`QUOTE_TOKEN_SECRET`, quote id); only its SHA-256 is stored.** — Lets the app show "copy link" at any time without storing a usable token. — Rotating the secret invalidates all links; adds one required env var.
8. **No subscription = "early access" with Professional limits, never shown as paid.** — The plan forbids faking payment state and requires billing to stay off without credentials, but the app must still be usable. — You must decide how early access ends before charging.
9. **Plan limits:** Starter 1 user / 20 quotes per month / no reminders; Professional 3 users; Business 10 users; prices $19/$49/$99 from the plan. — "20 quotes" interpreted as per calendar month (UTC). — Easy to change in `plans.ts` and the SQL plan functions (both must match).
10. **Expiry is by UTC date;** a quote is valid through its expiry date. — No per-organization time zone in the MVP. — A quote can expire up to a day early/late relative to local midnight.
11. **Scheduled job runs daily by default** (Vercel Hobby limit), every 15 minutes recommended. — Works on a free plan. — On daily schedule a failed email retries the next day.
12. **Reminders:** default 3 and 7 days after sending, configurable (max 5). Up to 3 attempts per email with backoff, then marked failed and shown on the quote.
13. **Rate limits (Postgres-backed):** view 60/min per IP; PDF 20/min per IP; respond 10 per 10 min per IP and 8/hour per quote. Fails closed. — No extra infrastructure. — Shared office IPs could hit the view limit; limits live in the route files.
14. **Email confirmation links use `token_hash` to `/auth/confirm`** with custom templates. — Works across devices/browsers, unlike PKCE links. — The two templates must be pasted into hosted Supabase.
15. **Logos:** PNG/JPEG/WebP only (checked by file content), ≤512 KB, public bucket, stored under the organization's folder; SVG refused. — SVG can carry scripts. 
16. **Dashboard:** "quoted value" = everything sent (not drafts); conversion = accepted ÷ (accepted + rejected + expired); amounts only in the workspace's current currency, others counted separately; chart = last 6 calendar months by creation date regardless of the period filter. — Plan asks for the metrics without definitions.
17. **Paddle checkout carries a server-signed workspace reference;** the webhook ignores checkouts without a valid one. — Custom data is set in the browser and could otherwise name any workspace. — None known.
18. **Billing webhook returns 200 for verified events it cannot apply** (unknown price, no workspace) and logs them. — Avoids endless provider retries. — Needs log monitoring to notice a misconfigured price id.
19. **Deleting customers:** only when they have no quotes; otherwise archive. Sent quotes cannot be deleted. — Preserves history.
20. **A gap found by tests and fixed:** a workspace could set its logo path to another workspace's file; now blocked by a database constraint (migration `…000800`).
21. **No CSP header yet.** — Next.js inline scripts and the Paddle overlay need a nonce-based policy that could not be validated without Paddle. — Reduced defence in depth against XSS; React escaping and the absence of `dangerouslySetInnerHTML` remain the primary protection.

## Changelog

- `ffd4d64` Phase 1 foundation
- Phases 2–3: schema, auth, tenancy, RLS, isolation tests
- Quotes backend: services, PDF, email, public links, follow-ups
- `4985b14` Phases 4–7: customers UI, quote builder, public page, cron, smoke test
- `b17ef99` Phases 8–9: dashboard, settings, team, logo upload, Paddle boundary, error pages, headers
- Phase 10: per-page loading boundaries, demo seed, docs
