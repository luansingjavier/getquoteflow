-- Fixes from the whole-branch review.

-- 1. Memberships -----------------------------------------------------------
-- One active workspace per user, enforced by the database (also closes the
-- race between two owners adding the same person at once).
drop index public.memberships_user_id_idx;
create unique index memberships_one_active_per_user on public.memberships (user_id) where status = 'active';

create or replace function public.memberships_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := old.organization_id;
  v_losing_owner boolean;
begin
  if tg_op = 'UPDATE' then
    if new.organization_id <> old.organization_id or new.user_id <> old.user_id then
      raise exception 'membership identity is immutable' using errcode = '23514';
    end if;
    -- Re-activating a removed member must go through add_member_by_email(),
    -- which checks the seat limit and that the user has no other workspace.
    if new.status = 'active' and old.status <> 'active'
       and coalesce(current_setting('quoteflow.adding_member', true), '') <> '1' then
      raise exception 'use add_member_by_email to add a member again'
        using errcode = '42501', hint = 'use_add_member';
    end if;
    v_losing_owner := old.role = 'owner' and old.status = 'active'
      and (new.role <> 'owner' or new.status <> 'active');
  else
    v_losing_owner := old.role = 'owner' and old.status = 'active';
  end if;

  if v_losing_owner
     -- Deleting the whole organization cascades here; allow that.
     and exists (select 1 from public.organizations o where o.id = v_org)
     and not exists (
       select 1 from public.memberships m
       where m.organization_id = v_org
         and m.id <> old.id
         and m.role = 'owner'
         and m.status = 'active'
     )
  then
    raise exception 'an organization must keep at least one active owner'
      using errcode = '23514';
  end if;

  if tg_op = 'UPDATE' then
    return new;
  end if;
  return old;
end;
$$;

create or replace function public.add_member_by_email(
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

  perform set_config('quoteflow.adding_member', '1', true);
  insert into public.memberships (organization_id, user_id, role, status)
  values (p_org, v_user, p_role, 'active')
  on conflict (organization_id, user_id)
    do update set role = excluded.role, status = 'active'
  returning id into v_membership;
  perform set_config('quoteflow.adding_member', '', true);

  insert into public.activities (organization_id, actor, actor_user_id, type, entity_type, entity_id, summary)
  values (p_org, 'user', (select auth.uid()), 'membership.added', 'membership', v_membership,
          'Team member added');

  return v_membership;
end;
$$;


-- 2. Quote numbering (quotations_before_insert) ------------------------------------------
create or replace function public.quotations_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org public.organizations%rowtype;
  v_limit integer;
  v_used integer;
begin
  -- Locks the organization row: serializes numbering and the plan check.
  select * into v_org from public.organizations where id = new.organization_id for update;
  if not found then
    raise exception 'organization not found' using errcode = '23503';
  end if;

  v_limit := public.plan_max_quotes_per_month(public.org_effective_plan(new.organization_id));
  if v_limit is not null then
    select count(*) into v_used
    from public.quotations q
    where q.organization_id = new.organization_id
      and q.created_at >= date_trunc('month', now());
    if v_used >= v_limit then
      raise exception 'monthly quote limit reached for the current plan'
        using errcode = 'P0001', hint = 'quote_limit_reached';
    end if;
  end if;

  -- Pad to at least 4 digits (never truncate), and skip numbers already in
  -- use so a rewound or imported counter can never block quote creation.
  loop
    new.number := v_org.quote_prefix
      || case when length(v_org.next_quote_number::text) >= 4 then v_org.next_quote_number::text
              else lpad(v_org.next_quote_number::text, 4, '0') end;
    v_org.next_quote_number := v_org.next_quote_number + 1;
    exit when not exists (
      select 1 from public.quotations q
      where q.organization_id = new.organization_id and q.number = new.number
    );
  end loop;
  update public.organizations
    set next_quote_number = v_org.next_quote_number
    where id = v_org.id;

  new.currency := v_org.currency;
  new.status := 'draft';
  new.subtotal := 0;
  new.discount_total := 0;
  new.tax_total := 0;
  new.total := 0;
  new.public_token_hash := null;
  new.sent_at := null;
  new.viewed_at := null;
  new.responded_at := null;
  new.response_name := null;
  new.response_note := null;
  new.created_by := (select auth.uid());
  new.created_at := now();
  new.updated_at := now();
  return new;
end;
$$;


-- 3. Emails ----------------------------------------------------------------
create or replace function public.send_quotation(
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

  -- Reminders are emails too: only when the sender chose to email the customer.
  if p_send_email
     and v_org.reminders_enabled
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

create or replace function public.claim_follow_ups(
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
      and (
        q.status not in ('sent', 'viewed')
        -- Past its valid-until date, even if the expiry job has not run yet.
        or (q.expiry_date is not null and q.expiry_date < current_date)
      );

  -- A reminder that is more than two days late (email was not configured, or
  -- the job was down) is dropped rather than sent in a confusing late burst.
  update public.follow_ups f
    set status = 'cancelled', locked_at = null,
        last_error = coalesce(f.last_error, 'skipped: more than 2 days overdue')
    where f.kind = 'reminder'
      and f.status = 'pending'
      and f.scheduled_for < now() - interval '2 days';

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


-- 4. Plans ------------------------------------------------------------------
-- "Early access" (Professional limits) is only for workspaces that never
-- subscribed. Once a subscription exists and is no longer live, the workspace
-- falls back to Starter limits, so cancelling can never grant more.
create or replace function public.org_effective_plan(p_org uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select case when s.status in ('trialing', 'active', 'past_due') then s.plan else 'starter' end
      from public.subscriptions s
      where s.organization_id = p_org
    ),
    'professional'
  );
$$;
