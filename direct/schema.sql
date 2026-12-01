begin;

create table public.courses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id),
  title text not null check (length(trim(title)) between 1 and 180),
  created_at timestamptz not null default now()
);

create table public.units (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  title text not null check (length(trim(title)) between 1 and 180),
  order_index integer not null default 0
);

create table public.lessons (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.units(id) on delete cascade,
  title text not null check (length(trim(title)) between 1 and 180),
  order_index integer not null default 0,
  active_content_id uuid,
  pending_content_id uuid
);

create table public.lesson_content (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references public.lessons(id) on delete cascade,
  source_text text not null check (length(trim(source_text)) between 1 and 120000),
  fingerprint text not null,
  status text not null default 'processing' check (status in ('processing','ready','failed','superseded')),
  payload jsonb,
  attempts integer not null default 1,
  claim_token uuid not null default gen_random_uuid(),
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  error_message text,
  unique (lesson_id, fingerprint),
  unique (lesson_id, id),
  check (status <> 'ready' or payload is not null)
);

alter table public.lessons add foreign key (id, active_content_id)
  references public.lesson_content(lesson_id, id) deferrable initially deferred;
alter table public.lessons add foreign key (id, pending_content_id)
  references public.lesson_content(lesson_id, id) deferrable initially deferred;

create table public.user_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  lesson_id uuid not null references public.lessons(id) on delete cascade,
  content_id uuid not null,
  srs_mastery integer not null default 0 check (srs_mastery between 0 and 100),
  sma_passed boolean not null default false,
  weak_concepts jsonb not null default '[]',
  answers jsonb not null default '{}',
  updated_at timestamptz not null default now(),
  primary key (user_id, lesson_id)
);

create index units_course_idx on public.units (course_id);
create index lessons_unit_idx on public.lessons (unit_id);
create index lesson_work_status_idx on public.lesson_content (status, started_at);

alter table public.courses enable row level security;
alter table public.units enable row level security;
alter table public.lessons enable row level security;
alter table public.lesson_content enable row level security;
alter table public.user_progress enable row level security;

create policy course_owner on public.courses for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy unit_owner on public.units for all to authenticated
  using (exists (select 1 from public.courses c where c.id = course_id))
  with check (exists (select 1 from public.courses c where c.id = course_id));
create policy lesson_owner on public.lessons for all to authenticated
  using (exists (select 1 from public.units u where u.id = unit_id))
  with check (exists (select 1 from public.units u where u.id = unit_id));
create policy content_owner on public.lesson_content for select to authenticated
  using (exists (select 1 from public.lessons l where l.id = lesson_id));
create policy progress_owner on public.user_progress for select to authenticated
  using (user_id = (select auth.uid()) and exists (select 1 from public.lessons l where l.id = lesson_id));

revoke all on public.courses, public.units, public.lessons, public.lesson_content, public.user_progress from anon, authenticated;
grant select, delete on public.courses, public.units, public.lessons to authenticated;
grant insert (title), update (title) on public.courses to authenticated;
grant insert (course_id, title, order_index), update (title, order_index) on public.units to authenticated;
grant insert (unit_id, title, order_index), update (title, order_index) on public.lessons to authenticated;
grant select (id, lesson_id, source_text, status, attempts, updated_at, error_message) on public.lesson_content to authenticated;
grant select on public.user_progress to authenticated;

create function public.direct_begin_job(p_owner uuid, p_lesson uuid, p_source text)
returns jsonb language plpgsql set search_path = '' as $$
declare
  job public.lesson_content%rowtype;
  current_job uuid;
  signature text := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_source, 'UTF8')), 'hex');
begin
  select l.pending_content_id into current_job from public.lessons l
  join public.units u on u.id = l.unit_id join public.courses c on c.id = u.course_id
  where l.id = p_lesson and c.owner_id = p_owner for update of l;
  if not found then raise exception 'Lección inexistente o fuera de tu curso.' using errcode = '42501'; end if;
  if p_source is null or length(trim(p_source)) not between 1 and 120000 then
    raise exception 'El TXT está vacío o supera el tamaño permitido.' using errcode = '22023';
  end if;

  select * into job from public.lesson_content where lesson_id = p_lesson and fingerprint = signature;
  if found and job.status = 'ready' then
    update public.lesson_content set status = 'superseded', updated_at = now()
    where id = current_job and status = 'processing';
    update public.lessons set active_content_id = job.id, pending_content_id = null where id = p_lesson;
    return jsonb_build_object('job_id', job.id, 'status', 'ready', 'run', false);
  end if;
  if found and job.status = 'processing' and job.started_at > now() - interval '30 minutes' then
    return jsonb_build_object('job_id', job.id, 'status', 'processing', 'run', false);
  end if;

  update public.lesson_content set status = 'superseded', updated_at = now()
  where id = current_job and status = 'processing' and id is distinct from job.id;
  insert into public.lesson_content as content (lesson_id, source_text, fingerprint)
  values (p_lesson, p_source, signature)
  on conflict (lesson_id, fingerprint) do update set status = 'processing',
    claim_token = gen_random_uuid(), attempts = content.attempts + 1,
    started_at = now(), updated_at = now(), error_message = null
  returning * into job;
  update public.lessons set pending_content_id = job.id where id = p_lesson;
  return jsonb_build_object('job_id', job.id, 'status', 'processing', 'run', true, 'claim_token', job.claim_token);
end;
$$;

create function public.direct_finish_job(p_lesson uuid, p_job uuid, p_claim uuid, p_payload jsonb, p_error text)
returns jsonb language plpgsql set search_path = '' as $$
declare
  pending uuid;
  job public.lesson_content%rowtype;
begin
  select pending_content_id into pending from public.lessons where id = p_lesson for update;
  select * into job from public.lesson_content where id = p_job and lesson_id = p_lesson;
  if not found or job.claim_token is distinct from p_claim then return jsonb_build_object('status','superseded'); end if;
  if job.status <> 'processing' then return jsonb_build_object('status',job.status); end if;
  if pending is distinct from p_job then
    update public.lesson_content set status = 'superseded', updated_at = now() where id = p_job;
    return jsonb_build_object('status','superseded');
  end if;
  if p_error is not null then
    update public.lesson_content set status = 'failed', error_message = left(p_error, 500), updated_at = now() where id = p_job;
    return jsonb_build_object('status','failed');
  end if;
  if coalesce(jsonb_array_length(p_payload->'concepts'), 0) = 0
    or coalesce(jsonb_array_length(p_payload->'practice_items'), 0) = 0
    or coalesce(jsonb_array_length(p_payload->'sma_questions'), 0) = 0 then
    raise exception 'Paquete incompleto.' using errcode = '22023';
  end if;
  update public.lesson_content set status = 'ready', payload = p_payload, updated_at = now() where id = p_job;
  update public.lessons set active_content_id = p_job, pending_content_id = null where id = p_lesson;
  return jsonb_build_object('status','ready');
end;
$$;

create function public.direct_lesson_view(p_lesson uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  lesson public.lessons%rowtype;
  active public.lesson_content%rowtype;
  pending public.lesson_content%rowtype;
  progress public.user_progress%rowtype;
  progress_json jsonb;
  practice jsonb;
  exam jsonb;
begin
  select * into lesson from public.lessons l where l.id = p_lesson and exists (
    select 1 from public.units u join public.courses c on c.id = u.course_id
    where u.id = l.unit_id and c.owner_id = auth.uid());
  if not found then raise exception 'Sin acceso a esta lección.' using errcode = '42501'; end if;
  select * into active from public.lesson_content where id = lesson.active_content_id;
  select * into pending from public.lesson_content where id = lesson.pending_content_id;
  select * into progress from public.user_progress where user_id = auth.uid() and lesson_id = p_lesson;
  if progress.user_id is not null then
    progress_json := to_jsonb(progress);
    if progress.content_id is distinct from active.id then
      progress_json := progress_json || '{"srs_mastery":0,"sma_passed":false,"weak_concepts":[]}'::jsonb;
    end if;
  end if;
  select coalesce(jsonb_agg(case when value->>'kind' = 'flashcard' then value else value - 'answer' - 'explanation' end), '[]') into practice
  from jsonb_array_elements(active.payload->'practice_items');
  exam := '[]';
  if progress.content_id = active.id and progress.srs_mastery >= 70 then
    select coalesce(jsonb_agg(value - 'answer' - 'explanation' - 'evidence_quote'), '[]') into exam
    from jsonb_array_elements(active.payload->'sma_questions');
  end if;
  return jsonb_build_object(
    'id', lesson.id, 'title', lesson.title, 'content_id', active.id,
    'concepts', coalesce(active.payload->'concepts', '[]'), 'practice', practice, 'exam', exam,
    'progress', progress_json,
    'pending', case when pending.id is null then null else
      jsonb_build_object('id', pending.id, 'status', pending.status, 'error', pending.error_message, 'started_at', pending.started_at) end
  );
end;
$$;

create function public.direct_record_answer(p_lesson uuid, p_content uuid, p_kind text, p_item text, p_answer text, p_event uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  person uuid := auth.uid();
  package public.lesson_content%rowtype;
  progress public.user_progress%rowtype;
  activity jsonb;
  result jsonb;
  history jsonb;
  was_correct boolean;
  mastery integer;
  exam_score integer;
  weak jsonb;
begin
  if person is null or p_event is null or p_kind is null or p_kind not in ('practice','exam') or p_answer is null
    or length(p_answer) not between 1 and 4000 then
    raise exception 'Respuesta inválida.' using errcode = '22023';
  end if;
  select content.* into package from public.lessons l
  join public.units u on u.id = l.unit_id join public.courses c on c.id = u.course_id
  join public.lesson_content content on content.id = l.active_content_id
  where l.id = p_lesson and c.owner_id = person and content.id = p_content for update of l;
  if not found then raise exception 'La lección no está disponible o cambió de versión.' using errcode = '42501'; end if;

  select * into progress from public.user_progress where user_id = person and lesson_id = p_lesson;
  if p_kind = 'exam' and (progress.content_id is distinct from p_content or progress.srs_mastery < 70) then
    raise exception using message = 'Alcanza 70 % de práctica para abrir el SMA.', errcode = '42501';
  end if;
  history := coalesce(progress.answers, '{}');
  if history ? p_event::text then return history->p_event::text; end if;

  select value into activity from jsonb_array_elements(
    package.payload->(case when p_kind = 'exam' then 'sma_questions' else 'practice_items' end)
  ) where value->>'id' = p_item;
  if activity is null then raise exception 'Actividad no disponible.' using errcode = '22023'; end if;
  if activity->>'kind' = 'flashcard' then
    if p_answer not in ('recordé','repasar') then raise exception 'Resultado de tarjeta inválido.' using errcode = '22023'; end if;
    was_correct := p_answer = 'recordé';
  else
    if not (activity->'options' ? p_answer) then raise exception 'Opción inválida.' using errcode = '22023'; end if;
    was_correct := p_answer = activity->>'answer';
  end if;

  result := jsonb_build_object('content_id',p_content,'item_id',p_item,'kind',p_kind,
    'concept_key',activity->>'concept_key','correct',was_correct,'answer',activity->>'answer',
    'explanation',activity->>'explanation','evidence_quote',activity->>'evidence_quote',
    'at',clock_timestamp(),'due_at',now() + case when was_correct then interval '3 days' else interval '1 day' end);
  history := history || jsonb_build_object(p_event::text, result);
  with last_answers as (
    select distinct on (value->>'item_id') value from jsonb_each(history)
    where value->>'content_id' = p_content::text order by value->>'item_id', (value->>'at')::timestamptz desc
  )
  select (count(*) filter (where value->>'kind' = 'practice' and value->>'correct' = 'true') * 100)
      / greatest(jsonb_array_length(package.payload->'practice_items'), 1),
    (count(*) filter (where value->>'kind' = 'exam' and value->>'correct' = 'true') * 100)
      / greatest(jsonb_array_length(package.payload->'sma_questions'), 1),
    coalesce(jsonb_agg(distinct value->>'concept_key') filter (where value->>'correct' = 'false'), '[]')
  into mastery, exam_score, weak from last_answers;

  insert into public.user_progress (user_id, lesson_id, content_id, srs_mastery, sma_passed, weak_concepts, answers)
  values (person, p_lesson, p_content, mastery, exam_score >= 70, weak, history)
  on conflict (user_id, lesson_id) do update set content_id = excluded.content_id, srs_mastery = excluded.srs_mastery,
    sma_passed = excluded.sma_passed, weak_concepts = excluded.weak_concepts, answers = excluded.answers, updated_at = now();
  return result;
end;
$$;

revoke all on function public.direct_begin_job(uuid,uuid,text), public.direct_finish_job(uuid,uuid,uuid,jsonb,text)
  from public, anon, authenticated;
grant execute on function public.direct_begin_job(uuid,uuid,text), public.direct_finish_job(uuid,uuid,uuid,jsonb,text)
  to service_role;
revoke all on function public.direct_lesson_view(uuid), public.direct_record_answer(uuid,uuid,text,text,text,uuid) from public, anon;
grant execute on function public.direct_lesson_view(uuid), public.direct_record_answer(uuid,uuid,text,text,text,uuid) to authenticated;
grant all on public.courses, public.units, public.lessons, public.lesson_content, public.user_progress to service_role;

commit;
