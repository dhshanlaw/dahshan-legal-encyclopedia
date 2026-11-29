-- Central publication state. Run in the Supabase SQL editor once.
-- Add each authorized staff member's Auth user UUID to publication_staff.
-- Do not place service-role credentials in the website.
begin;
create table if not exists public.publication_staff (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.publication_staff enable row level security;
revoke all on public.publication_staff from anon, authenticated;
create table if not exists public.publication_state (
  legislation_id text primary key check (legislation_id ~ '^[A-Za-z0-9_-]{1,160}$'),
  published boolean not null,
  updated_at timestamptz not null default now()
);
alter table public.publication_state enable row level security;
revoke all on public.publication_state from anon, authenticated;
grant select on public.publication_state to anon, authenticated;
drop policy if exists publication_state_read on public.publication_state;
create policy publication_state_read on public.publication_state for select to anon, authenticated using (true);
create or replace function public.set_publication_state(p_id text,p_published boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not exists(select 1 from public.publication_staff where user_id=auth.uid()) then
    raise exception 'Not authorized' using errcode='42501';
  end if;
  insert into public.publication_state(legislation_id,published) values(p_id,p_published)
  on conflict (legislation_id) do update set published=excluded.published,updated_at=now();
end $$;
revoke all on function public.set_publication_state(text,boolean) from public,anon,authenticated;
grant execute on function public.set_publication_state(text,boolean) to authenticated;
-- Merge old browser markings without overwriting a later central decision.
create or replace function public.import_publication_state(p_ids text[])
returns integer language plpgsql security definer set search_path = ''
as $$
declare n integer;
begin
  if auth.uid() is null or not exists(select 1 from public.publication_staff where user_id=auth.uid()) then
    raise exception 'Not authorized' using errcode='42501';
  end if;
  if cardinality(p_ids)>2000 then raise exception 'Too many IDs'; end if;
  insert into public.publication_state(legislation_id,published)
    select distinct id,true from unnest(p_ids) as t(id)
    where id ~ '^[A-Za-z0-9_-]{1,160}$'
    on conflict (legislation_id) do nothing;
  get diagnostics n=row_count;
  return n;
end $$;
revoke all on function public.import_publication_state(text[]) from public,anon,authenticated;
grant execute on function public.import_publication_state(text[]) to authenticated;
commit;
-- To authorize a staff account after creating it in Auth:
-- insert into public.publication_staff(user_id) values ('AUTH-USER-UUID');
