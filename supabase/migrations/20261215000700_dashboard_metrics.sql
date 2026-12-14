-- Dashboard aggregates, computed in the database so they are exact (numeric)
-- and never truncated by API row limits.
--
-- SECURITY INVOKER: runs as the calling member, so Row Level Security limits
-- it to their own organization regardless of the id passed in.
-- Only quotations in the organization's current currency are summed; any
-- others are counted in other_currency_count instead of being mixed in.
create function public.dashboard_metrics(
  p_organization_id uuid,
  p_since timestamptz default null
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with org as (
    select o.currency from public.organizations o where o.id = p_organization_id
  ),
  scoped as (
    select q.status, q.total, q.created_at, q.currency = org.currency as same_currency
    from public.quotations q
    cross join org
    where q.organization_id = p_organization_id
      and (p_since is null or q.created_at >= p_since)
  ),
  by_status as (
    select s.status, count(*) as count, coalesce(sum(s.total) filter (where s.same_currency), 0) as total
    from scoped s
    group by s.status
  ),
  months as (
    select generate_series(
      date_trunc('month', now()) - interval '5 months',
      date_trunc('month', now()),
      interval '1 month'
    ) as month
  ),
  monthly as (
    select
      to_char(m.month, 'YYYY-MM') as month,
      coalesce(sum(q.total) filter (where q.status <> 'draft'), 0) as quoted,
      coalesce(sum(q.total) filter (where q.status = 'accepted'), 0) as accepted
    from months m
    cross join org
    left join public.quotations q
      on q.organization_id = p_organization_id
     and q.currency = org.currency
     and date_trunc('month', q.created_at) = m.month
    group by m.month
    order by m.month
  )
  select jsonb_build_object(
    'currency', (select currency from org),
    'by_status', coalesce(
      (select jsonb_agg(jsonb_build_object('status', b.status, 'count', b.count, 'total', b.total::text)) from by_status b),
      '[]'::jsonb
    ),
    'monthly', coalesce(
      (select jsonb_agg(jsonb_build_object('month', mo.month, 'quoted', mo.quoted::text, 'accepted', mo.accepted::text)) from monthly mo),
      '[]'::jsonb
    ),
    'other_currency_count', (select count(*) from scoped s where not s.same_currency)
  );
$$;

revoke execute on function public.dashboard_metrics(uuid, timestamptz) from public, anon;
grant execute on function public.dashboard_metrics(uuid, timestamptz) to authenticated, service_role;
