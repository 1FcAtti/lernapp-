-- Common review API for the Sites trainer and its island entry point.
-- No backfill: existing progress and historical events are never rewritten.
set local lock_timeout='3s';
alter table public.user_review_events add column if not exists srs jsonb;

-- Guard previously completed cards on unrelated writes. Only the RPC awards mastery.
create or replace function public.trainer_mastery() returns trigger
language plpgsql set search_path='' as $$
begin
 if old.mastered_at is not null then
  new.mastered_at:=old.mastered_at;
  new.phase:=6; new.phase1_correct_streak:=0; new.next_review_at:=old.next_review_at;
 end if;
 return new;
end $$;

-- Preserve the installed Edge API and pending v15 outboxes. Only event inputs
-- matter. Client phase, streak, next date, counters and mastery are never read.
create or replace function public.sync_offline_progress(p_changes jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 actor uuid:=public.single_user_id(); op uuid; cid bigint; item jsonb; meta jsonb;
 p public.user_flashcard_progress; prior public.user_review_events; test uuid;
 verdict boolean; stamp timestamptz; received timestamptz; next_at timestamptz;
 next_phase smallint; streak smallint; mastery timestamptz; due boolean;
 outcome text; facts jsonb; result jsonb:='[]'; days integer[]:=array[1,2,5,10,15,30];
begin
 if jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes)>100 then
  raise exception 'Invalid sync batch';
 end if;
 -- All writer paths acquire the same per-user lock before locking rows. Even
 -- overlapping batches in reverse order and two tabs retrying one ID serialize.
 perform pg_advisory_xact_lock(hashtextextended('trainer-reviews:'||actor::text,0));
 for item in select value from jsonb_array_elements(p_changes) loop
  meta:=item->'progress'; op:=(item->>'op_id')::uuid;
  cid:=(meta->>'flashcard_id')::bigint; test:=(item->>'test_id')::uuid;
  if op is null or cid is null or meta->>'user_id' is distinct from actor::text or
     coalesce(item->>'kind','') not in ('review','seen') then raise exception 'Invalid event'; end if;
  if item->>'kind'='review' and jsonb_typeof(item->'correct') is distinct from 'boolean' then
   raise exception 'Missing verdict';
  end if;
  received:=clock_timestamp();
  stamp:=case when item->>'clock'='server' then received else (meta->>'updated_at')::timestamptz end;
  if stamp is null or not isfinite(stamp) or stamp<'2020-01-01'::timestamptz or stamp>received+interval '5 minutes' then
   raise exception 'Invalid review time';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text||':'||cid::text,0));
  select * into p from public.user_flashcard_progress
   where user_id=actor and flashcard_id=cid for update;
  if not found then
   insert into public.user_flashcard_progress(user_id,flashcard_id,next_review_at)
    values(actor,cid,stamp) on conflict(user_id,flashcard_id) do nothing;
   select * into strict p from public.user_flashcard_progress
    where user_id=actor and flashcard_id=cid for update;
  end if;
  facts:=null;outcome:='applied';
  if item->>'kind'='seen' then
   if p.first_seen_at is null then
    update public.user_flashcard_progress set first_seen_at=stamp
     where user_id=actor and flashcard_id=cid returning * into p;
   end if;
  else
   verdict:=(item->>'correct')::boolean;
   select * into prior from public.user_review_events where user_id=actor and event_id=op;
   if found then
    if prior.flashcard_id<>cid or prior.correct<>verdict or prior.test_id is distinct from test then
     raise exception 'Event identifier already used for another answer';
    end if;
    outcome:='duplicate'; facts:=prior.srs;
   elsif (item ? 'parent_id' and not exists(
            select from public.user_review_events where user_id=actor and flashcard_id=cid
            and event_id=(item->>'parent_id')::uuid and reviewed_at=p.last_reviewed_at))
      or (not (item ? 'parent_id') and item ? 'base_reviewed_at' and
          (item->>'base_reviewed_at')::timestamptz is distinct from p.last_reviewed_at)
      or (item->>'clock' is distinct from 'server' and stamp<=p.last_reviewed_at) then
    -- An independent device already superseded this attempt. No phantom event
    -- or reward. Return current authoritative progress to resolve the outbox.
    outcome:='stale';
   else
    if item->>'clock'='server' then
     stamp:=greatest(clock_timestamp(),p.last_reviewed_at+interval '1 microsecond');
    end if;
    next_phase:=p.phase; next_at:=p.next_review_at; streak:=p.phase1_correct_streak;
    mastery:=p.mastered_at; due:=mastery is null and coalesce(next_at<=stamp,true);
    if mastery is null then
     if not verdict then
      next_phase:=greatest(p.phase-1,1);streak:=0;
      next_at:=case when p.phase=1 then stamp else stamp+days[next_phase]*interval '24 hours' end;
     elsif due then
      if p.phase=1 and streak=0 then
       streak:=1; next_at:=stamp+interval '30 minutes';
      elsif p.phase=1 then
       streak:=0; next_phase:=2; next_at:=stamp+interval '24 hours';
      else
       next_phase:=least(6,p.phase+1);streak:=0;
       next_at:=stamp+days[next_phase]*interval '24 hours';
       if p.phase=6 then mastery:=stamp; end if;
      end if;
     end if;
    end if;
    facts:=jsonb_build_object('before',p.phase,'previous_due',p.next_review_at,
     'previous_streak',p.phase1_correct_streak,'due',due,'next',next_at,'mastered',mastery is not null);
    update public.user_flashcard_progress set phase=next_phase,next_review_at=next_at,
     first_seen_at=coalesce(first_seen_at,stamp),last_reviewed_at=stamp,mastered_at=mastery,
     correct_count=correct_count+verdict::int,incorrect_count=incorrect_count+(not verdict)::int,
     phase1_correct_streak=streak
     where user_id=actor and flashcard_id=cid returning * into strict p;
    insert into public.user_review_events(user_id,event_id,flashcard_id,correct,phase_after,reviewed_at,test_id,srs)
     values(actor,op,cid,verdict,p.phase,stamp,test,facts);
   end if;
  end if;
  result:=result||jsonb_build_array(jsonb_build_object('op_id',op,'outcome',outcome,
    'accepted',outcome='applied','progress',to_jsonb(p),'before',facts->'before'));
 end loop;
 return result;
end $$;

-- Compatibility shim: the older direct review endpoint has no SRS rules.
create or replace function public.review_flashcard(p_flashcard_id bigint,p_correct boolean,p_event_id uuid,p_test_id uuid default null)
returns public.user_flashcard_progress language sql security invoker set search_path='' as $$
 select * from jsonb_populate_record(null::public.user_flashcard_progress,
  public.sync_offline_progress(jsonb_build_array(jsonb_build_object('kind','review','op_id',p_event_id,
   'clock','server','correct',p_correct,'test_id',p_test_id,'progress',jsonb_build_object(
    'flashcard_id',p_flashcard_id,'user_id',public.single_user_id()))))->0->'progress')
$$;
revoke all on function public.sync_offline_progress(jsonb), public.review_flashcard(bigint,boolean,uuid,uuid) from public,anon,authenticated;
grant execute on function public.sync_offline_progress(jsonb), public.review_flashcard(bigint,boolean,uuid,uuid) to service_role;
