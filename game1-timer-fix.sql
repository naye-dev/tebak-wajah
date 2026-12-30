-- Game1 timer fix: 6-second server-timed preparation; schema unchanged.
create or replace function public.start_quiz_room(
  p_room_code text,
  p_host_token text
) returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_room public.quiz_rooms%rowtype;
  v_timer integer;
begin
  select * into v_room from public.quiz_rooms
  where room_code = upper(trim(p_room_code)) for update;
  if not found or v_room.host_token_hash <>
    encode(extensions.digest(convert_to(coalesce(p_host_token, ''), 'UTF8'), 'sha256'), 'hex') then
    raise exception 'Room atau token Host tidak valid.';
  end if;
  if v_room.status <> 'waiting' then raise exception 'Room tidak sedang menunggu.'; end if;
  if not exists (
    select 1 from public.quiz_players
    where room_code = v_room.room_code and last_seen > now() - interval '30 seconds'
  ) then raise exception 'Tunggu sampai minimal satu peserta bergabung.'; end if;

  v_timer := coalesce((v_room.questions -> 0 ->> 'timer')::integer, 15);
  update public.quiz_rooms set status = 'playing', question_index = 0,
    deadline = now() + make_interval(secs => greatest(1, v_timer)) + interval '6 seconds'
  where room_code = v_room.room_code;
  return jsonb_build_object('started', true);
end;
$$;

create or replace function public.submit_quiz_answer(
  p_room_code text,
  p_player_id text,
  p_question_index integer,
  p_choice text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_room public.quiz_rooms%rowtype;
  v_player public.quiz_players%rowtype;
  v_answer text;
  v_correct boolean;
  v_points integer := 0;
  v_streak integer;
  v_timer integer;
begin
  select * into v_room from public.quiz_rooms
  where room_code = upper(trim(p_room_code)) for update;
  if not found or v_room.status <> 'playing'
    or v_room.question_index <> p_question_index
    or v_room.deadline is null
    or (v_room.deadline <= now() and p_choice is not null)
    or (v_room.deadline - interval '6 seconds' > now() and p_choice is not null) then
    raise exception 'Waktu menjawab sudah habis atau soal sudah berganti.';
  end if;

  select * into v_player from public.quiz_players
  where room_code = v_room.room_code and player_id = p_player_id for update;
  if not found then raise exception 'Peserta tidak ditemukan di room ini.'; end if;

  v_answer := v_room.questions -> v_room.question_index ->> 'answer';
  v_correct := p_choice is not null and p_choice = v_answer;
  if v_correct then
    v_streak := v_player.streak + 1;
    v_timer := greatest(1, coalesce((v_room.questions -> v_room.question_index ->> 'timer')::integer, 15));
    v_points := 500
      + round(700 * least(1, greatest(0, extract(epoch from (v_room.deadline - interval '6 seconds' - now())) / v_timer)))::integer
      + greatest(0, v_streak - 1) * 100;
    update public.quiz_players set
      score = score + v_points,
      correct_count = correct_count + 1,
      streak = v_streak,
      last_seen = now()
    where room_code = v_room.room_code and player_id = p_player_id;
  else
    v_streak := 0;
    update public.quiz_players set
      wrong_count = wrong_count + 1,
      streak = 0,
      last_seen = now()
    where room_code = v_room.room_code and player_id = p_player_id;
  end if;

  insert into public.quiz_answers(room_code, player_id, question_index, choice, is_correct, points)
  values (v_room.room_code, p_player_id, p_question_index, p_choice, v_correct, v_points);
  return jsonb_build_object('correct', v_correct, 'points', v_points);
exception
  when unique_violation then
    raise exception 'Jawaban untuk soal ini sudah dikirim.';
end;
$$;

create or replace function public.advance_quiz_question(
  p_room_code text,
  p_host_token text
) returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_room public.quiz_rooms%rowtype;
  v_next integer;
  v_timer integer;
begin
  select * into v_room from public.quiz_rooms
  where room_code = upper(trim(p_room_code)) for update;
  if not found or v_room.host_token_hash <>
    encode(extensions.digest(convert_to(coalesce(p_host_token, ''), 'UTF8'), 'sha256'), 'hex') then
    raise exception 'Room atau token Host tidak valid.';
  end if;
  if v_room.status <> 'revealed' then raise exception 'Reveal soal aktif terlebih dahulu.'; end if;

  v_next := v_room.question_index + 1;
  if v_next >= jsonb_array_length(v_room.questions) then
    update public.quiz_rooms set status = 'finished', deadline = null
    where room_code = v_room.room_code;
    return jsonb_build_object('finished', true);
  end if;

  v_timer := coalesce((v_room.questions -> v_next ->> 'timer')::integer, 15);
  update public.quiz_rooms set status = 'playing', question_index = v_next,
    deadline = now() + make_interval(secs => greatest(1, v_timer)) + interval '6 seconds'
  where room_code = v_room.room_code;
  return jsonb_build_object('question_index', v_next);
end;
$$;

create or replace function public.frogs_inside_snapshot(
  p_room_code text,
  p_client_id text default null,
  p_host_token text default null
) returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_state jsonb;
  v_question jsonb;
  v_index integer;
begin
  v_state := public.quiz_room_snapshot(
    p_room_code, p_client_id, p_host_token, null, null
  );

  if v_state->>'status' = 'playing' then
    v_question := coalesce(v_state->'question', '{}'::jsonb) - 'explanation';
    v_state := jsonb_set(v_state, '{question}', v_question, true);
  elsif v_state->>'status' = 'revealed' then
    v_index := (v_state->>'question_index')::integer;
    select questions->v_index
      into v_question
      from public.quiz_rooms
     where room_code = upper(trim(p_room_code));
    if v_question is not null then
      v_state := jsonb_set(v_state, '{question}', v_question, true);
    end if;
  end if;

  v_state := v_state || jsonb_build_object('server_now', clock_timestamp());
  return v_state;
end;
$$;
