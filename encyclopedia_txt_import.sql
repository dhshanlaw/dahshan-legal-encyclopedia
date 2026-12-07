begin;
create table public.encyclopedia_txt_imports (
 id text primary key default ('txt-' || gen_random_uuid()::text),
 title text not null check (length(btrim(title)) between 1 and 500),
 legislation_type text not null check (length(btrim(legislation_type)) between 1 and 100),
 law_number text not null default '' check (law_number ~ '^[0-9]{0,12}$'),
 law_year text not null default '' check (law_year = '' or law_year ~ '^[0-9]{4}$'),
 full_text text not null check (length(btrim(full_text)) > 0 and octet_length(full_text) <= 2097152),
 file_name text not null check (length(file_name) between 1 and 255),
 imported_by uuid not null default auth.uid(),
 imported_at timestamptz not null default now(),
 text_fingerprint text generated always as (md5(regexp_replace(btrim(full_text), '[[:space:]]+', ' ', 'g'))) stored unique
);
create unique index encyclopedia_txt_law_identity on public.encyclopedia_txt_imports (law_number, law_year) where legislation_type = 'قانون' and law_number <> '' and law_year <> '';
alter table public.encyclopedia_txt_imports enable row level security;
revoke all on public.encyclopedia_txt_imports from public, anon, authenticated;
grant select on public.encyclopedia_txt_imports to authenticated;
grant insert (title, legislation_type, law_number, law_year, full_text, file_name) on public.encyclopedia_txt_imports to authenticated;
create policy encyclopedia_txt_staff_read on public.encyclopedia_txt_imports for select to authenticated using (
 exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.active and p.role in ('admin','lawyer'))
);
create policy encyclopedia_txt_admin_insert on public.encyclopedia_txt_imports for insert to authenticated with check (
 imported_by=(select auth.uid()) and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.active and p.role='admin')
);
commit;
