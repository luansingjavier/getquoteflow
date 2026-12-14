# Deployment guide

Nothing here has been run for you: no hosted project, domain, or provider account was created during the build. Follow the steps in order.

## 1. Supabase (database, auth, storage)

1. Create a project. Note the project URL, publishable key and service-role (secret) key.
2. Apply the schema: `npx supabase link --project-ref <ref>` then `npx supabase db push`.
3. Auth → URL configuration: set **Site URL** to your production URL and add `https://<domain>/**` to redirect URLs.
4. Auth → Email templates: paste `supabase/templates/confirmation.html` and `recovery.html`. They link to `/auth/confirm?token_hash=…`; the default templates will not work with this app.
5. Auth → SMTP: configure a custom SMTP sender (Resend SMTP works). The built-in sender is rate limited and for testing only.
6. Keep "Confirm email" enabled and minimum password length at 8 or more.
7. Storage: the `logos` bucket and its policies are created by the migrations. Confirm it exists and is public.
8. Run the security advisor in the Supabase dashboard and resolve anything it reports.

## 2. Vercel (app)

1. Import the repository. Framework preset: Next.js.
2. Set every variable from `.env.example` for Production (and Preview if used). Generate secrets with `openssl rand -base64 48`.
   - `NEXT_PUBLIC_APP_URL` must be the final public URL, without a trailing slash.
   - `QUOTE_TOKEN_SECRET` must never change after quotes are sent (all customer links would stop working).
   - `SUPABASE_SERVICE_ROLE_KEY` is server-only; never prefix it with `NEXT_PUBLIC_`.
3. Deploy, then run through "Production checklist" below.

**If you host anywhere other than Vercel:** rate limiting identifies clients by `x-real-ip`, or failing that the last `X-Forwarded-For` entry. Put exactly one reverse proxy in front of the app and make it set one of these; with none, all visitors share one rate-limit bucket.

## 3. Scheduled job (reminders, expiry)

`vercel.json` schedules `/api/cron/follow-ups` once a day at 13:00 UTC, which fits the Vercel Hobby limit. Vercel sends `Authorization: Bearer $CRON_SECRET` automatically when `CRON_SECRET` is set.

- On a paid Vercel plan, change the schedule to `*/15 * * * *` so emails that failed are retried promptly and reminders go out closer to their due time.
- Any external scheduler works too: `curl -H "Authorization: Bearer $CRON_SECRET" https://<domain>/api/cron/follow-ups`.
- The job is safe to run at any frequency and to overlap. It returns JSON counts; a non-200 response means something failed and is worth alerting on.
- Quote expiry uses UTC dates. A quote is valid through its "valid until" date (UTC) and is marked expired by the next job run; the customer page refuses expired quotes immediately regardless of the job.

## 4. Email (Resend)

1. Verify your sending domain in Resend (SPF, DKIM; add DMARC).
2. Set `RESEND_API_KEY` and `EMAIL_FROM` (an address on the verified domain).
3. Send a real quote to yourself and check the email, the link and the PDF attachment. **This path has only been tested with a fake transport**, so treat the first real send as a test.

Until these are set the app sends nothing and tells the user to share the link instead.

## 5. Billing (Paddle)

Billing stays disabled until **all** Paddle variables are set. Do this only after Paddle has approved your account and domain.

1. In Paddle (sandbox first): create three monthly prices and set `PADDLE_PRICE_STARTER`, `PADDLE_PRICE_PROFESSIONAL`, `PADDLE_PRICE_BUSINESS`.
2. Create a client-side token → `NEXT_PUBLIC_PADDLE_CLIENT_TOKEN`; an API key → `PADDLE_API_KEY`.
3. Add a notification destination `https://<domain>/api/webhooks/paddle` subscribed to all `subscription.*` events; put its secret in `PADDLE_WEBHOOK_SECRET`.
4. Set `PADDLE_ENVIRONMENT=sandbox`, deploy, and test with Paddle's test cards: subscribe, upgrade, fail a payment, cancel. After each, check Settings → Plan and billing and the `subscriptions` and `billing_events` tables.
5. Only then switch to production keys and `PADDLE_ENVIRONMENT=production`.

What is verified: signature checking, replay window, idempotent and out-of-order event handling, and that a checkout cannot be attached to another workspace (automated tests). **Not verified: the hosted checkout overlay and customer portal against real Paddle**, and the exact event payloads Paddle sends for your account. Prices ($19/$49/$99) are the plan's provisional test prices.

Plan limits are enforced in the database: Starter 1 user and 20 quotes/month, no reminders; Professional 3 users; Business 10 users. A workspace that has never subscribed gets Professional limits ("early access"); one whose subscription lapsed gets Starter limits. Decide before launch whether early access should end, and how.

## 6. Backups and recovery

- Enable Point-in-Time Recovery (or at least daily backups) on the Supabase project and do one test restore into a scratch project before launch.
- Logos live in Supabase Storage, which database backups do not include. They are re-uploadable, so loss is low impact.
- Keep `QUOTE_TOKEN_SECRET` in a password manager. Losing it breaks every customer link.
- Deleting an organization cascades to all of its data. There is no in-app way to do this; it is a manual, deliberate operation.

## 7. Monitoring

Not set up. Recommended minimum:

- Error tracking (e.g. Sentry) for the Next.js app.
- An alert when `/api/cron/follow-ups` returns non-200 or has not run in 26 hours.
- A periodic query for stuck work: `select count(*) from follow_ups where status = 'failed'` and for `billing_events` that were recorded but not applied (logged as `[paddle] … not applied`).
- Uptime check on `/login`.

Server logs use the prefixes `[cron]`, `[paddle]`, `[billing]`, `[public-quote]`, `[email]`.

## 8. Production checklist

- [ ] Migrations applied; `select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity` returns no rows
- [ ] Supabase security advisor clean
- [ ] Sign up → confirmation email arrives from your domain → link lands on onboarding
- [ ] Password reset works end to end
- [ ] Create customer → quote → send → open link in a private window → accept; status and history update
- [ ] PDF downloads for member and customer
- [ ] A second account cannot see the first account's data
- [ ] Cron endpoint: 401 without the secret, 200 with it
- [ ] Real email received (if enabled)
- [ ] Paddle sandbox round trip (if enabled)
- [ ] Privacy policy and terms pages published (not included in this build)
- [ ] Backups enabled and a restore tested
