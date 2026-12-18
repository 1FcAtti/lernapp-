-- Apply once, before stories.sql. Database-local, restricted rollback snapshot.
create schema if not exists trainer_archive;
revoke all on schema trainer_archive from public, anon, authenticated, service_role;
do $backup$
declare t text;
begin
 if public.single_user_id() <> '00000000-0000-4000-8000-000000000000'::uuid
   or not exists(select 1 from public.flashcards where id=13 and portuguese='falar')
   then raise exception 'Wrong trainer'; end if;
 lock table public.flashcards, public.user_flashcard_progress, public.user_review_events, public.user_legacy_imports in share mode;
 foreach t in array array['flashcards','user_flashcard_progress','user_review_events','user_legacy_imports'] loop
  execute format('create table trainer_archive.%I as select * from public.%I', t||'_before_stories_20261217',t);
  execute format('revoke all on trainer_archive.%I from public,anon,authenticated,service_role', t||'_before_stories_20261217');
  execute format('alter table trainer_archive.%I enable row level security', t||'_before_stories_20261217');
 end loop;
end $backup$;
create table trainer_archive.rpc_before_stories_20261217 as
 select proname,pg_get_functiondef(oid) definition from pg_proc
 where pronamespace='public'::regnamespace and proname in ('review_flashcard','mark_flashcard_seen','touch_progress','single_user_id','sync_offline_progress');
revoke all on trainer_archive.rpc_before_stories_20261217 from public,anon,authenticated,service_role;
alter table trainer_archive.rpc_before_stories_20261217 enable row level security;
