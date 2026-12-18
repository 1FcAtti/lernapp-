-- Additive learning extension. Apply once, only to the verified trainer project.
-- No UPDATE of existing content/progress, no reinitialization, no new owner ID.
alter table public.user_flashcard_progress
 add column phase1_correct_streak smallint not null default 0
 check(phase1_correct_streak between 0 and 1 and (phase=1 or phase1_correct_streak=0));
alter table public.flashcards
 add column learning_content jsonb not null default '{}'::jsonb
 check(jsonb_typeof(learning_content)='object');
comment on column public.user_flashcard_progress.phase1_correct_streak is
 'Phase 1: 0 before first success, 1 during/after 30-minute wait. next_review_at is the persistent timer; existing timestamps are never changed by deployment.';
comment on column public.flashcards.learning_content is
 'Content-only metadata: kind, rule, explanation, overview table, practice_answer, accepted answers. No user state.';
create or replace function public.sync_offline_progress(p_changes jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare actor uuid=public.single_user_id(); change jsonb; r jsonb; p public.user_flashcard_progress;
 cid bigint; op uuid; stamp timestamptz; accepted boolean; exists_row boolean; result jsonb='[]';
begin
 if jsonb_typeof(p_changes)<>'array' or jsonb_array_length(p_changes)>100 then raise exception 'Invalid sync batch'; end if;
 perform set_config('trainer.offline_sync','on',true);
 for change in select value from jsonb_array_elements(p_changes) loop
  r=change->'progress';cid=(r->>'flashcard_id')::bigint;op=(change->>'op_id')::uuid;stamp=(r->>'updated_at')::timestamptz;
  if cid is null or op is null or stamp is null or stamp>clock_timestamp()+interval '5 minutes'
   or stamp<'2020-01-01'::timestamptz or change->>'kind' not in ('seen','review')
   or r->>'user_id' is distinct from actor::text then raise exception 'Invalid offline record'; end if;
  if not exists(select 1 from public.flashcards where id=cid) then raise exception 'Unknown card'; end if;
  -- Serialize insertion of missing rows as well as updates. Ordinary online RPCs
  -- also lock the row; INSERT ON CONFLICT and FOR UPDATE handle their races.
  perform pg_advisory_xact_lock(hashtextextended(actor::text||':'||cid::text,0));
  select * into p from public.user_flashcard_progress where user_id=actor and flashcard_id=cid for update;
  exists_row=found;accepted=false;
  if change->>'kind'='seen' then
   if not exists_row then
    insert into public.user_flashcard_progress(user_id,flashcard_id,first_seen_at,next_review_at,created_at,updated_at)
     values(actor,cid,stamp,stamp,stamp,stamp) on conflict(user_id,flashcard_id) do nothing;
   end if;
   -- Seen never replaces review fields from another device.
   update public.user_flashcard_progress set first_seen_at=stamp,updated_at=greatest(updated_at,stamp)
    where user_id=actor and flashcard_id=cid and first_seen_at is null;
   accepted=true;
  else
   if jsonb_typeof(change->'correct') is distinct from 'boolean'
    or (r->>'phase')::int not between 1 and 6
    or (r->>'correct_count')::int<0 or (r->>'incorrect_count')::int<0
    or r->>'phase' is null or r->>'correct_count' is null or r->>'incorrect_count' is null
    or r->>'next_review_at' is null or r->>'last_reviewed_at' is null
    or (r->>'last_reviewed_at')::timestamptz<>stamp then raise exception 'Invalid review fields'; end if;
   if r ? 'phase1_correct_streak' and ((r->>'phase1_correct_streak')::int not between 0 and 1
    or ((r->>'phase')::int<>1 and (r->>'phase1_correct_streak')::int<>0)) then raise exception 'Invalid phase 1 streak'; end if;
   if exists(select 1 from public.user_review_events where user_id=actor and event_id=op and flashcard_id<>cid) then raise exception 'Event belongs to another card'; end if;
   if not exists(select 1 from public.user_review_events where user_id=actor and event_id=op) then
    if not exists_row then
     insert into public.user_flashcard_progress(user_id,flashcard_id,phase,next_review_at,last_reviewed_at,first_seen_at,correct_count,incorrect_count,created_at,updated_at,phase1_correct_streak)
     values(actor,cid,(r->>'phase')::smallint,(r->>'next_review_at')::timestamptz,stamp,coalesce((r->>'first_seen_at')::timestamptz,stamp),(r->>'correct_count')::int,(r->>'incorrect_count')::int,coalesce((r->>'created_at')::timestamptz,stamp),stamp,coalesce((r->>'phase1_correct_streak')::smallint,0))
     on conflict(user_id,flashcard_id) do nothing;
     accepted=found;
    end if;
    -- Row lock + strict timestamp predicate: a stale upload can never overwrite
    -- a newer server record. Equal timestamps keep the server record.
    update public.user_flashcard_progress set phase=(r->>'phase')::smallint,
     next_review_at=(r->>'next_review_at')::timestamptz,last_reviewed_at=stamp,
     first_seen_at=coalesce(first_seen_at,(r->>'first_seen_at')::timestamptz,stamp),
     correct_count=(r->>'correct_count')::int,incorrect_count=(r->>'incorrect_count')::int,updated_at=stamp,
     phase1_correct_streak=case when (r->>'phase')::int<>1 then 0 else coalesce((r->>'phase1_correct_streak')::smallint,phase1_correct_streak) end
     where user_id=actor and flashcard_id=cid and updated_at<stamp;
    accepted=accepted or found;
    -- Preserve test history even if the other device won the card conflict.
    insert into public.user_review_events(user_id,event_id,flashcard_id,correct,phase_after,reviewed_at,test_id)
     values(actor,op,cid,(change->>'correct')::boolean,(r->>'phase')::smallint,stamp,(change->>'test_id')::uuid)
     on conflict(user_id,event_id) do nothing;
   end if;
  end if;
  select * into strict p from public.user_flashcard_progress where user_id=actor and flashcard_id=cid;
  result=result||jsonb_build_array(jsonb_build_object('op_id',op,'accepted',accepted,'progress',to_jsonb(p)));
 end loop;
 perform set_config('trainer.offline_sync','off',true);
 return result;
end $$;
revoke all on function public.sync_offline_progress(jsonb) from public,anon,authenticated;
grant execute on function public.sync_offline_progress(jsonb) to service_role;
comment on function public.sync_offline_progress(jsonb) is 'Fixed-user offline queue. Atomic LWW by updated_at, idempotent review events, no content writes.';

create or replace function public.review_flashcard(p_flashcard_id bigint,p_correct boolean,p_event_id uuid,p_test_id uuid default null)
returns public.user_flashcard_progress language plpgsql security invoker set search_path='' as $$
declare p public.user_flashcard_progress; actor uuid=public.single_user_id(); new_phase smallint; streak smallint; next_time timestamptz;
 review_time timestamptz=clock_timestamp(); interval_days integer[]=array[1,2,5,10,15,30];
begin
 if p_correct is null or p_event_id is null then raise exception 'Assessment required'; end if;
 perform pg_advisory_xact_lock(hashtextextended(actor::text||p_event_id::text,0));
 perform pg_advisory_xact_lock(hashtextextended(actor::text||':'||p_flashcard_id::text,0));
 if exists(select 1 from public.user_review_events where user_id=actor and event_id=p_event_id and flashcard_id<>p_flashcard_id) then raise exception 'Event belongs to another card'; end if;
 insert into public.user_flashcard_progress(user_id,flashcard_id,next_review_at)
 values(actor,p_flashcard_id,review_time) on conflict(user_id,flashcard_id) do nothing;
 select * into strict p from public.user_flashcard_progress where user_id=actor and flashcard_id=p_flashcard_id for update;
 if exists(select 1 from public.user_review_events where user_id=actor and event_id=p_event_id) then return p; end if;
 new_phase=p.phase;next_time=p.next_review_at;streak=p.phase1_correct_streak;
 if p.phase=1 then
  if not p_correct then streak=0;next_time=review_time;
  elsif p.next_review_at<=review_time then
   if streak=1 then new_phase=2;streak=0;next_time=review_time+interval '24 hours';
   else streak=1;next_time=review_time+interval '30 minutes'; end if;
  end if;
 else
  new_phase=case when not p_correct then 1 when p.next_review_at<=review_time then least(p.phase+1,6) else p.phase end;
  streak=0;
  if not p_correct or p.next_review_at<=review_time then next_time=review_time+make_interval(days=>interval_days[new_phase]); end if;
 end if;
 update public.user_flashcard_progress set phase=new_phase,phase1_correct_streak=streak,next_review_at=next_time,
 last_reviewed_at=review_time,first_seen_at=coalesce(first_seen_at,review_time),
 correct_count=correct_count+case when p_correct then 1 else 0 end,
 incorrect_count=incorrect_count+case when p_correct then 0 else 1 end
 where user_id=actor and flashcard_id=p_flashcard_id returning * into p;
 insert into public.user_review_events(user_id,event_id,flashcard_id,correct,phase_after,reviewed_at,test_id)
 values(actor,p_event_id,p_flashcard_id,p_correct,p.phase,review_time,p_test_id);
 return p;
end $$;
revoke all on function public.review_flashcard(bigint,boolean,uuid,uuid) from public,anon,authenticated;
grant execute on function public.review_flashcard(bigint,boolean,uuid,uuid) to service_role;
