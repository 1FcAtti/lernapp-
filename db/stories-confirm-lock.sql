-- All wishlist mutations already take the same trainer_content advisory lock.
-- Avoid needing broader UPDATE privileges for SELECT FOR UPDATE.
create or replace function public.trainer_confirm(p_id uuid,p_cards jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare uid uuid=public.single_user_id(); c jsonb; w public.trainer_wordlist; new_id bigint; res jsonb;
 added jsonb='[]'; skipped jsonb='[]'; isverb boolean; e jsonb;
begin
 if p_id is null or jsonb_typeof(p_cards) is distinct from 'array' or jsonb_array_length(p_cards) not between 1 and 60 then raise exception 'Invalid batch';end if;
 perform pg_advisory_xact_lock(hashtextextended('trainer_content',0));
 select result into res from public.trainer_operations where id=p_id and kind='confirm';if found then return res; end if;
 lock table public.flashcards in share row exclusive mode;
 for c in select value from jsonb_array_elements(p_cards) loop
  select * into w from public.trainer_wordlist where user_id=uid and id=(c->>'id')::uuid;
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
