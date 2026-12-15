-- Billing provider is Stripe. Paddle was never switched on, so no Paddle rows
-- are expected; the value stays allowed so any that exist remain valid.

alter table public.subscriptions
  drop constraint subscriptions_provider_check,
  add constraint subscriptions_provider_check check (provider in ('stripe', 'paddle')),
  alter column provider set default 'stripe';

alter table public.billing_events
  alter column provider set default 'stripe';

-- Stripe's "unpaid": every retry of a failed payment was exhausted. The record
-- is kept, and org_effective_plan() already treats any status other than
-- trialing / active / past_due as lapsed (Starter limits).
alter table public.subscriptions
  drop constraint subscriptions_status_check,
  add constraint subscriptions_status_check
    check (status in ('trialing', 'active', 'past_due', 'paused', 'canceled', 'unpaid'));
