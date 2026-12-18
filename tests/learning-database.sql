-- Run against the verified trainer project. Every QA write is rolled back.
begin;
select set_config('trainer.qa_before',(select md5(jsonb_agg(to_jsonb(p) order by user_id,flashcard_id)::text) from public.user_flashcard_progress p),true);
insert into public.flashcards(id,german,portuguese,category,example_de,example_pt)
values(-9900301,'Phase-1-QA','teste fase um','QA','Nur im Rollback.','Somente em rollback.'),
(-9900302,'Neue Karte QA','cartão novo QA','QA','Nur im Rollback.','Somente em rollback.');
set local role service_role;
do $$
declare p public.user_flashcard_progress; p2 public.user_flashcard_progress; actor uuid=public.single_user_id();
 op uuid=gen_random_uuid(); response jsonb; payload jsonb; stamp timestamptz=clock_timestamp()-interval '2 minutes'; saved jsonb;
begin
 p=public.review_flashcard(-9900301,false,gen_random_uuid());
 assert p.phase=1 and p.phase1_correct_streak=0 and p.next_review_at<=clock_timestamp();
 p=public.review_flashcard(-9900301,true,op);
 assert p.phase=1 and p.phase1_correct_streak=1;
 assert p.next_review_at-p.last_reviewed_at=interval '30 minutes';
 p2=public.review_flashcard(-9900301,true,op);assert to_jsonb(p2)=to_jsonb(p),'Idempotent review';
 p2=public.review_flashcard(-9900301,true,gen_random_uuid());
 assert p2.phase=1 and p2.next_review_at=p.next_review_at and p2.phase1_correct_streak=1,'Early success cannot bypass 30m';
 p=public.review_flashcard(-9900301,false,gen_random_uuid());
 assert p.phase=1 and p.phase1_correct_streak=0 and p.next_review_at<=clock_timestamp();
 p=public.review_flashcard(-9900301,true,gen_random_uuid());
 -- Move ONLY the rollback fixture's timer forward as if 30 minutes had passed.
 update public.user_flashcard_progress set next_review_at=clock_timestamp()-interval '1 second' where flashcard_id=-9900301;
 p=public.review_flashcard(-9900301,true,gen_random_uuid());
 assert p.phase=2 and p.phase1_correct_streak=0;
 assert p.next_review_at-p.last_reviewed_at=interval '24 hours';
 p=public.review_flashcard(-9900301,false,gen_random_uuid());
 assert p.phase=1 and p.next_review_at-p.last_reviewed_at=interval '24 hours','Phase 2 wrong cooldown unchanged';
 -- New offline row persists the first success + timer together.
 payload=jsonb_build_object('user_id',actor,'flashcard_id',-9900302,'phase',1,'phase1_correct_streak',1,'next_review_at',stamp+interval '30 minutes','last_reviewed_at',stamp,'first_seen_at',stamp,'correct_count',1,'incorrect_count',0,'created_at',stamp,'updated_at',stamp);
 op=gen_random_uuid();
 response=public.sync_offline_progress(jsonb_build_array(jsonb_build_object('kind','review','op_id',op,'correct',true,'progress',payload)));
 assert (response->0->'progress'->>'phase1_correct_streak')::int=1;
 assert (response->0->'progress'->>'next_review_at')::timestamptz=stamp+interval '30 minutes';
 saved=response->0->'progress';
 response=public.sync_offline_progress(jsonb_build_array(jsonb_build_object('kind','review','op_id',op,'correct',true,'progress',payload)));
 assert response->0->'progress'=saved;
 payload=payload||jsonb_build_object('phase1_correct_streak',0,'last_reviewed_at',stamp-interval '1 minute','updated_at',stamp-interval '1 minute');
 response=public.sync_offline_progress(jsonb_build_array(jsonb_build_object('kind','review','op_id',gen_random_uuid(),'correct',false,'progress',payload)));
 assert not (response->0->>'accepted')::boolean and response->0->'progress'=saved,'Stale device must not reset streak/timer';
 -- Old offline queues (without new field) remain syncable and cannot erase it.
 payload=(payload-'phase1_correct_streak')||jsonb_build_object('last_reviewed_at',stamp+interval '1 minute','updated_at',stamp+interval '1 minute');
 response=public.sync_offline_progress(jsonb_build_array(jsonb_build_object('kind','review','op_id',gen_random_uuid(),'correct',true,'progress',payload)));
 assert (response->0->'progress'->>'phase1_correct_streak')::int=1;
 assert not has_function_privilege('anon','public.sync_offline_progress(jsonb)','EXECUTE');
 assert not has_function_privilege('authenticated','public.review_flashcard(bigint,boolean,uuid,uuid)','EXECUTE');
 assert (select md5(jsonb_agg(to_jsonb(real_row) order by user_id,flashcard_id)::text) from public.user_flashcard_progress real_row where flashcard_id not in(-9900301,-9900302))=current_setting('trainer.qa_before'),'Real progress changed';
end $$;
rollback;
select 'passed: phase1, 30min, second success, reset, phase2 unchanged, offline streak, LWW, old queues, permissions. All QA rows rolled back.' as result;
