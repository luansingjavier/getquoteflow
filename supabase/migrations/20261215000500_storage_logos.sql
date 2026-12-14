-- Organization logos. Objects live at "<organization_id>/<file>" in a public
-- bucket (logos appear on customer-facing quotes and PDFs). Only owners and
-- admins of the organization named by the first path segment may write.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'logos', 'logos', true, 1048576,
  array['image/png', 'image/jpeg', 'image/webp']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Parses the organization id from an object path; null when it is not a uuid.
create function public.logo_path_org(p_name text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
begin
  return split_part(p_name, '/', 1)::uuid;
exception when others then
  return null;
end;
$$;

revoke execute on function public.logo_path_org(text) from public, anon;
grant execute on function public.logo_path_org(text) to authenticated, service_role;

create policy logos_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'logos' and public.is_org_admin(public.logo_path_org(name)));

create policy logos_update on storage.objects
  for update to authenticated
  using (bucket_id = 'logos' and public.is_org_admin(public.logo_path_org(name)))
  with check (bucket_id = 'logos' and public.is_org_admin(public.logo_path_org(name)));

create policy logos_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'logos' and public.is_org_admin(public.logo_path_org(name)));

-- Needed for upsert and listing by the uploader; public reads go through the
-- bucket's public URL and do not use this policy.
create policy logos_select on storage.objects
  for select to authenticated
  using (bucket_id = 'logos' and public.is_org_member(public.logo_path_org(name)));
