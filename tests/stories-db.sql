-- No production record survives this test. Pick a real due or simulated-due row only inside rollback.
begin;
do $test$
declare actor uuid=public.single_user_id(); f bigint; p public.user_flashcard_progress; v uuid=gen_random_uuid(); o jsonb; stamp timestamptz;
begin
 select flashcard_id into strict f from public.user_flashcard_progress where phase=6 and mastered_at is null and user_id=actor limit 1 for update;
 update public.user_flashcard_progress set next_review_at=now()+interval '1 day' where flashcard_id=f and user_id=actor;
 p=public.review_flashcard(f,true,v);
 if p.mastered_at is not null then raise exception 'early mastery';end if;
 update public.user_flashcard_progress set next_review_at=now()-interval '1 day' where flashcard_id=f and user_id=actor;
 stamp=clock_timestamp()+interval '1 second';
 o=jsonb_build_object('kind','review','correct',true,'op_id',gen_random_uuid(),'progress',
   to_jsonb(p)||jsonb_build_object('updated_at',stamp,'last_reviewed_at',stamp,'next_review_at',stamp+interval '30 days','correct_count',p.correct_count+1));
 perform public.sync_offline_progress(jsonb_build_array(o));
 select * into p from public.user_flashcard_progress where flashcard_id=f and user_id=actor;
 if p.mastered_at is distinct from stamp or p.phase<>6 then raise exception 'offline mastery'; end if;
 perform public.sync_offline_progress(jsonb_build_array(o));
 p=public.review_flashcard(f,false,gen_random_uuid());
 if p.mastered_at is distinct from stamp or p.phase<>6 then raise exception 'lost mastery';end if;
 select flashcard_id into strict f from public.user_flashcard_progress where phase=5 and user_id=actor limit 1 for update;
 update public.user_flashcard_progress set next_review_at=now()-interval '1 day' where flashcard_id=f and user_id=actor;
 p=public.review_flashcard(f,true,gen_random_uuid());
 if p.phase<>6 or p.mastered_at is not null then raise exception 'premature'; end if;
 update public.user_flashcard_progress set next_review_at=now()-interval '1 day' where flashcard_id=f and user_id=actor;
 p=public.review_flashcard(f,true,gen_random_uuid());
 if p.phase<>6 or p.mastered_at is null then raise exception 'not mastered';end if;
end $test$;
set local role service_role;
do $test$
declare w uuid=gen_random_uuid();sid uuid=gen_random_uuid();cid uuid=gen_random_uuid(); c jsonb;r jsonb; f bigint;
begin
 perform public.trainer_change(gen_random_uuid(),'save',jsonb_build_object('id',sid,'title','Teste','text','A bola caiu.','words','[]'::jsonb));
 perform public.trainer_change(gen_random_uuid(),'delete',jsonb_build_object('id',sid));
 if exists(select from public.trainer_stories where id=sid) then raise exception 'delete failed';end if;
 perform public.trainer_change(gen_random_uuid(),'remember',jsonb_build_object('id',w,'lemma','padaria','german','Bäckerei'));
 perform public.trainer_change(gen_random_uuid(),'remember',jsonb_build_object('id',gen_random_uuid(),'lemma','A Padaria','german','Bäckerei'));
 if (select count(*) from public.trainer_wordlist where key='padaria')<>1 then raise exception 'duplicate'; end if;
 if not public.trainer_word_exists('chave') or not public.trainer_word_exists('falar') then raise exception 'dedup'; end if;
 c=jsonb_build_object('id',w,'portuguese','a padaria','german','Bäckerei','category','Nomen','examples','[{"pt":"A padaria está aberta.","de":"Die Bäckerei ist geöffnet."}]'::jsonb,'conjugation','[]'::jsonb);
 r=public.trainer_confirm(cid,jsonb_build_array(c)); f=(r#>>'{added,0,card}')::bigint;
 if f is null or not exists(select from public.user_flashcard_progress where flashcard_id=f and phase=1 and mastered_at is null and phase1_correct_streak=0 and next_review_at<=clock_timestamp()) then raise exception 'phase1 failed';end if;
 if public.trainer_confirm(cid,jsonb_build_array(c))<>r or exists(select from public.trainer_wordlist where id=w) then raise exception 'receipt';end if;
 if not public.trainer_reserve(gen_random_uuid(),'story',1,2,3) or public.trainer_reserve(gen_random_uuid(),'cards',1,2,3) then raise exception 'quota';end if;
end $test$;
rollback;
