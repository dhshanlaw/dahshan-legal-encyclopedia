begin;
create schema if not exists encyclopedia_internal;
revoke all on schema encyclopedia_internal from public,anon,authenticated;
grant usage on schema encyclopedia_internal to authenticated;
create table public.encyclopedia_work (
 legislation_id text primary key references public.publication_state(legislation_id) on delete cascade,
 owner_id uuid, owner_name text, started_at timestamptz, expires_at timestamptz,
 publisher_id uuid, publisher_name text, published_at timestamptz
);
alter table public.encyclopedia_work enable row level security;
revoke all on public.encyclopedia_work from public,anon,authenticated;
grant select on public.encyclopedia_work to authenticated;
create policy encyclopedia_work_staff_read on public.encyclopedia_work for select to authenticated using (exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.active and p.role in ('admin','lawyer')));
create table public.encyclopedia_activity (
 event_id bigint generated always as identity primary key,
 legislation_id text not null, actor_id uuid not null, actor_name text not null,
 action text not null check(action in ('claim','extend','release','publish','unpublish')),
 occurred_at timestamptz not null default clock_timestamp()
);
alter table public.encyclopedia_activity enable row level security;
revoke all on public.encyclopedia_activity from public,anon,authenticated;
grant select on public.encyclopedia_activity to authenticated;
create policy encyclopedia_activity_staff_read on public.encyclopedia_activity for select to authenticated using (exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.active and p.role in ('admin','lawyer')));
create function encyclopedia_internal.work_action(p_id text,p_action text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); actor text; actor_role text; is_published boolean; w public.encyclopedia_work%rowtype; t timestamptz:=clock_timestamp(); op text;
begin
 select coalesce(nullif(p.display_name,''),'موظف'),p.role into actor,actor_role from public.profiles p where p.id=uid and p.active and p.role in ('admin','lawyer');
 if actor is null then raise exception 'STAFF_REQUIRED' using errcode='42501'; end if;
 if p_id is null or p_id !~ '^[A-Za-z0-9_-]{1,160}$' or p_action not in ('claim','extend','release') then raise exception 'INVALID_ACTION'; end if;
 insert into public.publication_state(legislation_id,published) values(p_id,false) on conflict do nothing;
 select published into is_published from public.publication_state where legislation_id=p_id for update;
 if is_published then raise exception 'ALREADY_PUBLISHED'; end if;
 select * into w from public.encyclopedia_work where legislation_id=p_id;
 if p_action='release' then
   if w.owner_id is null or w.expires_at<=t then return jsonb_build_object('ok',true); end if;
   if w.owner_id<>uid and actor_role<>'admin' then raise exception 'RESERVED_BY_OTHER'; end if;
   update public.encyclopedia_work set owner_id=null,owner_name=null,started_at=null,expires_at=null where legislation_id=p_id;
   op:='release';
 else
   if w.owner_id is not null and w.expires_at>t and w.owner_id<>uid then raise exception 'RESERVED_BY_OTHER'; end if;
   if p_action='extend' and (w.owner_id is distinct from uid or w.expires_at<=t) then raise exception 'RESERVATION_EXPIRED'; end if;
   op:=case when w.owner_id=uid and w.expires_at>t then 'extend' else 'claim' end;
   insert into public.encyclopedia_work(legislation_id,owner_id,owner_name,started_at,expires_at)
   values(p_id,uid,actor,t,t+interval '2 hours') on conflict(legislation_id) do update set owner_id=excluded.owner_id,owner_name=excluded.owner_name,started_at=case when public.encyclopedia_work.owner_id=uid and public.encyclopedia_work.expires_at>t then public.encyclopedia_work.started_at else t end,expires_at=excluded.expires_at;
 end if;
 insert into public.encyclopedia_activity(legislation_id,actor_id,actor_name,action) values(p_id,uid,actor,op);
 -- Public status row is the notification signal, with no employee details exposed.
 update public.publication_state set published=published where legislation_id=p_id;
 select * into w from public.encyclopedia_work where legislation_id=p_id;
 return jsonb_build_object('ok',true,'work',to_jsonb(w));
end $$;
revoke all on function encyclopedia_internal.work_action(text,text) from public,anon,authenticated;
grant execute on function encyclopedia_internal.work_action(text,text) to authenticated;
create function public.encyclopedia_work_action(p_id text,p_action text) returns jsonb language sql security invoker set search_path='' as $$ select encyclopedia_internal.work_action(p_id,p_action) $$;
revoke all on function public.encyclopedia_work_action(text,text) from public,anon,authenticated;
grant execute on function public.encyclopedia_work_action(text,text) to authenticated;
create function encyclopedia_internal.publication_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); actor text; w public.encyclopedia_work%rowtype; t timestamptz:=clock_timestamp();
begin
 if tg_op='UPDATE' then
   if new.legislation_id is distinct from old.legislation_id then raise exception 'ID_IMMUTABLE'; end if;
   if new.published is not distinct from old.published then return new; end if;
 elsif not new.published then return new;
 end if;
 select coalesce(nullif(p.display_name,''),'موظف') into actor from public.profiles p where p.id=uid and p.active and p.role in ('admin','lawyer');
 if actor is null then raise exception 'STAFF_REQUIRED' using errcode='42501'; end if;
 select * into w from public.encyclopedia_work where legislation_id=new.legislation_id;
 if w.owner_id is not null and w.expires_at>t and w.owner_id<>uid then raise exception 'RESERVED_BY_OTHER'; end if;
 return new;
end $$;
create trigger encyclopedia_publication_guard before insert or update on public.publication_state for each row execute function encyclopedia_internal.publication_guard();
create function encyclopedia_internal.publication_record() returns trigger language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); actor text;
begin
 if tg_op='UPDATE' then if new.published is not distinct from old.published then return new; end if;
 elsif not new.published then return new; end if;
 select coalesce(nullif(p.display_name,''),'موظف') into actor from public.profiles p where p.id=uid and p.active and p.role in ('admin','lawyer');
 if actor is null then raise exception 'STAFF_REQUIRED' using errcode='42501'; end if;
 insert into public.encyclopedia_work(legislation_id,publisher_id,publisher_name,published_at)
 values(new.legislation_id,case when new.published then uid end,case when new.published then actor end,case when new.published then clock_timestamp() end)
 on conflict(legislation_id) do update set owner_id=null,owner_name=null,started_at=null,expires_at=null,publisher_id=excluded.publisher_id,publisher_name=excluded.publisher_name,published_at=excluded.published_at;
 insert into public.encyclopedia_activity(legislation_id,actor_id,actor_name,action) values(new.legislation_id,uid,actor,case when new.published then 'publish' else 'unpublish' end);
 return new;
end $$;
create trigger encyclopedia_publication_record after insert or update on public.publication_state for each row execute function encyclopedia_internal.publication_record();
revoke all on function encyclopedia_internal.publication_guard() from public,anon,authenticated;
revoke all on function encyclopedia_internal.publication_record() from public,anon,authenticated;
commit;