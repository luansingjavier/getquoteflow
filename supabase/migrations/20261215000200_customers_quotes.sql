-- QuoteFlow domain tables: customers, quotations, line items, audit events,
-- follow-ups, subscriptions and the activity feed.
--
-- Integrity rules enforced HERE (not only in the app), so they hold for any
-- caller including direct Data API access with a member's own JWT:
--   * totals are always derived from line items (server-authoritative, numeric)
--   * quote numbers are allocated by the database
--   * status changes must follow the allowed transition graph
--   * a quote's content is frozen once it leaves draft
--   * every status change writes an audit event

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------
create type public.quote_status as enum
  ('draft', 'sent', 'viewed', 'accepted', 'rejected', 'expired');
create type public.discount_type as enum ('none', 'percent', 'fixed');
create type public.follow_up_kind as enum ('delivery', 'reminder');
create type public.follow_up_status as enum
  ('pending', 'processing', 'sent', 'failed', 'cancelled');
create type public.event_actor as enum ('user', 'customer', 'system');

-- ---------------------------------------------------------------------------
-- subscriptions (written only by verified billing webhooks via service role)
-- ---------------------------------------------------------------------------
create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null unique references public.organizations (id) on delete cascade,
  provider text not null default 'paddle' check (provider in ('paddle')),
  provider_customer_id text,
  provider_subscription_id text unique,
  plan text not null check (plan in ('starter', 'professional', 'business')),
  status text not null check (status in ('trialing', 'active', 'past_due', 'paused', 'canceled')),
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  -- occurred_at of the newest provider event applied; guards against
  -- out-of-order webhook delivery.
  last_event_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger subscriptions_set_updated_at
  before update on public.subscriptions
  for each row execute function public.set_updated_at();

-- Processed provider webhook events (idempotency + audit).
create table public.billing_events (
  id text primary key,
  provider text not null default 'paddle',
  event_type text not null,
  occurred_at timestamptz,
  payload jsonb not null,
  received_at timestamptz not null default now()
);

-- Effective plan for entitlements. With no paid subscription the workspace is
-- in "early access" and receives Professional limits. This is NOT a paid
-- state and the UI never presents it as one.
create function public.org_effective_plan(p_org uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select s.plan from public.subscriptions s
      where s.organization_id = p_org
        and s.status in ('trialing', 'active', 'past_due')
    ),
    'professional'
  );
$$;

create function public.plan_max_users(p_plan text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case p_plan when 'starter' then 1 when 'professional' then 3 when 'business' then 10 else 1 end;
$$;

-- null = unlimited
create function public.plan_max_quotes_per_month(p_plan text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case p_plan when 'starter' then 20 else null end;
$$;

create function public.plan_allows_reminders(p_plan text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_plan in ('professional', 'business');
$$;

-- ---------------------------------------------------------------------------
-- activities: organization activity feed (written by triggers only)
-- ---------------------------------------------------------------------------
create table public.activities (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  actor public.event_actor not null,
  actor_user_id uuid references auth.users (id) on delete set null,
  type text not null check (char_length(type) <= 60),
  entity_type text not null check (entity_type in ('customer', 'quotation', 'organization', 'membership')),
  entity_id uuid,
  summary text not null check (char_length(summary) <= 300),
  created_at timestamptz not null default now()
);

create index activities_org_created_idx on public.activities (organization_id, created_at desc);

-- Who is acting in this transaction. Public (customer) and scheduled (system)
-- code paths run as service role and declare themselves through a
-- transaction-local setting; ordinary users are identified by their JWT.
create function public.current_actor()
returns public.event_actor
language plpgsql
stable
set search_path = ''
as $$
declare
  v_declared text := nullif(current_setting('quoteflow.actor', true), '');
begin
  if v_declared in ('customer', 'system') then
    return v_declared::public.event_actor;
  end if;
  if (select auth.uid()) is not null then
    return 'user';
  end if;
  return 'system';
end;
$$;

-- ---------------------------------------------------------------------------
-- customers
-- ---------------------------------------------------------------------------
create table public.customers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 160),
  company text not null default '' check (char_length(company) <= 160),
  email text not null default '' check (char_length(email) <= 254),
  phone text not null default '' check (char_length(phone) <= 40),
  address_line1 text not null default '' check (char_length(address_line1) <= 200),
  address_line2 text not null default '' check (char_length(address_line2) <= 200),
  city text not null default '' check (char_length(city) <= 120),
  region text not null default '' check (char_length(region) <= 120),
  postal_code text not null default '' check (char_length(postal_code) <= 20),
  country text not null default '' check (country = '' or country ~ '^[A-Z]{2}$'),
  -- Internal only. Never selected by the public quote page.
  notes text not null default '' check (char_length(notes) <= 5000),
  archived_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organization_id)
);

create index customers_org_name_idx on public.customers (organization_id, lower(name));
create index customers_org_created_idx on public.customers (organization_id, created_at desc);

create trigger customers_set_updated_at
  before update on public.customers
  for each row execute function public.set_updated_at();

create function public.customers_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := (select auth.uid());
  else
    if new.organization_id <> old.organization_id then
      raise exception 'a customer cannot be moved to another organization'
        using errcode = '23514';
    end if;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  return new;
end;
$$;

create trigger customers_before_write
  before insert or update on public.customers
  for each row execute function public.customers_before_write();

create function public.customers_log_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.activities (organization_id, actor, actor_user_id, type, entity_type, entity_id, summary)
    values (new.organization_id, public.current_actor(), (select auth.uid()),
            'customer.created', 'customer', new.id, 'Customer ' || left(new.name, 160) || ' added');
  elsif old.archived_at is null and new.archived_at is not null then
    insert into public.activities (organization_id, actor, actor_user_id, type, entity_type, entity_id, summary)
    values (new.organization_id, public.current_actor(), (select auth.uid()),
            'customer.archived', 'customer', new.id, 'Customer ' || left(new.name, 160) || ' archived');
  elsif old.archived_at is not null and new.archived_at is null then
    insert into public.activities (organization_id, actor, actor_user_id, type, entity_type, entity_id, summary)
    values (new.organization_id, public.current_actor(), (select auth.uid()),
            'customer.restored', 'customer', new.id, 'Customer ' || left(new.name, 160) || ' restored');
  end if;
  return new;
end;
$$;

create trigger customers_log_activity
  after insert or update on public.customers
  for each row execute function public.customers_log_activity();

-- ---------------------------------------------------------------------------
-- quotations
-- ---------------------------------------------------------------------------
create table public.quotations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  customer_id uuid not null,
  number text not null default '',
  title text not null default '' check (char_length(title) <= 200),
  status public.quote_status not null default 'draft',
  issue_date date not null default current_date,
  expiry_date date,
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  -- Shown to the customer.
  notes text not null default '' check (char_length(notes) <= 5000),
  terms text not null default '' check (char_length(terms) <= 5000),
  -- Internal only. Never selected by the public quote page.
  internal_notes text not null default '' check (char_length(internal_notes) <= 5000),
  discount_type public.discount_type not null default 'none',
  discount_value numeric(14, 2) not null default 0 check (discount_value >= 0),
  -- Derived columns; always recomputed by trigger.
  subtotal numeric(14, 2) not null default 0,
  discount_total numeric(14, 2) not null default 0,
  tax_total numeric(14, 2) not null default 0,
  total numeric(14, 2) not null default 0,
  -- SHA-256 (hex) of the public link token. The token itself is never stored.
  public_token_hash text unique check (public_token_hash is null or public_token_hash ~ '^[0-9a-f]{64}$'),
  sent_at timestamptz,
  viewed_at timestamptz,
  responded_at timestamptz,
  response_name text check (response_name is null or char_length(response_name) <= 120),
  response_note text check (response_note is null or char_length(response_note) <= 2000),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, number),
  unique (id, organization_id),
  foreign key (customer_id, organization_id)
    -- NO ACTION (checked at end of statement) rather than RESTRICT so that
    -- deleting a whole organization can cascade through both tables.
    references public.customers (id, organization_id) on delete no action,
  check (expiry_date is null or expiry_date >= issue_date),
  check (discount_type <> 'percent' or discount_value <= 100),
  check (discount_type <> 'none' or discount_value = 0)
);

create index quotations_org_status_idx on public.quotations (organization_id, status);
create index quotations_org_created_idx on public.quotations (organization_id, created_at desc);
create index quotations_customer_idx on public.quotations (customer_id);
create index quotations_open_expiry_idx on public.quotations (expiry_date)
  where status in ('sent', 'viewed');

-- ---------------------------------------------------------------------------
-- quotation_items
-- ---------------------------------------------------------------------------
create table public.quotation_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  quotation_id uuid not null,
  position integer not null default 0 check (position >= 0),
  description text not null check (char_length(description) between 1 and 1000),
  quantity numeric(12, 3) not null default 1 check (quantity > 0 and quantity <= 1000000),
  unit text not null default '' check (char_length(unit) <= 20),
  unit_price numeric(14, 2) not null default 0 check (unit_price >= 0 and unit_price <= 100000000),
  discount_percent numeric(5, 2) not null default 0 check (discount_percent >= 0 and discount_percent <= 100),
  tax_rate numeric(6, 3) not null default 0 check (tax_rate >= 0 and tax_rate <= 100),
  -- Derived columns; always recomputed by trigger.
  line_subtotal numeric(14, 2) not null default 0,
  line_discount numeric(14, 2) not null default 0,
  line_total numeric(14, 2) not null default 0,
  created_at timestamptz not null default now(),
  foreign key (quotation_id, organization_id)
    references public.quotations (id, organization_id) on delete cascade
);

create index quotation_items_quotation_idx on public.quotation_items (quotation_id, position);

-- ---------------------------------------------------------------------------
-- quote_events: append-only audit trail
-- ---------------------------------------------------------------------------
create table public.quote_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  quotation_id uuid not null,
  type text not null check (type in (
    'created', 'sent', 'viewed', 'accepted', 'rejected', 'expired',
    'email_sent', 'email_failed', 'reminder_sent', 'reminder_failed'
  )),
  actor public.event_actor not null,
  actor_user_id uuid references auth.users (id) on delete set null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  foreign key (quotation_id, organization_id)
    references public.quotations (id, organization_id) on delete cascade
);

create index quote_events_quotation_idx on public.quote_events (quotation_id, created_at);
create index quote_events_org_created_idx on public.quote_events (organization_id, created_at desc);

create function public.quote_events_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- The only permitted update is the FK action clearing a deleted user.
  if new.id = old.id
     and new.organization_id = old.organization_id
     and new.quotation_id = old.quotation_id
     and new.type = old.type
     and new.actor = old.actor
     and new.metadata = old.metadata
     and new.created_at = old.created_at
     and new.actor_user_id is null
  then
    return new;
  end if;
  raise exception 'quote_events is append-only' using errcode = '23514';
end;
$$;

create trigger quote_events_immutable
  before update on public.quote_events
  for each row execute function public.quote_events_immutable();

-- ---------------------------------------------------------------------------
-- follow_ups: scheduled email work (quote delivery + reminders)
-- ---------------------------------------------------------------------------
create table public.follow_ups (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  quotation_id uuid not null,
  kind public.follow_up_kind not null,
  status public.follow_up_status not null default 'pending',
  scheduled_for timestamptz not null,
  attempts integer not null default 0,
  max_attempts integer not null default 3 check (max_attempts between 1 and 10),
  locked_at timestamptz,
  sent_at timestamptz,
  last_error text,
  provider_message_id text,
  -- One row per (quote, purpose). Scheduling the same reminder twice is a no-op.
  idempotency_key text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (quotation_id, organization_id)
    references public.quotations (id, organization_id) on delete cascade
);

create index follow_ups_due_idx on public.follow_ups (scheduled_for)
  where status in ('pending', 'processing');
create index follow_ups_quotation_idx on public.follow_ups (quotation_id, scheduled_for);

create trigger follow_ups_set_updated_at
  before update on public.follow_ups
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Quotation triggers
-- ---------------------------------------------------------------------------

-- INSERT: the database owns number, currency, status and all derived fields.
create function public.quotations_before_insert()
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

  new.number := v_org.quote_prefix || lpad(v_org.next_quote_number::text, 4, '0');
  update public.organizations
    set next_quote_number = v_org.next_quote_number + 1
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

create trigger quotations_before_insert
  before insert on public.quotations
  for each row execute function public.quotations_before_insert();

-- UPDATE: freeze identity, enforce the transition graph, freeze content after
-- draft, and recompute totals from line items on every write.
create function public.quotations_before_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_net numeric := 0;
  v_tax_raw numeric := 0;
  v_item_count integer := 0;
  v_discount numeric := 0;
  v_tax numeric := 0;
  v_allowed boolean;
begin
  -- Identity
  if new.organization_id <> old.organization_id then
    raise exception 'a quotation cannot be moved to another organization' using errcode = '23514';
  end if;
  new.number := old.number;
  new.currency := old.currency;
  new.created_by := old.created_by;
  new.created_at := old.created_at;
  new.updated_at := now();

  -- Content is frozen once the quote has left draft.
  if old.status <> 'draft' then
    if new.customer_id <> old.customer_id
       or new.title <> old.title
       or new.issue_date <> old.issue_date
       or new.expiry_date is distinct from old.expiry_date
       or new.notes <> old.notes
       or new.terms <> old.terms
       or new.discount_type <> old.discount_type
       or new.discount_value <> old.discount_value
    then
      raise exception 'a quotation can only be edited while it is a draft'
        using errcode = 'P0001', hint = 'quote_not_editable';
    end if;
    -- The public link is fixed at send time.
    new.public_token_hash := old.public_token_hash;
  end if;

  -- Totals (always derived; any client-supplied value is discarded).
  select coalesce(sum(i.line_total), 0),
         coalesce(sum(i.line_total * i.tax_rate / 100), 0),
         count(*)
    into v_net, v_tax_raw, v_item_count
  from public.quotation_items i
  where i.quotation_id = new.id;

  v_discount := case new.discount_type
    when 'percent' then round(v_net * new.discount_value / 100, 2)
    when 'fixed' then least(new.discount_value, v_net)
    else 0
  end;
  if v_net > 0 then
    v_tax := round(v_tax_raw * (v_net - v_discount) / v_net, 2);
  end if;

  new.subtotal := v_net;
  new.discount_total := v_discount;
  new.tax_total := v_tax;
  new.total := v_net - v_discount + v_tax;

  -- Status transitions
  if new.status <> old.status then
    v_allowed := case old.status
      when 'draft' then new.status = 'sent'
      when 'sent' then new.status in ('viewed', 'accepted', 'rejected', 'expired')
      when 'viewed' then new.status in ('accepted', 'rejected', 'expired')
      else false
    end;
    if not v_allowed then
      raise exception 'invalid quotation status transition: % -> %', old.status, new.status
        using errcode = 'P0001', hint = 'invalid_transition';
    end if;

    if new.status = 'sent' then
      if v_item_count = 0 then
        raise exception 'a quotation needs at least one line item before it can be sent'
          using errcode = 'P0001', hint = 'quote_empty';
      end if;
      if new.public_token_hash is null then
        raise exception 'a quotation needs a public link before it can be sent'
          using errcode = 'P0001', hint = 'quote_missing_token';
      end if;
      new.sent_at := now();
    elsif new.status = 'viewed' then
      new.viewed_at := now();
    elsif new.status in ('accepted', 'rejected') then
      new.responded_at := now();
    end if;
  else
    -- Lifecycle timestamps and the recorded response only change with a transition.
    new.sent_at := old.sent_at;
    new.viewed_at := old.viewed_at;
    new.responded_at := old.responded_at;
    new.response_name := old.response_name;
    new.response_note := old.response_note;
  end if;

  return new;
end;
$$;

create trigger quotations_before_update
  before update on public.quotations
  for each row execute function public.quotations_before_update();

-- Audit + activity + reminder cancellation on create / status change.
create function public.quotations_after_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor public.event_actor := public.current_actor();
  v_user uuid := (select auth.uid());
  v_summary text;
begin
  if tg_op = 'INSERT' then
    insert into public.quote_events (organization_id, quotation_id, type, actor, actor_user_id)
    values (new.organization_id, new.id, 'created', v_actor, v_user);
    insert into public.activities (organization_id, actor, actor_user_id, type, entity_type, entity_id, summary)
    values (new.organization_id, v_actor, v_user, 'quotation.created', 'quotation', new.id,
            'Quote ' || new.number || ' created');
    return new;
  end if;

  if new.status <> old.status then
    insert into public.quote_events (organization_id, quotation_id, type, actor, actor_user_id, metadata)
    values (
      new.organization_id, new.id, new.status::text, v_actor, v_user,
      case
        when new.status in ('accepted', 'rejected') and new.response_name is not null
          then jsonb_build_object('response_name', new.response_name)
        else '{}'::jsonb
      end
    );

    v_summary := 'Quote ' || new.number || ' ' || case new.status
      when 'sent' then 'sent'
      when 'viewed' then 'viewed by customer'
      when 'accepted' then 'accepted'
      when 'rejected' then 'rejected'
      when 'expired' then 'expired'
      else new.status::text
    end;
    insert into public.activities (organization_id, actor, actor_user_id, type, entity_type, entity_id, summary)
    values (new.organization_id, v_actor, v_user, 'quotation.' || new.status::text, 'quotation', new.id, v_summary);

    -- A response or expiry cancels every outstanding email for the quote.
    if new.status in ('accepted', 'rejected', 'expired') then
      update public.follow_ups
        set status = 'cancelled', locked_at = null
        where quotation_id = new.id
          and status in ('pending', 'processing');
    end if;
  end if;
  return new;
end;
$$;

create trigger quotations_after_write
  after insert or update on public.quotations
  for each row execute function public.quotations_after_write();

-- ---------------------------------------------------------------------------
-- Line item triggers
-- ---------------------------------------------------------------------------
create function public.quotation_items_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status public.quote_status;
  v_quotation uuid := case when tg_op = 'DELETE' then old.quotation_id else new.quotation_id end;
begin
  -- Lock the parent so concurrent item edits serialize with send/transition.
  select q.status into v_status from public.quotations q where q.id = v_quotation for update;

  -- Parent missing on DELETE means the quote itself is being deleted (cascade);
  -- organization missing means the whole tenant is being deleted.
  if found and v_status <> 'draft'
     and exists (
       select 1 from public.organizations o
       where o.id = case when tg_op = 'DELETE' then old.organization_id else new.organization_id end
     )
  then
    raise exception 'line items can only be changed while the quotation is a draft'
      using errcode = 'P0001', hint = 'quote_not_editable';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;

  if tg_op = 'UPDATE' and (new.quotation_id <> old.quotation_id or new.organization_id <> old.organization_id) then
    raise exception 'a line item cannot be moved to another quotation' using errcode = '23514';
  end if;

  new.line_subtotal := round(new.quantity * new.unit_price, 2);
  new.line_discount := round(new.line_subtotal * new.discount_percent / 100, 2);
  new.line_total := new.line_subtotal - new.line_discount;
  return new;
end;
$$;

create trigger quotation_items_before_write
  before insert or update or delete on public.quotation_items
  for each row execute function public.quotation_items_before_write();

-- Touch the parent so its BEFORE UPDATE trigger recomputes the totals.
create function public.quotation_items_after_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.quotations
    set updated_at = now()
    where id = case when tg_op = 'DELETE' then old.quotation_id else new.quotation_id end;
  return null;
end;
$$;

create trigger quotation_items_after_write
  after insert or update or delete on public.quotation_items
  for each row execute function public.quotation_items_after_write();
