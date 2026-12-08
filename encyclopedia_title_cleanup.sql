-- Idempotent cleanup of repeated whole titles; no law text or identifiers are changed.
begin;
create or replace function public.encyclopedia_clean_title(p_title text)
returns text language sql immutable strict security invoker set search_path = ''
as $$
 select case when normalized ~ '^(.+?)(?: \1)+$'
   then regexp_replace(normalized, '^(.+?)(?: \1)+$', '\1')
   else p_title end
 from (select regexp_replace(btrim(p_title), '[[:space:]]+', ' ', 'g') as normalized) s
$$;
create or replace function public.encyclopedia_title_before_save()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
 new.title := public.encyclopedia_clean_title(new.title);
 return new;
end
$$;
revoke execute on function public.encyclopedia_clean_title(text) from public, anon;
grant execute on function public.encyclopedia_clean_title(text) to authenticated;
revoke execute on function public.encyclopedia_title_before_save() from public, anon, authenticated;
drop trigger if exists encyclopedia_clean_title_before_save on public.encyclopedia_txt_imports;
create trigger encyclopedia_clean_title_before_save
 before insert or update of title on public.encyclopedia_txt_imports
 for each row execute function public.encyclopedia_title_before_save();
update public.encyclopedia_txt_imports
 set title=public.encyclopedia_clean_title(title)
 where title is distinct from public.encyclopedia_clean_title(title);
commit;
