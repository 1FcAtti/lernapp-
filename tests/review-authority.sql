begin;
-- Run inside a transaction only; all rows use reserved IDs, never a sequence.
do $test$
declare
 actor uuid:=public.single_user_id(); base bigint:=9007199254630000;
 i int; cid bigint; ev uuid; ev2 uuid; r jsonb; msg jsonb; before_row jsonb;
 row1 public.user_flashcard_progress; row2 public.user_flashcard_progress;
 since timestamptz:=clock_timestamp(); result record; n integer;
begin
 for i in 1..9 loop
  cid:=base+i;
  insert into public.flashcards(id,german,portuguese,category) overriding system value
    values(cid,'Nur Test '||gen_random_uuid(),'teste '||gen_random_uuid(),'Nomen');
  insert into public.user_flashcard_progress(user_id,flashcard_id,phase,next_review_at,correct_count,incorrect_count,phase1_correct_streak)
    values(actor,cid,case when i<=6 then i when i=7 then 5 when i=8 then 6 else 1 end,
    clock_timestamp()-interval '2 days',11,4,case when i=1 then 1 else 0 end);
 end loop;
 for i in 1..6 loop
  cid:=base+i;ev:=gen_random_uuid();
  msg:=jsonb_build_object('op_id',ev,'correct',false,'kind','review','clock','server','base_reviewed_at',null,
   'progress',jsonb_build_object('user_id',actor,'flashcard_id',cid,'phase',1,'correct_count',0,
    'next_review_at',now(),'mastered_at',now(),'phase1_correct_streak',1));
  if i%2=1 then r:=public.sync_offline_progress(jsonb_build_array(msg));
  else row1:=public.review_flashcard(cid,false,ev);end if;
  select * into strict row1 from public.user_flashcard_progress where user_id=actor and flashcard_id=cid;
  if row1.phase<>greatest(i-1,1) or row1.correct_count<>11 or row1.incorrect_count<>5 or
    row1.phase1_correct_streak<>0 or row1.mastered_at is not null or
    row1.next_review_at-row1.last_reviewed_at<>(array[0,1,2,5,10,15])[i]*interval '24 hours'
   then raise exception 'wrong phase %',i;end if;
  -- The same logical rating through the alternate entrance, then a stale open tab.
  row2:=public.review_flashcard(cid,false,ev);
  r:=public.sync_offline_progress(jsonb_build_array(msg,msg||jsonb_build_object('op_id',gen_random_uuid())));
  if row2 is distinct from row1 or r->0->>'outcome'<>'duplicate' or r->1->>'outcome'<>'stale'
    or (select count(*) from public.user_review_events where flashcard_id=cid)<>1
    or r->1->'progress'<>to_jsonb(row1) then raise exception 'duplicate/stale %',i; end if;
 end loop;
 cid:=base+7;
 row1:=public.review_flashcard(cid,true,gen_random_uuid());
 if row1.phase<>6 or row1.mastered_at is not null then raise exception '5 to 6'; end if;
 row2:=public.review_flashcard(cid,true,gen_random_uuid());
 if row2.mastered_at is not null or row2.next_review_at<>row1.next_review_at then raise exception 'early mastery'; end if;
 cid:=base+8;
 row1:=public.review_flashcard(cid,true,gen_random_uuid());
 if row1.phase<>6 or row1.mastered_at is null then raise exception 'mastery'; end if;
 cid:=base+9;ev:=gen_random_uuid();ev2:=gen_random_uuid();
 msg:=jsonb_build_object('op_id',ev,'correct',true,'kind','review','base_reviewed_at',null,
  'progress',jsonb_build_object('user_id',actor,'flashcard_id',cid,'updated_at',since-interval '35 minutes'));
 r:=public.sync_offline_progress(jsonb_build_array(msg,
    msg||jsonb_build_object('op_id',ev2,'parent_id',ev,'progress',(msg->'progress')||jsonb_build_object('updated_at',since-interval '2 minutes'))));
 if r->0->'progress'->>'phase1_correct_streak'<>'1' or r->1->'progress'->>'phase'<>'2'
  or (r->1->'progress'->>'next_review_at')::timestamptz<>since+interval '23 hours 58 minutes' then raise exception 'offline chain';end if;
 -- A malformed second item must roll the first one back, too.
 begin
  perform public.sync_offline_progress(jsonb_build_array(msg||jsonb_build_object('clock','server','parent_id',ev2,'op_id',gen_random_uuid()),'{}'::jsonb));
  raise exception 'expected rejection';
 exception when others then if sqlerrm<>'Invalid event' then raise;end if;end;
 if (select count(*) from public.user_review_events where flashcard_id=cid)<>2 then raise exception 'not atomic';end if;
 if has_function_privilege('anon','public.sync_offline_progress(jsonb)','EXECUTE') or
   has_function_privilege('authenticated','public.review_flashcard(bigint,boolean,uuid,uuid)','EXECUTE') then raise exception 'role';end if;
end $test$;
rollback;
