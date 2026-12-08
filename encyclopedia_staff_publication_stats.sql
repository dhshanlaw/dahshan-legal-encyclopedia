-- Live per-staff totals and Cairo calendar-day counts; no records are reset or deleted.
begin;
create or replace function encyclopedia_internal.staff_publication_stats()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  t timestamptz := clock_timestamp();
  cairo_day date := (t at time zone 'Africa/Cairo')::date;
  result jsonb;
begin
  if not exists (
    select 1 from public.profiles p
    where p.id=uid and p.active and p.role in ('admin','lawyer')
  ) then
    raise exception 'STAFF_REQUIRED' using errcode='42501';
  end if;

  with publications as (
    select w.publisher_id as id, max(w.publisher_name) as name,
           count(*)::integer as published,
           count(*) filter (where (w.published_at at time zone 'Africa/Cairo')::date=cairo_day)::integer as today
    from public.encyclopedia_work w
    join public.publication_state p on p.legislation_id=w.legislation_id and p.published
    where w.publisher_id is not null
    group by w.publisher_id
  ), reservations as (
    select w.owner_id as id, max(w.owner_name) as name, count(*)::integer as working
    from public.encyclopedia_work w
    join public.publication_state p on p.legislation_id=w.legislation_id and not p.published
    where w.owner_id is not null and w.expires_at>t
    group by w.owner_id
  ), staff_ids as (
    select p.id from public.profiles p where p.active and p.role in ('admin','lawyer')
    union select id from publications
    union select id from reservations
  ), staff as (
    select i.id,coalesce(nullif(p.display_name,''),b.name,r.name,'موظف') as name,
           coalesce(r.working,0) as working,coalesce(b.published,0) as published,coalesce(b.today,0) as today
    from staff_ids i
    left join public.profiles p on p.id=i.id
    left join publications b on b.id=i.id
    left join reservations r on r.id=i.id
  )
  select jsonb_build_object(
    'day',cairo_day::text,
    'server_now',t,
    'next_midnight',(cairo_day+1)::timestamp at time zone 'Africa/Cairo',
    'staff',coalesce((select jsonb_agg(to_jsonb(s) order by s.today desc,s.published desc,s.name,s.id) from staff s),'[]'::jsonb),
    'unattributed',(select count(*) from public.publication_state p left join public.encyclopedia_work w on w.legislation_id=p.legislation_id where p.published and w.publisher_id is null)
  ) into result;
  return result;
end $$;
revoke all on function encyclopedia_internal.staff_publication_stats() from public,anon,authenticated;
grant execute on function encyclopedia_internal.staff_publication_stats() to authenticated;
create or replace function public.encyclopedia_staff_publication_stats()
returns jsonb language sql security invoker set search_path=''
as $$ select encyclopedia_internal.staff_publication_stats() $$;
revoke all on function public.encyclopedia_staff_publication_stats() from public,anon,authenticated;
grant execute on function public.encyclopedia_staff_publication_stats() to authenticated;
commit;
