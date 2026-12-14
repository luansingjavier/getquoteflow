-- An organization's logo must live in its own storage folder. Without this an
-- admin could point logo_path at another organization's file (or any path).
alter table public.organizations
  add constraint organizations_logo_path_own_folder
  check (
    logo_path is null
    or logo_path ~ ('^' || id::text || '/logo-[0-9a-f-]{36}\.(png|jpg|webp)$')
  );
