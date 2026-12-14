-- QuoteFlow security: Row Level Security, table privileges and function
-- privileges. Everything is default-deny: privileges are revoked wholesale
-- and then granted back explicitly.

-- ---------------------------------------------------------------------------
-- Row Level Security on every table
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.organizations enable row level security;
alter table public.memberships enable row level security;
alter table public.customers enable row level security;
alter table public.quotations enable row level security;
alter table public.quotation_items enable row level security;
alter table public.quote_events enable row level security;
alter table public.follow_ups enable row level security;
alter table public.subscriptions enable row level security;
alter table public.activities enable row level security;
alter table public.billing_events enable row level security;
alter table public.rate_limits enable row level security;

-- ---------------------------------------------------------------------------
-- Table privileges
-- ---------------------------------------------------------------------------
revoke all on all tables in schema public from public, anon, authenticated;
grant all on all tables in schema public to service_role;

-- anon gets nothing: the public quote page is served by server code only.

grant select on public.profiles to authenticated;
grant update (full_name) on public.profiles to authenticated;

grant select on public.organizations to authenticated;
grant update (
  name, email, phone, address_line1, address_line2, city, region, postal_code,
  country, currency, default_tax_rate, logo_path, quote_prefix, next_quote_number,
  default_terms, default_validity_days, reminders_enabled, reminder_days
) on public.organizations to authenticated;

grant select on public.memberships to authenticated;
grant update (role, status) on public.memberships to authenticated;

grant select, insert, update, delete on public.customers to authenticated;
grant select, insert, update, delete on public.quotations to authenticated;
grant select, insert, update, delete on public.quotation_items to authenticated;

-- Read-only for members; written by triggers and service-role workflows.
grant select on public.quote_events to authenticated;
grant select on public.follow_ups to authenticated;
grant select on public.subscriptions to authenticated;
grant select on public.activities to authenticated;

-- billing_events and rate_limits: service role only (no grants, no policies).

-- ---------------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on all functions in schema public to service_role;

-- Used inside RLS policies and constraints, so the querying role needs them.
grant execute on function public.is_org_member(uuid) to authenticated;
grant execute on function public.is_org_admin(uuid) to authenticated;
grant execute on function public.is_org_owner(uuid) to authenticated;
grant execute on function public.shares_org_with(uuid) to authenticated;
grant execute on function public.valid_reminder_days(integer[]) to authenticated;
grant execute on function public.current_actor() to authenticated;

-- Member-callable workflows (each re-checks membership internally).
grant execute on function public.create_organization(text, text, text, text, text, text, text, text, text, text, numeric) to authenticated;
grant execute on function public.send_quotation(uuid, text, boolean) to authenticated;
grant execute on function public.add_member_by_email(uuid, text, public.membership_role) to authenticated;

-- ---------------------------------------------------------------------------
-- Policies
-- ---------------------------------------------------------------------------

-- profiles: yourself and your teammates; edit only yourself.
create policy profiles_select on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or public.shares_org_with(id));

create policy profiles_update on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- organizations: members read; owners/admins edit. Created only through
-- create_organization(); never deleted by end users.
create policy organizations_select on public.organizations
  for select to authenticated
  using (public.is_org_member(id));

create policy organizations_update on public.organizations
  for update to authenticated
  using (public.is_org_admin(id))
  with check (public.is_org_admin(id));

-- memberships: members see their team; only owners change roles/status.
-- Rows are created only through create_organization()/add_member_by_email().
create policy memberships_select on public.memberships
  for select to authenticated
  using (user_id = (select auth.uid()) or public.is_org_member(organization_id));

create policy memberships_update on public.memberships
  for update to authenticated
  using (public.is_org_owner(organization_id))
  with check (public.is_org_owner(organization_id));

-- customers
create policy customers_select on public.customers
  for select to authenticated
  using (public.is_org_member(organization_id));

create policy customers_insert on public.customers
  for insert to authenticated
  with check (public.is_org_member(organization_id));

create policy customers_update on public.customers
  for update to authenticated
  using (public.is_org_member(organization_id))
  with check (public.is_org_member(organization_id));

create policy customers_delete on public.customers
  for delete to authenticated
  using (public.is_org_member(organization_id));

-- quotations: only drafts can be deleted.
create policy quotations_select on public.quotations
  for select to authenticated
  using (public.is_org_member(organization_id));

create policy quotations_insert on public.quotations
  for insert to authenticated
  with check (public.is_org_member(organization_id));

create policy quotations_update on public.quotations
  for update to authenticated
  using (public.is_org_member(organization_id))
  with check (public.is_org_member(organization_id));

create policy quotations_delete on public.quotations
  for delete to authenticated
  using (public.is_org_member(organization_id) and status = 'draft');

-- quotation_items (draft-only edits are enforced by trigger)
create policy quotation_items_select on public.quotation_items
  for select to authenticated
  using (public.is_org_member(organization_id));

create policy quotation_items_insert on public.quotation_items
  for insert to authenticated
  with check (public.is_org_member(organization_id));

create policy quotation_items_update on public.quotation_items
  for update to authenticated
  using (public.is_org_member(organization_id))
  with check (public.is_org_member(organization_id));

create policy quotation_items_delete on public.quotation_items
  for delete to authenticated
  using (public.is_org_member(organization_id));

-- Read-only tenant tables
create policy quote_events_select on public.quote_events
  for select to authenticated
  using (public.is_org_member(organization_id));

create policy follow_ups_select on public.follow_ups
  for select to authenticated
  using (public.is_org_member(organization_id));

create policy subscriptions_select on public.subscriptions
  for select to authenticated
  using (public.is_org_member(organization_id));

create policy activities_select on public.activities
  for select to authenticated
  using (public.is_org_member(organization_id));
