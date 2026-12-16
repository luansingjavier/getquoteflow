# Implementation progress

Source plan: `GetQuoteFlow_Claude_Code_Build_Plan.pdf`. Branch: `build/mvp`. Last updated 2026-12-15.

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
| 9 | Billing (Stripe; replaced the Paddle boundary on 2026-12-16) | Boundary done and tested; **disabled** until keys are set, never run against Stripe | `tests/api/billing` |
| 10 | Security, QA, deployment docs | Done | this file, README, `docs/deployment.md` |

Final check run: 252 tests in 15 files pass; `tsc --noEmit` clean; ESLint clean; `next build` succeeds; `npm run smoke` passes all checks; desktop and 390px mobile screenshots of every main screen reviewed (no console errors, no horizontal overflow).

## Not verified / not done

- **Real email delivery.** No Resend credentials were available. The transport is a thin wrapper tested only through a fake.
- **Real Stripe checkout, portal and live webhook payloads.** No Stripe keys were available. Parsing follows Stripe's documented subscription object (period end read from either the subscription or its first item) but has not seen a real event.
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
8. **Never subscribed = "early access" with Professional limits, never shown as paid. A lapsed (cancelled/paused) subscription falls back to Starter limits,** so cancelling can never grant more than was paid for. — The plan forbids faking payment state and requires billing to stay off without credentials, but the app must still be usable. — You must decide how early access ends before charging.
9. **Plan limits:** Starter 1 user / 20 quotes per month / no reminders; Professional 3 users; Business 10 users; prices $19/$49/$99 from the plan. — "20 quotes" interpreted as per calendar month (UTC). — Easy to change in `plans.ts` and the SQL plan functions (both must match).
10. **Expiry is by UTC date;** a quote is valid through its expiry date. — No per-organization time zone in the MVP. — A quote can expire up to a day early/late relative to local midnight.
11. **Scheduled job runs daily by default** (Vercel Hobby limit), every 15 minutes recommended. — Works on a free plan. — On daily schedule a failed email retries the next day.
12. **Reminders:** default 3 and 7 days after sending, configurable (max 5). Up to 3 attempts per email with backoff, then marked failed and shown on the quote.
13. **Rate limits (Postgres-backed):** view 60/min per IP; PDF 20/min per IP; respond 10 per 10 min per IP and 8/hour per quote. Fails closed. — No extra infrastructure. — Shared office IPs could hit the view limit; limits live in the route files.
14. **Email confirmation links use `token_hash` to `/auth/confirm`** with custom templates. — Works across devices/browsers, unlike PKCE links. — The two templates must be pasted into hosted Supabase.
15. **Logos:** PNG/JPEG/WebP only (checked by file content), ≤512 KB, public bucket, stored under the organization's folder; SVG refused. — SVG can carry scripts. 
16. **Dashboard:** "quoted value" = everything sent (not drafts); conversion = accepted ÷ (accepted + rejected + expired); amounts only in the workspace's current currency, others counted separately; chart = last 6 calendar months by creation date regardless of the period filter. — Plan asks for the metrics without definitions.
17. **Stripe Checkout sessions are created on the server and carry the workspace id in the subscription metadata;** the webhook trusts that id because only the secret key can write it. A subscription whose first payment never completed (`incomplete`, `incomplete_expired`) is recorded but never applied, so an abandoned checkout cannot end early access. An event ending an older subscription cannot switch off a newer live one. — Replaces the Paddle design (browser-set custom data plus a signature). — Anyone with access to the Stripe dashboard can edit metadata and so move a subscription between workspaces.
18. **Billing webhook returns 200 for verified events it cannot apply** (unknown price, no workspace) and logs them. — Avoids endless provider retries. — Needs log monitoring to notice a misconfigured price id.
19. **Deleting customers:** only when they have no quotes; otherwise archive. Sent quotes cannot be deleted. — Preserves history.
20. **A gap found by tests and fixed:** a workspace could set its logo path to another workspace's file; now blocked by a database constraint (migration `…000800`).
21. **No CSP header yet.** — Next.js inline scripts need a nonce-based policy, which has not been built or validated. (Stripe Checkout is a redirect, so it adds no script to allow.) — Reduced defence in depth against XSS; React escaping and the absence of `dangerouslySetInnerHTML` remain the primary protection.

22. **Unticking "Email it to the customer" when sending also means no automatic reminders for that quote.** — A user told "no email was sent" should not have the app email their customer three days later. — Users who share links by hand get no reminders; they can be re-enabled per quote only by sending with email.
23. **A reminder more than two days overdue is cancelled, not sent,** and nothing is sent for a quote past its valid-until date. — Prevents a burst of stale reminders after an outage or when email is first configured.
24. **Client IP for rate limiting** comes from the platform header (Vercel) or the last `X-Forwarded-For` hop, never the first. — The first hop is client-controlled. — Assumes exactly one trusted proxy; behind two proxies all clients would share a bucket (see deployment guide).

25. **Signed-in pages wait for their data before appearing,** rather than showing a placeholder on every click. — A per-page placeholder made every navigation flash grey for a quarter of a second, even on revisits. — On a slow connection a click shows only a small spinner on the sidebar link until the page is ready; Next.js "instant navigation" validation is set to opt-in.

## Final review

One independent whole-branch review was run. No critical findings. Fixed, each with a test that failed first (`tests/db/review-fixes.test.ts`, `tests/unit/client-ip.test.ts`):

- An owner could re-activate a removed member by a direct update, bypassing the seat limit and the one-workspace rule → blocked in the database; one active membership per user is now a unique index.
- Quote numbers above 9999 were truncated and a rewound counter could block quote creation → numbers are padded not truncated, and used numbers are skipped.
- Reminders were scheduled even when the sender chose not to email → rulings 22–23.
- Rate limits trusted the client-controlled first `X-Forwarded-For` hop → ruling 24.
- A cancelled subscriber got Professional limits → ruling 8.

Known and deferred (minor):

- A member can move their own workspace's quote to sent/accepted through the Data API directly, skipping the send checks and reminders (own tenant only; audit log records it).
- Quote form: an invalid value left in a hidden discount field can block submit without a visible message.
- "Mark accepted" by the team shows the customer "Recorded for Recorded by team".
- The scheduled job processes up to 50 emails sequentially; a very large backlog could exceed the 60 s limit and burn retry attempts.
- Billing: Stripe event times have one-second resolution, so two events for the same subscription in the same second are applied in arrival order.
- Saving quote settings from a stale page can rewind the quote counter (harmless now: used numbers are skipped).

Open product questions the review raised (not changed): adding a teammate by email reveals whether that email has an account, and adds them without their consent; opening the customer link by an email scanner counts as "viewed"; quotes can be created for archived customers; deleting drafts frees monthly quota on Starter; editing a customer changes what already-sent quotes display.

## Changelog

- `ffd4d64` Phase 1 foundation
- Phases 2–3: schema, auth, tenancy, RLS, isolation tests
- Quotes backend: services, PDF, email, public links, follow-ups
- `4985b14` Phases 4–7: customers UI, quote builder, public page, cron, smoke test
- `b17ef99` Phases 8–9: dashboard, settings, team, logo upload, billing boundary (Paddle at the time), error pages, headers
- Phase 10: per-page loading boundaries, demo seed, docs
- Review fixes: migration `…000900`, client IP handling, plan fallback
- Billing moved from Paddle to Stripe: hosted Checkout, customer portal, signed webhook, migration `20261216000100`
- 2026-12-17: Deployed to Vercel (project `getquoteflow`, https://getquoteflow-eight.vercel.app) with a hosted Supabase project (`getquoteflow`, US East, migrations applied, RLS on all 12 tables). Sign-up and password-reset now pass a redirect to `/auth/confirm` so Supabase's default email templates work on the free tier. Not yet set on the host: service-role key, Stripe keys and webhook, Resend. Not yet tested on the host: sign-up email round trip, sending quotes, billing.
