-- QuoteFlow workflow functions: sending, public responses, reminders, team,
-- billing events and rate limiting.
--
-- Callers:
--   authenticated users : send_quotation, add_member_by_email
--   service role only   : everything else (public quote page, cron, webhooks)

-- ---------------------------------------------------------------------------
-- Send a quotation (member action)
-- ---------------------------------------------------------------------------
-- Moves a draft to "sent", fixes its public link, and schedules the delivery
-- email and reminder follow-ups. Returns the delivery follow-up id, or null
-- when no email delivery was requested / possible.
create function public.send_quotation(
  p_quotation_id uuid,
  p_token_hash text,
  p_send_email boolean default true
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quote public.quotations%rowtype;
  v_org public.organizations%rowtype;
  v_customer_email text;
  v_delivery uuid;
  v_day integer;
  v_when timestamptz;
begin
  select * into v_quote from public.quotations where id = p_quotation_id for update;
  -- Same error whether the quote is missing or belongs to another tenant.
  if not found or not public.is_org_member(v_quote.organization_id) then
    raise exception 'quotation not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  if v_quote.status <> 'draft' then
    raise exception 'only a draft quotation can be sent'
      using errcode = 'P0001', hint = 'invalid_transition';
  end if;
  if v_quote.expiry_date is not null and v_quote.expiry_date < current_date then
    raise exception 'the expiry date is in the past'
      using errcode = 'P0001', hint = 'quote_expired';
  end if;

  select * into v_org from public.organizations where id = v_quote.organization_id;
  select c.email into v_customer_email from public.customers c where c.id = v_quote.customer_id;

  -- The BEFORE UPDATE trigger validates items/token and stamps sent_at.
  update public.quotations
    set status = 'sent', public_token_hash = p_token_hash
    where id = v_quote.id;

  if coalesce(v_customer_email, '') = '' then
    return null;
  end if;

  if p_send_email then
    insert into public.follow_ups (organization_id, quotation_id, kind, scheduled_for, idempotency_key)
    values (v_quote.organization_id, v_quote.id, 'delivery', now(), v_quote.id::text || ':delivery')
    on conflict (idempotency_key) do nothing
    returning id into v_delivery;
  end if;

  if v_org.reminders_enabled
     and public.plan_allows_reminders(public.org_effective_plan(v_org.id))
  then
    foreach v_day in array v_org.reminder_days loop
      v_when := now() + make_interval(days => v_day);
      -- No reminder on or after the day the quote stops being valid.
      if v_quote.expiry_date is null or v_when::date <= v_quote.expiry_date then
        insert into public.follow_ups (organization_id, quotation_id, kind, scheduled_for, idempotency_key)
        values (v_quote.organization_id, v_quote.id, 'reminder', v_when,
                v_quote.id::text || ':reminder:' || v_day::text)
        on conflict (idempotency_key) do nothing;
      end if;
    end loop;
  end if;

  return v_delivery;
end;
$$;

-- ---------------------------------------------------------------------------
-- Public quote page (service role; the caller has already hashed the token)
-- ---------------------------------------------------------------------------

-- First open by the customer: sent -> viewed. Idempotent; later opens are no-ops.
create function public.record_quote_view(p_token_hash text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('quoteflow.actor', 'customer', true);
  update public.quotations
    set status = 'viewed'
    where public_token_hash = p_token_hash
      and status = 'sent'
      and (expiry_date is null or expiry_date >= current_date);
end;
$$;

-- Customer accepts or rejects. Atomic and replay-safe: the row is locked, the
-- state is re-checked, and exactly one response can ever be recorded.
-- Returns: accepted | rejected | not_found | not_open | expired | already_responded
create function public.respond_to_quote(
  p_token_hash text,
  p_action text,
  p_name text,
  p_note text default null
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quote public.quotations%rowtype;
  v_name text := btrim(coalesce(p_name, ''));
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if p_action not in ('accepted', 'rejected') then
    raise exception 'invalid action' using errcode = '22023';
  end if;
  if char_length(v_name) < 1 or char_length(v_name) > 120 then
    raise exception 'a name between 1 and 120 characters is required' using errcode = '22023';
  end if;
  if v_note is not null and char_length(v_note) > 2000 then
    raise exception 'note is too long' using errcode = '22023';
  end if;

  select * into v_quote from public.quotations
    where public_token_hash = p_token_hash
    for update;
  if not found then
    return 'not_found';
  end if;

  if v_quote.status in ('accepted', 'rejected') then
    return 'already_responded';
  end if;
  if v_quote.status = 'draft' then
    return 'not_open';
  end if;
  if v_quote.status = 'expired' then
    return 'expired';
  end if;

  if v_quote.expiry_date is not null and v_quote.expiry_date < current_date then
    perform set_config('quoteflow.actor', 'system', true);
    update public.quotations set status = 'expired' where id = v_quote.id;
    return 'expired';
  end if;

  perform set_config('quoteflow.actor', 'customer', true);
  update public.quotations
    set status = p_action::public.quote_status,
        response_name = v_name,
        response_note = v_note
    where id = v_quote.id;
  return p_action;
end;
$$;

-- ---------------------------------------------------------------------------
-- Scheduled work (service role)
-- ---------------------------------------------------------------------------

-- Mark overdue open quotes as expired. Returns how many were expired.
create function public.expire_overdue_quotes()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  perform set_config('quoteflow.actor', 'system', true);
  update public.quotations
    set status = 'expired'
    where status in ('sent', 'viewed')
      and expiry_date is not null
      and expiry_date < current_date;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Claim due follow-ups for sending. Each row is handed to exactly one caller:
-- rows are locked with SKIP LOCKED and flipped to "processing" in the same
-- statement, so concurrent or overlapping cron runs can never both send it.
-- A "processing" row whose worker died is reclaimed after 10 minutes.
create function public.claim_follow_ups(
  p_limit integer default 25,
  p_only_id uuid default null
)
returns setof public.follow_ups
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Never email about a quote that is no longer awaiting a response.
  update public.follow_ups f
    set status = 'cancelled', locked_at = null
    from public.quotations q
    where q.id = f.quotation_id
      and f.status in ('pending', 'processing')
      and q.status not in ('sent', 'viewed');

  -- Out of attempts and the last worker never reported back.
  update public.follow_ups f
    set status = 'failed', locked_at = null,
        last_error = coalesce(f.last_error, 'timed out while sending')
    where f.status = 'processing'
      and f.locked_at < now() - interval '10 minutes'
      and f.attempts >= f.max_attempts;

  return query
  with due as (
    select f.id
    from public.follow_ups f
    where (p_only_id is null or f.id = p_only_id)
      and f.attempts < f.max_attempts
      and (
        (f.status = 'pending' and f.scheduled_for <= now())
        or (f.status = 'processing' and f.locked_at < now() - interval '10 minutes')
      )
    order by f.scheduled_for
    limit greatest(1, least(p_limit, 100))
    for update skip locked
  )
  update public.follow_ups f
    set status = 'processing', attempts = f.attempts + 1, locked_at = now()
    from due
    where f.id = due.id
    returning f.*;
end;
$$;

-- Record the outcome of a send attempt. Only acts on a row that is currently
-- "processing", so a late or duplicate report cannot flip a finished row.
create function public.complete_follow_up(
  p_id uuid,
  p_success boolean,
  p_message_id text default null,
  p_error text default null
)
returns public.follow_up_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.follow_ups%rowtype;
  v_status public.follow_up_status;
begin
  select * into v_row from public.follow_ups where id = p_id for update;
  if not found then
    return null;
  end if;
  if v_row.status <> 'processing' then
    return v_row.status;
  end if;

  perform set_config('quoteflow.actor', 'system', true);

  if p_success then
    v_status := 'sent';
    update public.follow_ups
      set status = 'sent', sent_at = now(), locked_at = null,
          provider_message_id = p_message_id, last_error = null
      where id = p_id;
    insert into public.quote_events (organization_id, quotation_id, type, actor, metadata)
    values (v_row.organization_id, v_row.quotation_id,
            case v_row.kind when 'delivery' then 'email_sent' else 'reminder_sent' end,
            'system', jsonb_build_object('follow_up_id', v_row.id));
  elsif v_row.attempts >= v_row.max_attempts then
    v_status := 'failed';
    update public.follow_ups
      set status = 'failed', locked_at = null, last_error = left(coalesce(p_error, 'unknown error'), 1000)
      where id = p_id;
    insert into public.quote_events (organization_id, quotation_id, type, actor, metadata)
    values (v_row.organization_id, v_row.quotation_id,
            case v_row.kind when 'delivery' then 'email_failed' else 'reminder_failed' end,
            'system', jsonb_build_object('follow_up_id', v_row.id, 'error', left(coalesce(p_error, 'unknown error'), 300)));
  else
    v_status := 'pending';
    -- Retry with a simple linear backoff: 15 min, 30 min, ...
    update public.follow_ups
      set status = 'pending', locked_at = null,
          scheduled_for = now() + make_interval(mins => 15 * v_row.attempts),
          last_error = left(coalesce(p_error, 'unknown error'), 1000)
      where id = p_id;
  end if;

  return v_status;
end;
$$;

-- ---------------------------------------------------------------------------
-- Team (owner action)
-- ---------------------------------------------------------------------------
-- Adds an already-registered user to the organization by email.
create function public.add_member_by_email(
  p_org uuid,
  p_email text,
  p_role public.membership_role default 'member'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_active integer;
  v_max integer;
  v_membership uuid;
begin
  if not public.is_org_owner(p_org) then
    raise exception 'only an owner can manage the team' using errcode = '42501', hint = 'forbidden';
  end if;
  if p_role = 'owner' then
    raise exception 'new members cannot be added as owner' using errcode = '22023';
  end if;

  select p.id into v_user from public.profiles p where lower(p.email) = lower(btrim(p_email));
  if not found then
    raise exception 'no registered user with that email' using errcode = 'P0002', hint = 'user_not_found';
  end if;

  -- Serialize team changes per organization for the seat check.
  perform 1 from public.organizations o where o.id = p_org for update;

  if exists (
    select 1 from public.memberships m
    where m.user_id = v_user and m.status = 'active'
  ) then
    raise exception 'that user already belongs to an organization'
      using errcode = '23505', hint = 'already_member';
  end if;

  select count(*) into v_active from public.memberships m
    where m.organization_id = p_org and m.status = 'active';
  v_max := public.plan_max_users(public.org_effective_plan(p_org));
  if v_active >= v_max then
    raise exception 'user limit reached for the current plan'
      using errcode = 'P0001', hint = 'seat_limit_reached';
  end if;

  insert into public.memberships (organization_id, user_id, role, status)
  values (p_org, v_user, p_role, 'active')
  on conflict (organization_id, user_id)
    do update set role = excluded.role, status = 'active'
  returning id into v_membership;

  insert into public.activities (organization_id, actor, actor_user_id, type, entity_type, entity_id, summary)
  values (p_org, 'user', (select auth.uid()), 'membership.added', 'membership', v_membership,
          'Team member added');

  return v_membership;
end;
$$;

-- ---------------------------------------------------------------------------
-- Billing (service role; called only after the webhook signature is verified)
-- ---------------------------------------------------------------------------
-- Records a provider event exactly once and applies its subscription state.
-- Returns false when the event id was already processed.
create function public.apply_subscription_event(
  p_event_id text,
  p_event_type text,
  p_occurred_at timestamptz,
  p_payload jsonb,
  p_org uuid default null,
  p_provider_customer_id text default null,
  p_provider_subscription_id text default null,
  p_plan text default null,
  p_status text default null,
  p_current_period_end timestamptz default null,
  p_cancel_at_period_end boolean default false
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inserted integer;
begin
  insert into public.billing_events (id, event_type, occurred_at, payload)
  values (p_event_id, p_event_type, p_occurred_at, p_payload)
  on conflict (id) do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then
    return false;
  end if;

  if p_org is null or p_plan is null or p_status is null then
    return true;
  end if;

  insert into public.subscriptions (
    organization_id, provider_customer_id, provider_subscription_id, plan, status,
    current_period_end, cancel_at_period_end, last_event_at
  )
  values (
    p_org, p_provider_customer_id, p_provider_subscription_id, p_plan, p_status,
    p_current_period_end, p_cancel_at_period_end, p_occurred_at
  )
  on conflict (organization_id) do update
    set provider_customer_id = excluded.provider_customer_id,
        provider_subscription_id = excluded.provider_subscription_id,
        plan = excluded.plan,
        status = excluded.status,
        current_period_end = excluded.current_period_end,
        cancel_at_period_end = excluded.cancel_at_period_end,
        last_event_at = excluded.last_event_at
    -- Ignore events older than the newest one already applied.
    where public.subscriptions.last_event_at is null
       or public.subscriptions.last_event_at <= excluded.last_event_at;

  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- Rate limiting for public endpoints (fixed window, stored in Postgres so it
-- works across serverless instances)
-- ---------------------------------------------------------------------------
create table public.rate_limits (
  key text not null,
  window_start timestamptz not null,
  count integer not null default 0,
  primary key (key, window_start)
);

create index rate_limits_window_idx on public.rate_limits (window_start);

-- Returns true when the call is within the limit.
create function public.check_rate_limit(
  p_key text,
  p_limit integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_window timestamptz := to_timestamp(
    floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds
  );
  v_count integer;
begin
  insert into public.rate_limits (key, window_start, count)
  values (left(p_key, 200), v_window, 1)
  on conflict (key, window_start) do update set count = public.rate_limits.count + 1
  returning count into v_count;
  return v_count <= p_limit;
end;
$$;

create function public.prune_rate_limits()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.rate_limits where window_start < now() - interval '1 day';
$$;
