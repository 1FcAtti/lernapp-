-- Applied with Supabase apply_migration; never rebuild or reseed flashcards.
create function public.normalize_card_text(value text) returns text
language sql immutable strict parallel safe set search_path = ''
as $$ select replace(lower(regexp_replace(btrim(normalize(value, NFC)), '\s+', ' ', 'g')), 'ß','ss') $$;

alter table public.flashcards
  add column verb_infinitives text[] not null default '{}',
  add column possible_duplicate_of bigint[] not null default '{}',
  add column german_normalized text generated always as (public.normalize_card_text(german)) stored,
  add column portuguese_normalized text generated always as (public.normalize_card_text(portuguese)) stored;
update public.flashcards set verb_infinitives = array[split_part(portuguese,' ',1)]
  where category in ('Verben','Unregelmäßige Verben');
create unique index flashcards_content_identity on public.flashcards(german_normalized, portuguese_normalized);
create index flashcards_verb_infinitives_idx on public.flashcards using gin(verb_infinitives);

create function public.keep_flashcard_id() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.id is distinct from old.id then raise exception 'Flashcard IDs are immutable'; end if;
  return new;
end $$;
create trigger flashcard_id_is_stable before update of id on public.flashcards
  for each row execute function public.keep_flashcard_id();

drop policy "Read vocabulary" on public.flashcards;
revoke all on public.flashcards from anon, authenticated;
grant select on public.flashcards to authenticated;
create policy "Authenticated vocabulary read" on public.flashcards for select to authenticated using (true);

create table public.user_flashcard_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  flashcard_id bigint not null references public.flashcards(id) on delete restrict,
  phase smallint not null default 1 check (phase between 1 and 6),
  next_review_at timestamptz not null default now(),
  last_reviewed_at timestamptz,
  first_seen_at timestamptz,
  correct_count integer not null default 0 check (correct_count >= 0),
  incorrect_count integer not null default 0 check (incorrect_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key(user_id,flashcard_id)
);
create index progress_due_idx on public.user_flashcard_progress(user_id,next_review_at);
create index progress_card_idx on public.user_flashcard_progress(flashcard_id);
alter table public.user_flashcard_progress enable row level security;
revoke all on public.user_flashcard_progress from anon, authenticated;
grant select,insert,update on public.user_flashcard_progress to authenticated;
create policy "Own progress read" on public.user_flashcard_progress for select to authenticated using ((select auth.uid())=user_id);
create policy "Own progress insert" on public.user_flashcard_progress for insert to authenticated with check ((select auth.uid())=user_id);
create policy "Own progress update" on public.user_flashcard_progress for update to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);

create function public.touch_progress() returns trigger language plpgsql set search_path='' as $$
begin
  if (new.user_id,new.flashcard_id) is distinct from (old.user_id,old.flashcard_id) then
    raise exception 'Progress ownership and card ID are immutable';
  end if;
  new.updated_at=clock_timestamp(); return new;
end $$;
create trigger progress_updated before update on public.user_flashcard_progress for each row execute function public.touch_progress();

-- An event ID makes a retried assessment safe, even across tabs/devices.
create table public.user_review_events (
  user_id uuid not null references auth.users(id) on delete cascade,
  event_id uuid not null,
  flashcard_id bigint not null references public.flashcards(id) on delete restrict,
  correct boolean not null,
  phase_after smallint not null check(phase_after between 1 and 6),
  reviewed_at timestamptz not null default now(),
  test_id uuid,
  primary key(user_id,event_id)
);
create index review_card_idx on public.user_review_events(flashcard_id);
create index review_user_date_idx on public.user_review_events(user_id,reviewed_at desc);
alter table public.user_review_events enable row level security;
revoke all on public.user_review_events from anon,authenticated;
grant select,insert on public.user_review_events to authenticated;
create policy "Own review events read" on public.user_review_events for select to authenticated using((select auth.uid())=user_id);
create policy "Own review events insert" on public.user_review_events for insert to authenticated with check((select auth.uid())=user_id);

create table public.user_legacy_imports (
  user_id uuid not null references auth.users(id) on delete cascade,
  source_key text not null,
  imported_at timestamptz not null default now(),
  seen_ids bigint[] not null,
  legacy_history jsonb not null default '[]'::jsonb,
  primary key(user_id,source_key)
);
alter table public.user_legacy_imports enable row level security;
revoke all on public.user_legacy_imports from anon,authenticated;
grant select,insert on public.user_legacy_imports to authenticated;
create policy "Own imports read" on public.user_legacy_imports for select to authenticated using((select auth.uid())=user_id);
create policy "Own imports insert" on public.user_legacy_imports for insert to authenticated with check((select auth.uid())=user_id);

-- Missing progress rows mean phase 1 / unseen / due now. Create rows only
-- when the user sees or reviews a card. Content imports NEVER call this.
create function public.mark_flashcard_seen(p_flashcard_id bigint)
returns public.user_flashcard_progress language plpgsql security invoker set search_path='' as $$
declare p public.user_flashcard_progress;
begin
  if auth.uid() is null then raise exception 'Sign in required' using errcode='42501'; end if;
  insert into public.user_flashcard_progress(user_id,flashcard_id,first_seen_at)
  values(auth.uid(),p_flashcard_id,now()) on conflict(user_id,flashcard_id) do nothing;
  update public.user_flashcard_progress set first_seen_at=now()
    where user_id=auth.uid() and flashcard_id=p_flashcard_id and first_seen_at is null;
  select * into p from public.user_flashcard_progress where user_id=auth.uid() and flashcard_id=p_flashcard_id;
  return p;
end $$;

create function public.review_flashcard(p_flashcard_id bigint,p_correct boolean,p_event_id uuid,p_test_id uuid default null)
returns public.user_flashcard_progress language plpgsql security invoker set search_path='' as $$
declare p public.user_flashcard_progress; new_phase smallint; review_time timestamptz=now(); interval_days integer[] = array[0,1,3,7,14,30];
begin
  if auth.uid() is null then raise exception 'Sign in required' using errcode='42501'; end if;
  if p_correct is null or p_event_id is null then raise exception 'Assessment required'; end if;
  -- Serialize event retries and concurrent reviews of the same card.
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text || p_event_id::text,0));
  if exists(select 1 from public.user_review_events where user_id=auth.uid() and event_id=p_event_id and flashcard_id<>p_flashcard_id) then raise exception 'Event belongs to another card'; end if;
  insert into public.user_flashcard_progress(user_id,flashcard_id)
    values(auth.uid(),p_flashcard_id) on conflict(user_id,flashcard_id) do nothing;
  select * into p from public.user_flashcard_progress where user_id=auth.uid() and flashcard_id=p_flashcard_id for update;
  if exists(select 1 from public.user_review_events where user_id=auth.uid() and event_id=p_event_id) then return p; end if;
  new_phase=case when not p_correct then 1 when p.next_review_at<=review_time then least(p.phase+1,6) else p.phase end;
  update public.user_flashcard_progress set
    phase=new_phase,
    next_review_at=case when not p_correct then review_time when p.next_review_at<=review_time then review_time+make_interval(days=>interval_days[new_phase]) else p.next_review_at end,
    last_reviewed_at=review_time, first_seen_at=coalesce(first_seen_at,review_time),
    correct_count=correct_count+case when p_correct then 1 else 0 end,
    incorrect_count=incorrect_count+case when p_correct then 0 else 1 end
    where user_id=auth.uid() and flashcard_id=p_flashcard_id returning * into p;
  insert into public.user_review_events(user_id,event_id,flashcard_id,correct,phase_after,test_id)
    values(auth.uid(),p_event_id,p_flashcard_id,p_correct,p.phase,p_test_id);
  return p;
end $$;

create function public.import_legacy_progress(p_source_key text,p_seen_ids bigint[],p_history jsonb)
returns integer language plpgsql security invoker set search_path='' as $$
declare n integer=0;
begin
  if auth.uid() is null then raise exception 'Sign in required' using errcode='42501'; end if;
  if length(p_source_key)>100 or jsonb_typeof(p_history)<>'array' or jsonb_array_length(p_history)>100 then raise exception 'Invalid import'; end if;
  insert into public.user_legacy_imports(user_id,source_key,seen_ids,legacy_history)
    values(auth.uid(),p_source_key,p_seen_ids,p_history) on conflict do nothing;
  if not found then return 0; end if;
  insert into public.user_flashcard_progress(user_id,flashcard_id,first_seen_at)
    select auth.uid(),id,now() from public.flashcards where id=any(p_seen_ids)
    on conflict(user_id,flashcard_id) do nothing;
  get diagnostics n=row_count;
  return n;
end $$;

revoke execute on function public.normalize_card_text(text),public.keep_flashcard_id(),public.touch_progress(),public.mark_flashcard_seen(bigint),public.review_flashcard(bigint,boolean,uuid,uuid),public.import_legacy_progress(text,bigint[],jsonb) from public,anon;
grant execute on function public.normalize_card_text(text) to authenticated,service_role;
grant execute on function public.mark_flashcard_seen(bigint),public.review_flashcard(bigint,boolean,uuid,uuid),public.import_legacy_progress(text,bigint[],jsonb) to authenticated;
