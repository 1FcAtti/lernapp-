-- Additive migration; no existing card or progress row is rewritten.
do $$ begin
 if to_regclass('trainer_archive.flashcards_before_stories_20261217') is null
  or public.single_user_id() <> '00000000-0000-4000-8000-000000000000'::uuid then raise exception 'Trainer backup missing';end if;
end $$;
alter table public.user_flashcard_progress add column mastered_at timestamptz;
-- Both the online RPC and the timestamp-guarded offline RPC update the locked row.
-- Never trust a client-supplied mastery flag or infer it simply from phase=6.
create function public.trainer_mastery() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 new.mastered_at=old.mastered_at;
 if old.mastered_at is not null then
  new.phase=6; new.phase1_correct_streak=0; new.next_review_at=old.next_review_at;
 elsif old.phase=6 and new.phase=6 and new.correct_count>old.correct_count
   and new.incorrect_count=old.incorrect_count and new.last_reviewed_at>=old.next_review_at
   and new.last_reviewed_at>coalesce(old.last_reviewed_at,'-infinity'::timestamptz)
   and new.last_reviewed_at<=clock_timestamp()+interval '5 minutes' then
  new.mastered_at=new.last_reviewed_at;
 end if;
 return new;
end $$;
revoke execute on function public.trainer_mastery() from public,anon,authenticated;
create trigger trainer_finish_due_six before update on public.user_flashcard_progress
for each row execute function public.trainer_mastery();

create table public.trainer_stories(
 id uuid primary key, user_id uuid not null default public.single_user_id() check(user_id=public.single_user_id()),
 document jsonb not null check(jsonb_typeof(document)='object' and length(document::text)<=180000
   and coalesce(length(document->>'text'),0) between 1 and 9000 and jsonb_typeof(document->'words')='array'),
 created_at timestamptz not null default now()
);
create table public.trainer_wordlist(
 id uuid primary key, user_id uuid not null default public.single_user_id() check(user_id=public.single_user_id()),
 lemma text not null check(length(trim(lemma)) between 1 and 90),
 german text not null check(length(trim(german)) between 1 and 160),
 sentence text not null default '' check(length(sentence)<=800),
 key text not null check(length(key) between 1 and 90), created_at timestamptz not null default now(),
 unique(user_id,key)
);
create table public.trainer_operations(
 id uuid primary key, kind text not null, created_at timestamptz not null default clock_timestamp(),
 result jsonb not null default '{}'::jsonb
);
create index trainer_operations_time on public.trainer_operations(created_at,kind);
do $$ declare t text; begin
 foreach t in array array['trainer_stories','trainer_wordlist','trainer_operations'] loop
   execute format('alter table public.%I enable row level security',t);
   execute format('revoke all on public.%I from public,anon,authenticated,service_role',t);
   execute format('grant select, insert, delete on public.%I to service_role',t);
 end loop;
end $$;
-- Key matches the server's lemma key; accents remain meaningful, e.g. avó vs avô.
create function public.trainer_lemma(v text) returns text immutable strict
language sql security invoker set search_path='' as $$
 select btrim(regexp_replace(regexp_replace(public.normalize_card_text(v),'^(o|a|os|as|um|uma|uns|umas) +','','i'),'[[:punct:]]+$','','g'))
$$;
create function public.trainer_word_exists(k text) returns boolean stable language sql security invoker set search_path='' as $$
 select exists(select 1 from public.flashcards f cross join lateral regexp_split_to_table(f.portuguese,'\s*/\s*') v
 where public.trainer_lemma(v)=k or public.trainer_lemma(f.portuguese)=k or
 (f.learning_content->>'kind'='past-verb' and public.trainer_lemma(f.learning_content->>'infinitive')=k) or
 (f.category in ('Verben','Unregelmäßige Verben') and public.trainer_lemma(regexp_replace(v,'\s+(\(de\)|de)$',''))=k))
$$;
-- Serialized reservations also count failed requests against the quota. No automatic retries.
create function public.trainer_reserve(p_id uuid,p_kind text,p_minute integer,p_day integer,p_month integer)
returns boolean language plpgsql security invoker set search_path='' as $$
declare ts timestamptz=clock_timestamp(); m integer;d integer;mo integer;
begin
 if p_id is null or p_kind not in ('story','cards','example','pair') then return false; end if;
 perform pg_advisory_xact_lock(hashtextextended('trainer_ai_quota',0));
 select count(*) filter(where created_at>ts-interval '60 seconds'),count(*) filter(where created_at>ts-interval '24 hours'),count(*)
 into m,d,mo from public.trainer_operations where created_at>ts-interval '30 days'
 and case when p_kind='pair' then kind='pair' else kind in ('story','cards','example') end;
 if m>=least(p_minute,10) or d>=least(p_day,100) or mo>=least(p_month,1000) then return false;end if;
 insert into public.trainer_operations(id,kind) values(p_id,p_kind) on conflict do nothing;
 return found;
end $$;
-- Receipts make offline replays harmless even after deletion on another device.
create function public.trainer_change(p_id uuid,p_kind text,p_item jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare uid uuid=public.single_user_id(); item_id uuid=(p_item->>'id')::uuid; k text;outcome jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended('trainer_content',0));
 select result into outcome from public.trainer_operations where id=p_id;
 if found then return outcome;end if;
 if item_id is null then raise exception 'Invalid ID';end if;
 outcome=jsonb_build_object('id',item_id);
 case p_kind
 when 'save' then
  insert into public.trainer_stories(id,user_id,document) values(item_id,uid,p_item) on conflict(id) do nothing;
 when 'delete' then
  delete from public.trainer_stories where user_id=uid and id=item_id;
 when 'remember' then
  k=public.trainer_lemma(p_item->>'lemma');
  if public.trainer_word_exists(k) then return jsonb_build_object('already',true);end if;
  insert into public.trainer_wordlist(id,user_id,lemma,german,sentence,key)
  values(item_id,uid,p_item->>'lemma',p_item->>'german',coalesce(p_item->>'sentence',''),k)
  on conflict(user_id,key) do nothing;
  select jsonb_build_object('id',id) into outcome from public.trainer_wordlist where user_id=uid and key=k;
 when 'forget' then
  delete from public.trainer_wordlist where user_id=uid and id=item_id;
 else raise exception 'Unknown operation';
 end case;
 insert into public.trainer_operations(id,kind,result) values(p_id,p_kind,outcome);
 return outcome;
end $$;
-- Only validated, explicitly selected drafts reach this RPC. One transaction per confirmation.
create function public.trainer_confirm(p_id uuid,p_cards jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare uid uuid=public.single_user_id(); c jsonb; w public.trainer_wordlist; new_id bigint; res jsonb;
 added jsonb='[]'; skipped jsonb='[]'; isverb boolean; e jsonb;
begin
 if p_id is null or jsonb_typeof(p_cards) is distinct from 'array' or jsonb_array_length(p_cards) not between 1 and 60 then raise exception 'Invalid batch';end if;
 perform pg_advisory_xact_lock(hashtextextended('trainer_content',0));
 select result into res from public.trainer_operations where id=p_id and kind='confirm';if found then return res; end if;
 lock table public.flashcards in share row exclusive mode;
 for c in select value from jsonb_array_elements(p_cards) loop
  select * into w from public.trainer_wordlist where user_id=uid and id=(c->>'id')::uuid for update;
  if not found then skipped=skipped||jsonb_build_array(c->>'id');continue;end if;
  if public.trainer_word_exists(w.key) or public.trainer_word_exists(public.trainer_lemma(c->>'portuguese')) then
    skipped=skipped||jsonb_build_array(w.id); continue;
  end if;
  isverb=(c->>'category') in ('Verben','Unregelmäßige Verben');
  if not coalesce(c->>'category' in ('Nomen','Adjektive & Beschreibungen','Verben','Unregelmäßige Verben','Satzbausteine'),false)
   or coalesce(length(trim(c->>'portuguese')),0) not between 1 and 140 or coalesce(length(trim(c->>'german')),0) not between 1 and 160
   or jsonb_typeof(c->'examples') is distinct from 'array' or jsonb_array_length(c->'examples')<>(case when isverb then 3 else 1 end)
   or jsonb_typeof(c->'conjugation') is distinct from 'array' or jsonb_array_length(c->'conjugation')<>(case when isverb then 4 else 0 end) then raise exception 'Invalid card'; end if;
  for e in select value from jsonb_array_elements(c->'examples') loop
    if coalesce(length(trim(e->>'pt')),0) not between 2 and 400 or coalesce(length(trim(e->>'de')),0) not between 2 and 400 then raise exception 'Example missing';end if;
  end loop;
  insert into public.flashcards(german,portuguese,category,example_de,example_pt,conjugation,verb_infinitives,learning_content)
  values(c->>'german',c->>'portuguese',c->>'category',c#>>'{examples,0,de}',c#>>'{examples,0,pt}',c->'conjugation',
    case when isverb then array[c->>'portuguese'] else array[]::text[] end,
    jsonb_build_object('examples',c->'examples','source','story','practice_answer',c->>'portuguese','answers',jsonb_build_array(w.lemma)))
  on conflict(german_normalized,portuguese_normalized) do nothing returning id into new_id;
  if new_id is not null then
   insert into public.user_flashcard_progress(user_id,flashcard_id,phase,next_review_at,phase1_correct_streak) values(uid,new_id,1,clock_timestamp(),0);
   delete from public.trainer_wordlist where user_id=uid and id=w.id;
   added=added||jsonb_build_array(jsonb_build_object('word',w.id,'card',new_id));
  else skipped=skipped||jsonb_build_array(w.id);end if;
 end loop;
 res=jsonb_build_object('added',added,'skipped',skipped);
 insert into public.trainer_operations(id,kind,result) values(p_id,'confirm',res);
 return res;
end $$;
do $$ declare f regprocedure; begin
 for f in select oid::regprocedure from pg_proc where pronamespace='public'::regnamespace and proname in ('trainer_lemma','trainer_word_exists','trainer_confirm','trainer_change','trainer_reserve') loop
  execute format('revoke execute on function %s from public,anon,authenticated',f);
  execute format('grant execute on function %s to service_role',f);
 end loop;
end $$;
notify pgrst,'reload schema';
