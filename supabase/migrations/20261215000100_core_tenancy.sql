-- QuoteFlow core: profiles, organizations, memberships and the authorization
-- helpers every tenant policy is built on.
--
-- Authorization model: a user may act on an organization's data only through
-- an ACTIVE row in public.memberships. Nothing trusts a client-supplied
-- organization id or role.

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------
create type public.membership_role as enum ('owner', 'admin', 'member');
create type public.membership_status as enum ('active', 'removed');

-- ---------------------------------------------------------------------------
-- Shared trigger: updated_at
-- ---------------------------------------------------------------------------
create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- profiles: one row per auth user
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text not null default '' check (char_length(full_name) <= 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index profiles_email_lower_idx on public.profiles (lower(email));

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- Create the profile when the auth user is created.
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    coalesce(new.email, ''),
    left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 120)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Keep the profile email in step with the auth email.
create function public.handle_user_email_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles set email = coalesce(new.email, '') where id = new.id;
  return new;
end;
$$;

create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row
  when (old.email is distinct from new.email)
  execute function public.handle_user_email_change();

-- ---------------------------------------------------------------------------
-- organizations: the tenant / business workspace
-- ---------------------------------------------------------------------------
create function public.valid_reminder_days(days integer[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(array_length(days, 1), 0) <= 5
     and not exists (select 1 from unnest(days) as d where d is null or d < 1 or d > 90)
     and (select count(distinct d) from unnest(days) as d) = coalesce(array_length(days, 1), 0);
$$;

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  email text not null default '' check (char_length(email) <= 254),
  phone text not null default '' check (char_length(phone) <= 40),
  address_line1 text not null default '' check (char_length(address_line1) <= 200),
  address_line2 text not null default '' check (char_length(address_line2) <= 200),
  city text not null default '' check (char_length(city) <= 120),
  region text not null default '' check (char_length(region) <= 120),
  postal_code text not null default '' check (char_length(postal_code) <= 20),
  country text not null default 'US' check (country ~ '^[A-Z]{2}$'),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  default_tax_rate numeric(6, 3) not null default 0
    check (default_tax_rate >= 0 and default_tax_rate <= 100),
  logo_path text,
  quote_prefix text not null default 'Q-' check (quote_prefix ~ '^[A-Za-z0-9\-_/]{0,10}$'),
  next_quote_number integer not null default 1 check (next_quote_number >= 1),
  default_terms text not null default '' check (char_length(default_terms) <= 5000),
  default_validity_days integer not null default 30
    check (default_validity_days between 1 and 365),
  reminders_enabled boolean not null default true,
  reminder_days integer[] not null default '{3,7}'
    check (public.valid_reminder_days(reminder_days)),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger organizations_set_updated_at
  before update on public.organizations
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- memberships: the single source of authorization
-- ---------------------------------------------------------------------------
create table public.memberships (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.membership_role not null default 'member',
  status public.membership_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, user_id)
);

create index memberships_user_id_idx on public.memberships (user_id) where status = 'active';

create trigger memberships_set_updated_at
  before update on public.memberships
  for each row execute function public.set_updated_at();

-- An organization must always keep at least one active owner, and a
-- membership can never be moved to another organization or user.
create function public.memberships_guard()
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

create trigger memberships_guard
  before update or delete on public.memberships
  for each row execute function public.memberships_guard();

-- ---------------------------------------------------------------------------
-- Authorization helpers. SECURITY DEFINER so policies on memberships itself
-- do not recurse; they only ever answer about the CURRENT user (auth.uid()).
-- ---------------------------------------------------------------------------
create function public.is_org_member(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.organization_id = p_org
      and m.user_id = (select auth.uid())
      and m.status = 'active'
  );
$$;

create function public.is_org_admin(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.organization_id = p_org
      and m.user_id = (select auth.uid())
      and m.status = 'active'
      and m.role in ('owner', 'admin')
  );
$$;

create function public.is_org_owner(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.organization_id = p_org
      and m.user_id = (select auth.uid())
      and m.status = 'active'
      and m.role = 'owner'
  );
$$;

-- True when the current user shares at least one active organization with
-- the given user (used so teammates can see each other's profile).
create function public.shares_org_with(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships mine
    join public.memberships theirs
      on theirs.organization_id = mine.organization_id
    where mine.user_id = (select auth.uid())
      and mine.status = 'active'
      and theirs.user_id = p_user
      and theirs.status = 'active'
  );
$$;

-- ---------------------------------------------------------------------------
-- Onboarding: create an organization and make the caller its owner.
-- This is the ONLY way an organization or an owner membership comes into
-- existence for an end user; there is no INSERT policy on either table.
-- ---------------------------------------------------------------------------
create function public.create_organization(
  p_name text,
  p_email text default '',
  p_phone text default '',
  p_address_line1 text default '',
  p_address_line2 text default '',
  p_city text default '',
  p_region text default '',
  p_postal_code text default '',
  p_country text default 'US',
  p_currency text default 'USD',
  p_default_tax_rate numeric default 0
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_org uuid;
begin
  if v_user is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;

  -- Serialize per user so two concurrent calls cannot both pass the check.
  perform pg_advisory_xact_lock(hashtextextended(v_user::text, 42));

  -- MVP: one workspace per user.
  if exists (
    select 1 from public.memberships m
    where m.user_id = v_user and m.status = 'active'
  ) then
    raise exception 'user already belongs to an organization'
      using errcode = '23505';
  end if;

  insert into public.organizations (
    name, email, phone, address_line1, address_line2, city, region,
    postal_code, country, currency, default_tax_rate, created_by
  )
  values (
    btrim(p_name), btrim(p_email), btrim(p_phone), btrim(p_address_line1),
    btrim(p_address_line2), btrim(p_city), btrim(p_region), btrim(p_postal_code),
    upper(p_country), upper(p_currency), p_default_tax_rate, v_user
  )
  returning id into v_org;

  insert into public.memberships (organization_id, user_id, role, status)
  values (v_org, v_user, 'owner', 'active');

  return v_org;
end;
$$;
