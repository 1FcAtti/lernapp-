-- Synthetic rows only. Fixed ID avoids consuming a flashcard identity value.
begin;
set local lock_timeout = '2s';
do $test$
declare
 cid bigint=9007199254700000; actor uuid=public.single_user_id();
 stamp timestamptz; p public.user_flashcard_progress;
 op uuid=gen_random_uuid(); payload jsonb;
begin
 insert into public.flashcards(id,german,portuguese,category) overriding system value
 values(cid,'Test Abschluss '||op,'teste '||op,'Nomen');
 insert into public.user_flashcard_progress(user_id,flashcard_id,phase,next_review_at,phase1_correct_streak)
 values(actor,cid,5,now()-interval '1 hour',0);
 p=public.review_flashcard(cid,true,gen_random_uuid());
 if p.phase<>6 or p.mastered_at is not null or p.next_review_at<now()+interval '29 days' then raise exception 'failed promotion'; end if;
 p=public.review_flashcard(cid,true,gen_random_uuid());
 if p.mastered_at is not null then raise exception 'early completion'; end if;
 update public.user_flashcard_progress set next_review_at=now()-interval '1 minute'
 where user_id=actor and flashcard_id=cid;
 stamp=clock_timestamp()+interval '1 second';
 payload=jsonb_build_array(jsonb_build_object('kind','review','op_id',op,'correct',true,'progress',
  (to_jsonb(p)-'mastered_at')||jsonb_build_object('updated_at',stamp,'last_reviewed_at',stamp,'next_review_at',stamp+interval '30 days','correct_count',p.correct_count+1)));
 perform public.sync_offline_progress(payload);
 perform public.sync_offline_progress(payload);
 select * into strict p from public.user_flashcard_progress where flashcard_id=cid and user_id=actor;
 if p.mastered_at is distinct from stamp or p.phase<>6 or p.correct_count<>3
 or (select count(*) from public.user_review_events where flashcard_id=cid and user_id=actor)<>3
 then raise exception 'failed sync or duplicate';end if;
 p=public.review_flashcard(cid,false,gen_random_uuid());
 if p.mastered_at is distinct from stamp or p.phase<>6 then raise exception 'completion lost';end if;
end $test$;
rollback;
