-- All temporary QA cards, progress and events are rolled back.
begin;
select set_config('trainer.qa_before',(select md5(jsonb_agg(to_jsonb(p) order by user_id,flashcard_id)::text) from public.user_flashcard_progress p),true);
insert into public.flashcards(id,german,portuguese,category,example_de,example_pt)
 values(-9900201,'Offline-Transaktionstest','teste offline','Nomen','Nur innerhalb ROLLBACK.','Somente em ROLLBACK.'),
 (-9900202,'Offline-Neukartentest','teste de cartão novo','Nomen','Nur innerhalb ROLLBACK.','Somente em ROLLBACK.');
set local role service_role;
do $$
declare actor uuid=public.single_user_id(); stamp timestamptz=now()-interval '3 minutes';
 op uuid=gen_random_uuid(); older uuid=gen_random_uuid(); newer uuid=gen_random_uuid();
 rowdata jsonb; changes jsonb; response jsonb; before_retry jsonb;
begin
 rowdata=jsonb_build_object('user_id',actor,'flashcard_id',-9900201,'phase',3,'next_review_at',stamp+interval '5 days','last_reviewed_at',stamp,'first_seen_at',stamp,'correct_count',2,'incorrect_count',0,'created_at',stamp,'updated_at',stamp);
 changes=jsonb_build_array(jsonb_build_object('kind','review','op_id',op,'correct',true,'progress',rowdata));
 response=public.sync_offline_progress(changes);
 assert (response->0->>'accepted')::boolean;
 assert (response->0->'progress'->>'phase')::int=1 and (response->0->'progress'->>'phase1_correct_streak')::int=1;
 assert (response->0->'progress'->>'correct_count')::int=1,'Ignore client counters';
 assert (response->0->'progress'->>'last_reviewed_at')::timestamptz=stamp,'Client review time must survive trigger';
 before_retry=response->0->'progress';
 response=public.sync_offline_progress(changes);
 assert response->0->'progress'=before_retry,'Retry must be an exact no-op';
 assert (select count(*) from public.user_review_events where user_id=actor and event_id=op)=1;
 -- Older device may not reset phase/counters/due date.
 rowdata=rowdata||jsonb_build_object('phase',1,'last_reviewed_at',stamp-interval '1 minute','updated_at',stamp-interval '1 minute');
 response=public.sync_offline_progress(jsonb_build_array(jsonb_build_object('kind','review','op_id',older,'correct',false,'progress',rowdata)));
 assert not (response->0->>'accepted')::boolean;
 assert response->0->'progress'=before_retry;
 -- An early correct event does not unlock phase 2 or import a spoofed phase.
 rowdata=rowdata||jsonb_build_object('phase',4,'correct_count',3,'last_reviewed_at',stamp+interval '1 minute','updated_at',stamp+interval '1 minute','next_review_at',stamp+interval '10 days');
 response=public.sync_offline_progress(jsonb_build_array(jsonb_build_object('kind','review','op_id',newer,'correct',true,'progress',rowdata)));
 assert (response->0->>'accepted')::boolean;
 assert (response->0->'progress'->>'phase')::int=1;
 assert response->0->'progress'->>'next_review_at'=before_retry->>'next_review_at';
 assert (response->0->'progress'->>'created_at')::timestamptz=(before_retry->>'created_at')::timestamptz;
 before_retry=response->0->'progress';
 -- A stale 'seen' action never touches review fields.
 response=public.sync_offline_progress(jsonb_build_array(jsonb_build_object('kind','seen','op_id',gen_random_uuid(),'progress',rowdata)));
 assert response->0->'progress'=before_retry;
 assert not exists(select 1 from public.user_flashcard_progress where flashcard_id=-9900202),'New card must have no seeded progress';
 assert not has_function_privilege('anon','public.sync_offline_progress(jsonb)','EXECUTE');
 assert not has_function_privilege('authenticated','public.sync_offline_progress(jsonb)','EXECUTE');
 assert (select md5(jsonb_agg(to_jsonb(p) order by user_id,flashcard_id)::text) from public.user_flashcard_progress p where flashcard_id not in(-9900201,-9900202))=current_setting('trainer.qa_before'),'Real progress changed';
end $$;
rollback;
select 'passed: event ordering, idempotency, authoritative phase, new card, seen merge, permissions; all fixtures rolled back' as offline_sync_test;
