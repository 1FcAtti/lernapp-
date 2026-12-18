-- Incremental migration, applied only to SUPABASE_PROJECT_REF.
-- No card/progress/event/import rows are deleted, reset, or reseeded.
-- Preserve the UUID of Adrian's existing account without depending on Auth thereafter.
do $$
declare fixed_id uuid;
begin
  if to_regprocedure('public.single_user_id()') is not null then
    execute 'select public.single_user_id()' into fixed_id;
  else
    select id into strict fixed_id from auth.users where lower(email)='learner@example.invalid';
  end if;
  if exists(select 1 from public.user_flashcard_progress where user_id<>fixed_id)
    or exists(select 1 from public.user_review_events where user_id<>fixed_id)
    or exists(select 1 from public.user_legacy_imports where user_id<>fixed_id) then
    raise exception 'Other users have learning data. Stop and preserve it for an explicit migration.';
  end if;
  execute format('create or replace function public.single_user_id() returns uuid language sql immutable parallel safe set search_path='''' as %L', 'select '||quote_literal(fixed_id)||'::uuid');
end $$;

comment on function public.single_user_id() is 'Permanent Adrian identity. NEVER replace this UUID during deployments or content imports.';
revoke all on function public.single_user_id() from public,anon,authenticated;
grant execute on function public.single_user_id() to service_role;

-- Keep the Auth reference but prevent account deletion from cascading to learning data.
alter table public.user_flashcard_progress add constraint progress_owner_restrict foreign key(user_id) references auth.users(id) on delete restrict;
alter table public.user_review_events add constraint review_owner_restrict foreign key(user_id) references auth.users(id) on delete restrict;
alter table public.user_legacy_imports add constraint import_owner_restrict foreign key(user_id) references auth.users(id) on delete restrict;
alter table public.user_flashcard_progress drop constraint user_flashcard_progress_user_id_fkey;
alter table public.user_review_events drop constraint user_review_events_user_id_fkey;
alter table public.user_legacy_imports drop constraint user_legacy_imports_user_id_fkey;
alter table public.user_flashcard_progress add constraint fixed_progress_user check(user_id=public.single_user_id());
alter table public.user_review_events add constraint fixed_review_user check(user_id=public.single_user_id());
alter table public.user_legacy_imports add constraint fixed_import_user check(user_id=public.single_user_id());

-- RLS remains enabled and existing read policies remain in place.
-- No anonymous grants. No SECURITY DEFINER functions. Public clients cannot write.
revoke insert,update,delete,truncate,references,trigger on public.user_flashcard_progress,public.user_review_events,public.user_legacy_imports from anon,authenticated;

create or replace function public.single_user_profile() returns jsonb
language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('id',public.single_user_id(),'username','adrian','interval_days',array[1,2,5,10,15,30]);
$$;
revoke all on function public.single_user_profile() from public,anon,authenticated;
grant execute on function public.single_user_profile() to service_role;

-- Only the trusted backend (service_role) may call these fixed-profile functions.
-- All user identifiers, phase changes, counters and review dates are server-owned.
grant select on public.flashcards to service_role;
grant select,insert,update on public.user_flashcard_progress to service_role;
grant select,insert on public.user_review_events,public.user_legacy_imports to service_role;
create or replace function public.mark_flashcard_seen(p_flashcard_id bigint)
returns public.user_flashcard_progress language plpgsql security invoker set search_path='' as $$
declare p public.user_flashcard_progress; actor uuid=public.single_user_id();
begin
  insert into public.user_flashcard_progress(user_id,flashcard_id,first_seen_at)
    values(actor,p_flashcard_id,now()) on conflict(user_id,flashcard_id) do nothing;
  update public.user_flashcard_progress set first_seen_at=now()
    where user_id=actor and flashcard_id=p_flashcard_id and first_seen_at is null;
  select * into strict p from public.user_flashcard_progress where user_id=actor and flashcard_id=p_flashcard_id;
  return p;
end $$;

create or replace function public.review_flashcard(p_flashcard_id bigint,p_correct boolean,p_event_id uuid,p_test_id uuid default null)
returns public.user_flashcard_progress language plpgsql security invoker set search_path='' as $$
declare p public.user_flashcard_progress; actor uuid=public.single_user_id(); new_phase smallint;
  review_time timestamptz=now(); interval_days integer[]=array[1,2,5,10,15,30];
begin
  if p_correct is null or p_event_id is null then raise exception 'Assessment required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text||p_event_id::text,0));
  if exists(select 1 from public.user_review_events where user_id=actor and event_id=p_event_id and flashcard_id<>p_flashcard_id) then raise exception 'Event belongs to another card'; end if;
  insert into public.user_flashcard_progress(user_id,flashcard_id)
    values(actor,p_flashcard_id) on conflict(user_id,flashcard_id) do nothing;
  select * into strict p from public.user_flashcard_progress where user_id=actor and flashcard_id=p_flashcard_id for update;
  if exists(select 1 from public.user_review_events where user_id=actor and event_id=p_event_id) then return p; end if;
  new_phase=case when not p_correct then 1 when p.next_review_at<=review_time then least(p.phase+1,6) else p.phase end;
  update public.user_flashcard_progress set phase=new_phase,
    next_review_at=case when not p_correct or p.next_review_at<=review_time then review_time+make_interval(days=>interval_days[new_phase]) else p.next_review_at end,
    last_reviewed_at=review_time,first_seen_at=coalesce(first_seen_at,review_time),
    correct_count=correct_count+case when p_correct then 1 else 0 end,
    incorrect_count=incorrect_count+case when p_correct then 0 else 1 end
    where user_id=actor and flashcard_id=p_flashcard_id returning * into p;
  insert into public.user_review_events(user_id,event_id,flashcard_id,correct,phase_after,test_id)
    values(actor,p_event_id,p_flashcard_id,p_correct,p.phase,p_test_id);
  return p;
end $$;

create or replace function public.import_legacy_progress(p_source_key text,p_seen_ids bigint[],p_history jsonb)
returns integer language plpgsql security invoker set search_path='' as $$
declare n integer=0; actor uuid=public.single_user_id();
begin
  if p_source_key is null or length(p_source_key) not between 1 and 100 or p_seen_ids is null or cardinality(p_seen_ids)>10000
    or p_history is null or jsonb_typeof(p_history)<>'array' then raise exception 'Invalid import'; end if;
  if jsonb_array_length(p_history)>100 then raise exception 'Invalid import'; end if;
  insert into public.user_legacy_imports(user_id,source_key,seen_ids,legacy_history)
    values(actor,p_source_key,p_seen_ids,p_history) on conflict do nothing;
  if not found then return 0; end if;
  insert into public.user_flashcard_progress(user_id,flashcard_id,first_seen_at)
    select actor,id,now() from public.flashcards where id=any(p_seen_ids)
    on conflict(user_id,flashcard_id) do nothing;
  get diagnostics n=row_count;
  return n;
end $$;

revoke all on function public.mark_flashcard_seen(bigint),public.review_flashcard(bigint,boolean,uuid,uuid),public.import_legacy_progress(text,bigint[],jsonb) from public,anon,authenticated;
grant execute on function public.mark_flashcard_seen(bigint),public.review_flashcard(bigint,boolean,uuid,uuid),public.import_legacy_progress(text,bigint[],jsonb) to service_role;
