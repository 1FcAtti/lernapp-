-- One-off supervised repair, NEVER part of an automatic app migration.
-- Execute in an explicit transaction after a read-only audit and private export.
-- SET LOCAL trainer.repair_manifest to the reviewed JSON array with id, event_id,
-- old_signature and target_phase. No personal IDs are stored in this repository.
-- Rehearse with ROLLBACK first. A stale selection aborts the entire operation.
set local lock_timeout='3s';
do $repair$
declare
 actor uuid:=public.single_user_id();
 requested jsonb:=current_setting('trainer.repair_manifest',true)::jsonb;
 item record;
 p public.user_flashcard_progress;
 e public.user_review_events;
 prev public.user_review_events;
 changed public.user_flashcard_progress;
 days integer[]:=array[1,2,5,10,15,30];
 fixed integer:=0;
begin
 if jsonb_typeof(requested) is distinct from 'array' or jsonb_array_length(requested)=0 then
  raise exception 'Missing approved candidate list';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('trainer-reviews:'||actor::text,0));
 for item in select * from jsonb_to_recordset(requested)
    as plan(id bigint,event_id uuid,old_signature text,target_phase int) order by id loop
  select * into strict p from public.user_flashcard_progress
   where user_id=actor and flashcard_id=item.id for update;
  select * into strict e from public.user_review_events
   where user_id=actor and flashcard_id=item.id and event_id=item.event_id;
  select * into strict prev from public.user_review_events
   where user_id=actor and flashcard_id=item.id and reviewed_at<e.reviewed_at
   order by reviewed_at desc limit 1;
  if md5(to_jsonb(p)::text) is distinct from item.old_signature
     or e.srs is not null or e.correct is not false or e.phase_after<>1
     or prev.phase_after not between 3 and 6
     or item.target_phase is distinct from prev.phase_after-1
     or p.phase<>1 or p.mastered_at is not null or p.phase1_correct_streak<>0
     or p.last_reviewed_at is distinct from e.reviewed_at
     or p.updated_at is distinct from e.reviewed_at
     or p.next_review_at is distinct from e.reviewed_at+interval '24 hours'
     or (select count(*) from public.user_review_events where user_id=actor and flashcard_id=item.id
        and reviewed_at>=prev.reviewed_at)<>2
     or (select count(*) filter(where correct)<>p.correct_count or count(*) filter(where not correct)<>p.incorrect_count
        from public.user_review_events where user_id=actor and flashcard_id=item.id) then
   raise exception 'Stale or ambiguous history: no correction made';
  end if;
  update public.user_flashcard_progress
   set phase=item.target_phase,next_review_at=e.reviewed_at+days[item.target_phase]*interval '24 hours'
   where user_id=actor and flashcard_id=item.id returning * into strict changed;
  if changed.phase<>item.target_phase or changed.next_review_at is distinct from e.reviewed_at+days[item.target_phase]*interval '24 hours'
   or to_jsonb(changed)-array['phase','next_review_at','updated_at'] is distinct from
      to_jsonb(p)-array['phase','next_review_at','updated_at'] then
   raise exception 'Unexpected progress mutation';
  end if;
  fixed:=fixed+1;
 end loop;
 if fixed<>jsonb_array_length(requested) then raise exception 'Count mismatch'; end if;
end $repair$;
