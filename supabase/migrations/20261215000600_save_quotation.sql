-- Atomic save of a draft quotation and its line items.
--
-- SECURITY INVOKER on purpose: it runs as the calling member, so Row Level
-- Security, the composite foreign keys and the draft-only triggers all apply
-- exactly as they would to individual statements. The function only adds
-- atomicity (quote + items change together or not at all).
create function public.save_quotation(
  p_organization_id uuid,
  p_quotation_id uuid,
  p_quote jsonb,
  p_items jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid := p_quotation_id;
  v_count integer;
begin
  if jsonb_typeof(p_items) <> 'array' then
    raise exception 'items must be an array' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 100 then
    raise exception 'a quotation can have at most 100 line items' using errcode = '22023';
  end if;

  if v_id is null then
    insert into public.quotations (
      organization_id, customer_id, title, issue_date, expiry_date,
      notes, terms, internal_notes, discount_type, discount_value
    )
    values (
      p_organization_id,
      (p_quote ->> 'customer_id')::uuid,
      coalesce(p_quote ->> 'title', ''),
      coalesce((p_quote ->> 'issue_date')::date, current_date),
      (p_quote ->> 'expiry_date')::date,
      coalesce(p_quote ->> 'notes', ''),
      coalesce(p_quote ->> 'terms', ''),
      coalesce(p_quote ->> 'internal_notes', ''),
      coalesce(p_quote ->> 'discount_type', 'none')::public.discount_type,
      coalesce((p_quote ->> 'discount_value')::numeric, 0)
    )
    returning id into v_id;
  else
    update public.quotations
      set customer_id = (p_quote ->> 'customer_id')::uuid,
          title = coalesce(p_quote ->> 'title', ''),
          issue_date = coalesce((p_quote ->> 'issue_date')::date, current_date),
          expiry_date = (p_quote ->> 'expiry_date')::date,
          notes = coalesce(p_quote ->> 'notes', ''),
          terms = coalesce(p_quote ->> 'terms', ''),
          internal_notes = coalesce(p_quote ->> 'internal_notes', ''),
          discount_type = coalesce(p_quote ->> 'discount_type', 'none')::public.discount_type,
          discount_value = coalesce((p_quote ->> 'discount_value')::numeric, 0)
      where id = v_id
        and organization_id = p_organization_id
        and status = 'draft';
    get diagnostics v_count = row_count;
    if v_count = 0 then
      -- Missing, another tenant's (hidden by RLS), or no longer a draft.
      raise exception 'draft quotation not found' using errcode = 'P0002', hint = 'not_found';
    end if;

    delete from public.quotation_items where quotation_id = v_id;
  end if;

  insert into public.quotation_items (
    organization_id, quotation_id, position, description, quantity, unit,
    unit_price, discount_percent, tax_rate
  )
  select
    p_organization_id,
    v_id,
    (item.ordinality - 1)::integer,
    item.value ->> 'description',
    (item.value ->> 'quantity')::numeric,
    coalesce(item.value ->> 'unit', ''),
    (item.value ->> 'unit_price')::numeric,
    coalesce((item.value ->> 'discount_percent')::numeric, 0),
    coalesce((item.value ->> 'tax_rate')::numeric, 0)
  from jsonb_array_elements(p_items) with ordinality as item(value, ordinality);

  return v_id;
end;
$$;

revoke execute on function public.save_quotation(uuid, uuid, jsonb, jsonb) from public, anon;
grant execute on function public.save_quotation(uuid, uuid, jsonb, jsonb) to authenticated, service_role;
