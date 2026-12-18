-- Real database verification with isolated fixture cards; everything rolls back.
begin;
insert into public.flashcards(id,german,portuguese,category,example_de,example_pt)
values(-9900001,'QA Ausgangskarte','qa inicial','Nomen','Test.','Teste.');
set local role service_role;
do $$ declare p public.user_flashcard_progress; begin
  if public.single_user_id()<>'00000000-0000-4000-8000-000000000000'::uuid then raise exception 'Identity changed'; end if;
  select * into p from public.review_flashcard(-9900001,true,gen_random_uuid());
  if p.phase<>1 or p.phase1_correct_streak<>1 or p.next_review_at<>p.last_reviewed_at+interval '30 minutes' then raise exception 'Initial interval incorrect'; end if;
end $$;
reset role;
update public.user_flashcard_progress set next_review_at=now()-interval '1 second' where flashcard_id=-9900001;
set local role service_role;
do $$ declare p public.user_flashcard_progress; begin
  select * into p from public.review_flashcard(-9900001,true,gen_random_uuid());
  if p.phase<>2 or p.next_review_at<>p.last_reviewed_at+interval '1 day' then raise exception 'Phase 2 incorrect';end if;
end $$;
reset role;
update public.user_flashcard_progress set next_review_at=now()-interval '1 second' where flashcard_id=-9900001;
set local role service_role;
do $$ declare p public.user_flashcard_progress; begin
  select * into p from public.review_flashcard(-9900001,true,gen_random_uuid());
  if p.phase<>3 or p.correct_count<>3 or p.next_review_at<>p.last_reviewed_at+interval '5 days' then raise exception 'Phase 3 incorrect'; end if;
  perform set_config('test.snapshot',to_jsonb(p)::text,true);
end $$;
reset role;
insert into public.flashcards(id,german,portuguese,category,example_de,example_pt)
select -9900010-i,'QA neu '||i,'qa novo '||i,'Nomen','Test.','Teste.' from generate_series(1,10) i;
set local role service_role;
do $$ declare p public.user_flashcard_progress; begin
  if (select to_jsonb(x)::text from public.user_flashcard_progress x where flashcard_id=-9900001)<>current_setting('test.snapshot') then raise exception 'New cards changed existing progress'; end if;
  for i in 1..10 loop
    select * into p from public.mark_flashcard_seen(-9900010-i);
    if p.phase<>1 or p.correct_count<>0 or p.last_reviewed_at is not null or p.next_review_at>now() then raise exception 'New card not phase 1 and due'; end if;
  end loop;
  perform public.import_legacy_progress('qa-single-user',array[-9900001,-9900011],'[]');
  if (select to_jsonb(x)::text from public.user_flashcard_progress x where flashcard_id=-9900001)<>current_setting('test.snapshot') then raise exception 'Legacy migration overwrote old phase'; end if;
end $$;
reset role;
-- Remaining intervals are checked with due dates advanced only in this rolled-back fixture.
do $$ declare p public.user_flashcard_progress; days integer[]=array[1,2,5,10,15,30]; begin
  for phase_before in 3..5 loop
    update public.user_flashcard_progress set next_review_at=now()-interval '1 second' where flashcard_id=-9900001;
    select * into p from public.review_flashcard(-9900001,true,gen_random_uuid());
    if p.phase<>least(phase_before+1,6) or p.next_review_at<>p.last_reviewed_at+make_interval(days=>days[p.phase]) then raise exception 'Higher phase interval incorrect'; end if;
  end loop;
  select * into p from public.review_flashcard(-9900001,false,gen_random_uuid());
  if p.phase<>5 or p.next_review_at<>p.last_reviewed_at+interval '15 days' then raise exception 'Phase 6 downgrade incorrect'; end if;
end $$;
set local role service_role;
do $$ declare before_state text; after_state text; event uuid=gen_random_uuid(); begin
  perform public.review_flashcard(-9900001,true,event);
  select to_jsonb(p)::text into before_state from public.user_flashcard_progress p where flashcard_id=-9900001;
  perform public.review_flashcard(-9900001,true,event);
  select to_jsonb(p)::text into after_state from public.user_flashcard_progress p where flashcard_id=-9900001;
  if before_state<>after_state then raise exception 'Duplicate assessment counted twice'; end if;
  if (select phase from public.user_flashcard_progress where flashcard_id=-9900001)<>5 then raise exception 'Early assessment advanced phase'; end if;
end $$;
reset role;
do $$ begin
  begin
    insert into public.user_flashcard_progress(user_id,flashcard_id) values(gen_random_uuid(),-9900001);
    raise exception 'Foreign owner accepted';
  exception when check_violation or foreign_key_violation then null; end;
  begin
    update public.flashcards set id=-9900050 where id=-9900001;
    raise exception 'ID change accepted';
  exception when raise_exception then if sqlerrm<>'Flashcard IDs are immutable' then raise; end if; end;
end $$;
set local role anon;
do $$ begin
  begin perform public.review_flashcard(-9900001,true,gen_random_uuid()); raise exception 'Anonymous mutation accepted'; exception when insufficient_privilege then null; end;
  begin update public.user_flashcard_progress set phase=6 where flashcard_id=-9900001; raise exception 'Direct progress mutation accepted'; exception when insufficient_privilege then null; end;
  begin update public.flashcards set german='bad' where id=-9900001; raise exception 'Content mutation accepted'; exception when insufficient_privilege then null; end;
  begin perform 1 from public.user_flashcard_progress; raise exception 'Anonymous data read accepted'; exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role authenticated;
do $$ begin
  begin update public.user_flashcard_progress set phase=6 where flashcard_id=-9900001; raise exception 'Old authenticated direct write accepted'; exception when insufficient_privilege then null; end;
  begin perform public.review_flashcard(-9900001,true,gen_random_uuid()); raise exception 'Old authenticated RPC accepted'; exception when insufficient_privilege then null; end;
end $$;
reset role;
rollback;
select 'PASS: fixed identity, phase 3 unchanged after +10 cards and legacy import, new cards phase 1, intervals 1/2/5/10/15/30, idempotency, fixed ownership, stable IDs, direct API write denial. All fixtures rolled back.' as result;
