-- Additive Offline-PWA extension. No seed/reset or card/progress data migration.
-- Retain user/card immutability. Explicit timestamps are accepted only from the
-- trusted service_role sync RPC; old online RPCs still get server timestamps.
create or replace function public.touch_progress() returns trigger
language plpgsql set search_path='' as $$
begin
 if (new.user_id,new.flashcard_id) is distinct from (old.user_id,old.flashcard_id) then
  raise exception 'Progress ownership and card ID are immutable';
 end if;
 if current_user='service_role' and current_setting('trainer.offline_sync',true)='on' then
  if new.updated_at<old.updated_at or new.updated_at>clock_timestamp()+interval '5 minutes' then
   raise exception 'Invalid offline timestamp';
  end if;
 else new.updated_at=clock_timestamp();
 end if;
 return new;
end $$;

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
   if exists(select 1 from public.user_review_events where user_id=actor and event_id=op and flashcard_id<>cid) then raise exception 'Event belongs to another card'; end if;
   if not exists(select 1 from public.user_review_events where user_id=actor and event_id=op) then
    if not exists_row then
     insert into public.user_flashcard_progress(user_id,flashcard_id,phase,next_review_at,last_reviewed_at,first_seen_at,correct_count,incorrect_count,created_at,updated_at)
     values(actor,cid,(r->>'phase')::smallint,(r->>'next_review_at')::timestamptz,stamp,coalesce((r->>'first_seen_at')::timestamptz,stamp),(r->>'correct_count')::int,(r->>'incorrect_count')::int,coalesce((r->>'created_at')::timestamptz,stamp),stamp)
     on conflict(user_id,flashcard_id) do nothing;
     accepted=found;
    end if;
    -- Row lock + strict timestamp predicate: a stale upload can never overwrite
    -- a newer server record. Equal timestamps keep the server record.
    update public.user_flashcard_progress set phase=(r->>'phase')::smallint,
     next_review_at=(r->>'next_review_at')::timestamptz,last_reviewed_at=stamp,
     first_seen_at=coalesce(first_seen_at,(r->>'first_seen_at')::timestamptz,stamp),
     correct_count=(r->>'correct_count')::int,incorrect_count=(r->>'incorrect_count')::int,updated_at=stamp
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
