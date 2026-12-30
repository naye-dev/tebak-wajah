create extension if not exists pgcrypto with schema extensions;

create table if not exists public.quiz_rooms (
  room_code text primary key check (room_code ~ '^[A-Z0-9]{4,12}$'),
  host_token_hash text not null,
  status text not null default 'waiting'
    check (status in ('waiting', 'playing', 'revealed', 'finished', 'closed')),
  questions jsonb not null check (jsonb_typeof(questions) = 'array'),
  memes jsonb not null default '[]'::jsonb,
  show_question_image boolean not null default false,
  question_index integer not null default -1,
  deadline timestamptz,
  created_at timestamptz not null default now()
);

alter table public.quiz_rooms
  add column if not exists memes jsonb not null default '[]'::jsonb;
alter table public.quiz_rooms
  add column if not exists show_question_image boolean not null default false;
alter table public.quiz_rooms
  add column if not exists meme_scenes jsonb not null default '{"home":true,"question":true,"reveal":true}'::jsonb;

create table if not exists public.quiz_players (
  room_code text not null references public.quiz_rooms(room_code) on delete cascade,
  player_id text not null,
  player_name text not null,
  character_id text not null default '',
  score integer not null default 0,
  correct_count integer not null default 0,
  wrong_count integer not null default 0,
  streak integer not null default 0,
  joined_at timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  primary key (room_code, player_id)
);

alter table public.quiz_players
  add column if not exists character_id text not null default '';

create table if not exists public.quiz_answers (
  room_code text not null,
  player_id text not null,
  question_index integer not null,
  choice text,
  is_correct boolean not null,
  points integer not null default 0,
  answered_at timestamptz not null default now(),
  primary key (room_code, player_id, question_index),
  foreign key (room_code, player_id)
    references public.quiz_players(room_code, player_id) on delete cascade
);

create table if not exists public.quiz_messages (
  id bigint generated always as identity primary key,
  room_code text not null references public.quiz_rooms(room_code) on delete cascade,
  player_id text not null,
  player_name text not null,
  message text not null check (length(message) <= 300),
  created_at timestamptz not null default now()
);

create table if not exists public.quiz_reactions (
  id bigint generated always as identity primary key,
  room_code text not null references public.quiz_rooms(room_code) on delete cascade,
  player_id text not null,
  player_name text not null,
  reaction text not null,
  created_at timestamptz not null default now()
);

alter table public.quiz_rooms enable row level security;
alter table public.quiz_players enable row level security;
alter table public.quiz_answers enable row level security;
alter table public.quiz_messages enable row level security;
alter table public.quiz_reactions enable row level security;

revoke all on public.quiz_rooms, public.quiz_players, public.quiz_answers,
  public.quiz_messages, public.quiz_reactions from anon, authenticated;
revoke all on sequence public.quiz_messages_id_seq, public.quiz_reactions_id_seq
  from anon, authenticated;

create or replace function public.create_quiz_room(
  p_room_code text,
  p_host_token text,
  p_questions jsonb,
  p_show_question_image boolean
) returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_code text := upper(trim(p_room_code));
begin
  if v_code !~ '^[A-Z0-9]{4,12}$' then
    raise exception 'Kode room harus 4-12 karakter huruf atau angka.';
  end if;
  if length(coalesce(p_host_token, '')) < 32 then
    raise exception 'Token Host tidak valid.';
  end if;
  if jsonb_typeof(p_questions) <> 'array' or jsonb_array_length(p_questions) = 0 then
    raise exception 'Room harus memiliki minimal satu soal.';
  end if;

  -- Closed rooms may be replaced. Cascading foreign keys remove their old data.
  delete from public.quiz_rooms where room_code = v_code and status = 'closed';

  insert into public.quiz_rooms(room_code, host_token_hash, questions, show_question_image)
  values (
    v_code,
    encode(extensions.digest(convert_to(p_host_token, 'UTF8'), 'sha256'), 'hex'),
    p_questions,
    coalesce(p_show_question_image, false)
  );

  return jsonb_build_object('room_code', v_code, 'status', 'waiting');
exception
  when unique_violation then
    raise exception 'Kode room sudah digunakan. Buat kode baru.';
end;
$$;

create or replace function public.create_quiz_room(
  p_room_code text,
  p_host_token text,
  p_questions jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
begin
  return public.create_quiz_room(
    p_room_code, p_host_token, p_questions, false
  );
end;
$$;

create or replace function public.set_quiz_room_memes(
  p_room_code text,
  p_host_token text,
  p_memes jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_code text := upper(trim(p_room_code));
begin
  if coalesce(jsonb_typeof(p_memes), 'null') <> 'array' then
    raise exception 'Koleksi meme tidak valid.';
  end if;
  if jsonb_array_length(p_memes) > 50
     or octet_length(p_memes::text) > 5000000 then
    raise exception 'Koleksi meme tidak valid atau terlalu besar (maksimal 50 meme dan 5 MB).';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(p_memes) as items(item)
    where coalesce(item ->> 'category', '') not in ('all', 'correct', 'wrong', 'timeout')
      or coalesce(item ->> 'id', '') = ''
      or coalesce(item ->> 'data', '') not like 'data:image/%'
  ) then
    raise exception 'Data atau kategori meme tidak valid.';
  end if;

  update public.quiz_rooms
  set memes = p_memes
  where room_code = v_code
    and status = 'waiting'
    and host_token_hash = encode(
      extensions.digest(convert_to(coalesce(p_host_token, ''), 'UTF8'), 'sha256'),
      'hex'
    );
  if not found then raise exception 'Room atau token Host tidak valid.'; end if;
  return jsonb_build_object('saved', true, 'count', jsonb_array_length(p_memes));
end;
$$;

create or replace function public.quiz_room_memes(
  p_room_code text,
  p_client_id text default null,
  p_host_token text default null
) returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_room public.quiz_rooms%rowtype;
  v_code text := upper(trim(p_room_code));
begin
  select * into v_room from public.quiz_rooms where room_code = v_code;
  if not found then raise exception 'Room tidak ditemukan.'; end if;

  if p_host_token is not null then
    if v_room.host_token_hash <>
      encode(extensions.digest(convert_to(p_host_token, 'UTF8'), 'sha256'), 'hex') then
      raise exception 'Token Host tidak valid.';
    end if;
  else
    if p_client_id is null or not exists (
      select 1 from public.quiz_players
      where room_code = v_code and player_id = p_client_id
    ) then
      raise exception 'Peserta belum bergabung dengan room ini.';
    end if;
    update public.quiz_players set last_seen = now()
    where room_code = v_code and player_id = p_client_id;
  end if;

  return coalesce(v_room.memes, '[]'::jsonb);
end;
$$;

drop function if exists public.join_quiz_room(text,text,text);
drop function if exists public.join_quiz_room(text,text,text,jsonb);
drop function if exists public.join_quiz_room(text,text,text,text);

create or replace function public.join_quiz_room(
  p_room_code text,
  p_player_id text,
  p_player_name text,
  p_character_id text default ''
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_code text := upper(trim(p_room_code));
  v_name text := trim(p_player_name);
begin
  if length(v_name) < 1 or length(v_name) > 24 then
    raise exception 'Nama pemain harus 1-24 karakter.';
  end if;
  if length(coalesce(p_player_id, '')) < 8 then
    raise exception 'Identitas pemain tidak valid.';
  end if;
  if not exists (
    select 1 from public.quiz_rooms r where r.room_code = v_code
      and (r.status = 'waiting' or (r.status in ('playing','finished') and exists (
        select 1 from public.quiz_players p where p.room_code = v_code and p.player_id = p_player_id
      )))
  ) then
    raise exception 'Room tidak tersedia untuk peserta baru. Tunggu Host membuat lobby.';
  end if;
  if exists (
    select 1 from public.quiz_players
    where room_code = v_code and lower(player_name) = lower(v_name)
      and player_id <> p_player_id and last_seen > now() - interval '30 seconds'
  ) then
    raise exception 'Nama tersebut sudah digunakan di room ini.';
  end if;

  insert into public.quiz_players(room_code, player_id, player_name, character_id, last_seen)
  values (v_code, p_player_id, v_name, left(lower(trim(coalesce(p_character_id,''))),24), now())
  on conflict (room_code, player_id) do update
    set player_name = excluded.player_name,
        character_id = excluded.character_id,
        last_seen = now();

  return jsonb_build_object('room_code', v_code, 'player_id', p_player_id, 'player_name', v_name);
end;
$$;

drop function if exists public.quiz_room_snapshot(text, text, text);
create or replace function public.quiz_room_snapshot(
  p_room_code text,
  p_client_id text default null,
  p_host_token text default null,
  p_cached_question_index integer default null,
  p_cached_status text default null
) returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_room public.quiz_rooms%rowtype;
  v_is_host boolean := false;
  v_question jsonb;
  v_client_question jsonb;
  v_choices jsonb;
  v_players jsonb;
  v_messages jsonb;
  v_reactions jsonb;
  v_you jsonb;
  v_own_answer jsonb;
begin
  select * into v_room from public.quiz_rooms
  where room_code = upper(trim(p_room_code));
  if not found then
    raise exception 'Room tidak ditemukan.';
  end if;

  if p_host_token is not null then
    v_is_host := v_room.host_token_hash =
      encode(extensions.digest(convert_to(p_host_token, 'UTF8'), 'sha256'), 'hex');
    if not v_is_host then
      raise exception 'Token Host tidak valid.';
    end if;
  end if;

  if not v_is_host then
    if p_client_id is null or not exists (
      select 1 from public.quiz_players
      where room_code = v_room.room_code and player_id = p_client_id
    ) then
      raise exception 'Peserta belum bergabung dengan room ini.';
    end if;
    update public.quiz_players set last_seen = now()
    where room_code = v_room.room_code and player_id = p_client_id
      and last_seen < now() - interval '10 seconds';
  end if;

  if v_room.question_index >= 0
     and v_room.question_index < jsonb_array_length(v_room.questions) then
    v_question := v_room.questions -> v_room.question_index;
    if v_is_host then
      v_client_question := v_question - 'wrong';
    elsif v_room.status = 'playing' then
      v_client_question := v_question - 'answer' - 'wrong' - 'fullImage';
    elsif v_room.status = 'revealed' then
      v_client_question := v_question - 'wrong' - 'answer' - 'fullImage';
    else
      v_client_question := v_question - 'answer' - 'wrong' - 'fullImage';
    end if;
    if not v_is_host and not v_room.show_question_image then
      v_client_question := v_client_question - 'croppedImage';
    end if;
    -- Images are sent once per question. The host also needs the full image
    -- when the question is first revealed.
    if p_cached_question_index = v_room.question_index then
      v_client_question := v_client_question - 'croppedImage';
      if not (v_is_host and v_room.status = 'revealed'
              and coalesce(p_cached_status, '') <> 'revealed') then
        v_client_question := v_client_question - 'fullImage';
      end if;
    elsif v_is_host and v_room.status <> 'revealed' then
      v_client_question := v_client_question - 'fullImage';
    end if;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'name', p.player_name,
    'character_id', p.character_id,
    'score', p.score,
    'correct', p.correct_count,
    'wrong', p.wrong_count,
    'answered', exists (
      select 1 from public.quiz_answers a
      where a.room_code = p.room_code
        and a.player_id = p.player_id
        and a.question_index = v_room.question_index
    )
  ) order by p.joined_at), '[]'::jsonb)
  into v_players
  from public.quiz_players p
  where p.room_code = v_room.room_code
    and p.last_seen > now() - interval '30 seconds';

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', recent.id, 'name', recent.player_name,
    'message', recent.message, 'created_at', recent.created_at
  ) order by recent.created_at), '[]'::jsonb)
  into v_messages
  from (
    select id, player_name, message, created_at
    from public.quiz_messages
    where room_code = v_room.room_code
    order by created_at desc
    limit 50
  ) recent;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', recent.id, 'name', recent.player_name,
    'reaction', recent.reaction, 'created_at', recent.created_at
  ) order by recent.created_at), '[]'::jsonb)
  into v_reactions
  from (
    select id, player_name, reaction, created_at
    from public.quiz_reactions
    where room_code = v_room.room_code
      and created_at > now() - interval '20 seconds'
    order by created_at desc
    limit 30
  ) recent;

  if p_client_id is not null then
    select jsonb_build_object(
      'id', player_id, 'name', player_name, 'score', score,
      'character_id', character_id,
      'correct', correct_count, 'wrong', wrong_count, 'streak', streak
    ) into v_you
    from public.quiz_players
    where room_code = v_room.room_code and player_id = p_client_id;

    select jsonb_build_object(
      'choice', choice, 'correct', is_correct, 'points', points
    ) into v_own_answer
    from public.quiz_answers
    where room_code = v_room.room_code
      and player_id = p_client_id
      and question_index = v_room.question_index;
  end if;

  return jsonb_build_object(
    'room_code', v_room.room_code,
    'status', v_room.status,
    'question_index', v_room.question_index,
    'question_count', jsonb_array_length(v_room.questions),
    'deadline', v_room.deadline,
    'server_now', now(),
    'meme_scenes', v_room.meme_scenes,
    'question', v_client_question,
    'participants', v_players,
    'messages', v_messages,
    'reactions', v_reactions,
    'you', v_you,
    'own_answer', v_own_answer,
    'is_host', v_is_host
  );
end;
$$;

create or replace function public.set_quiz_room_scenes(
  p_room_code text, p_host_token text, p_scenes jsonb
) returns jsonb
language plpgsql security definer
set search_path = public, extensions, pg_temp
as $$
begin
  if coalesce(jsonb_typeof(p_scenes), '') <> 'object'
     or coalesce(jsonb_typeof(p_scenes->'home'), '') <> 'boolean'
     or coalesce(jsonb_typeof(p_scenes->'question'), '') <> 'boolean'
     or coalesce(jsonb_typeof(p_scenes->'reveal'), '') <> 'boolean' then
    raise exception 'Pengaturan meme tidak valid.';
  end if;
  update public.quiz_rooms set meme_scenes = jsonb_build_object(
    'home', p_scenes->'home', 'question', p_scenes->'question', 'reveal', p_scenes->'reveal'
  )
  where room_code = upper(trim(p_room_code)) and status = 'waiting'
    and host_token_hash = encode(extensions.digest(convert_to(coalesce(p_host_token, ''), 'UTF8'), 'sha256'), 'hex');
  if not found then raise exception 'Room atau token Host tidak valid.'; end if;
  return jsonb_build_object('saved', true);
end;
$$;

create or replace function public.send_quiz_chat(
  p_room_code text,
  p_player_id text,
  p_message text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_name text;
  v_message text := trim(p_message);
begin
  if length(v_message) < 1 or length(v_message) > 300 then
    raise exception 'Pesan harus 1-300 karakter.';
  end if;
  select p.player_name into v_name
  from public.quiz_players p
  join public.quiz_rooms r on r.room_code = p.room_code
  where p.room_code = upper(trim(p_room_code))
    and p.player_id = p_player_id and r.status = 'waiting'
    and p.last_seen > now() - interval '30 seconds';
  if v_name is null then raise exception 'Chat hanya tersedia di lobby aktif.'; end if;

  insert into public.quiz_messages(room_code, player_id, player_name, message)
  values (upper(trim(p_room_code)), p_player_id, v_name, v_message);
  return jsonb_build_object('sent', true);
end;
$$;

create or replace function public.send_quiz_reaction(
  p_room_code text,
  p_player_id text,
  p_reaction text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_name text;
begin
  if p_reaction not in ('👍', '❤️', '😂', '🔥', '👏') then
    raise exception 'Reaksi tidak didukung.';
  end if;
  select p.player_name into v_name
  from public.quiz_players p
  join public.quiz_rooms r on r.room_code = p.room_code
  where p.room_code = upper(trim(p_room_code))
    and p.player_id = p_player_id and r.status = 'waiting'
    and p.last_seen > now() - interval '30 seconds';
  if v_name is null then raise exception 'Reaksi hanya tersedia di lobby aktif.'; end if;

  insert into public.quiz_reactions(room_code, player_id, player_name, reaction)
  values (upper(trim(p_room_code)), p_player_id, v_name, p_reaction);
  return jsonb_build_object('sent', true);
end;
$$;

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

create or replace function public.reveal_quiz_question(
  p_room_code text,
  p_host_token text
) returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_room public.quiz_rooms%rowtype;
begin
  select * into v_room from public.quiz_rooms
  where room_code = upper(trim(p_room_code)) for update;
  if not found or v_room.host_token_hash <>
    encode(extensions.digest(convert_to(coalesce(p_host_token, ''), 'UTF8'), 'sha256'), 'hex') then
    raise exception 'Room atau token Host tidak valid.';
  end if;
  if v_room.status <> 'playing' then raise exception 'Tidak ada soal aktif untuk di-reveal.'; end if;
  update public.quiz_players p set wrong_count = wrong_count + 1, streak = 0
  where p.room_code = v_room.room_code
    and not exists (
      select 1 from public.quiz_answers a
      where a.room_code = p.room_code
        and a.player_id = p.player_id
        and a.question_index = v_room.question_index
    );
  insert into public.quiz_answers(room_code, player_id, question_index, choice, is_correct, points)
  select p.room_code, p.player_id, v_room.question_index, null, false, 0
  from public.quiz_players p
  where p.room_code = v_room.room_code
    and not exists (
      select 1 from public.quiz_answers a
      where a.room_code = p.room_code
        and a.player_id = p.player_id
        and a.question_index = v_room.question_index
    );
  update public.quiz_rooms set status = 'revealed', deadline = null
  where room_code = v_room.room_code;
  return jsonb_build_object('revealed', true);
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

create or replace function public.close_quiz_room(
  p_room_code text,
  p_host_token text
) returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
begin
  update public.quiz_rooms set status = 'closed', deadline = null
  where room_code = upper(trim(p_room_code))
    and host_token_hash = encode(
      extensions.digest(convert_to(coalesce(p_host_token, ''), 'UTF8'), 'sha256'),
      'hex'
    );
  if not found then raise exception 'Room atau token Host tidak valid.'; end if;
  return jsonb_build_object('closed', true);
end;
$$;

create or replace function public.leave_quiz_room(
  p_room_code text,
  p_player_id text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if exists(select 1 from public.quiz_rooms where room_code=upper(trim(p_room_code)) and status='waiting') then
    delete from public.quiz_players
    where room_code = upper(trim(p_room_code)) and player_id = p_player_id;
  else
    -- Keep scores and queue entries during a round.
    update public.quiz_players set last_seen=now()-interval '1 minute'
    where room_code=upper(trim(p_room_code)) and player_id=p_player_id;
  end if;
  return jsonb_build_object('left', true);
end;
$$;

revoke all on function public.create_quiz_room(text, text, jsonb) from public;
revoke all on function public.create_quiz_room(text, text, jsonb, boolean) from public;
revoke all on function public.set_quiz_room_memes(text, text, jsonb) from public;
revoke all on function public.quiz_room_memes(text, text, text) from public;
revoke all on function public.join_quiz_room(text, text, text, text) from public;
revoke all on function public.quiz_room_snapshot(text, text, text, integer, text) from public;
revoke all on function public.set_quiz_room_scenes(text, text, jsonb) from public;
revoke all on function public.send_quiz_chat(text, text, text) from public;
revoke all on function public.send_quiz_reaction(text, text, text) from public;
revoke all on function public.start_quiz_room(text, text) from public;
revoke all on function public.submit_quiz_answer(text, text, integer, text) from public;
revoke all on function public.reveal_quiz_question(text, text) from public;
revoke all on function public.advance_quiz_question(text, text) from public;
revoke all on function public.close_quiz_room(text, text) from public;
revoke all on function public.leave_quiz_room(text, text) from public;

grant execute on function public.create_quiz_room(text, text, jsonb) to anon, authenticated;
grant execute on function public.create_quiz_room(text, text, jsonb, boolean) to anon, authenticated;
grant execute on function public.set_quiz_room_memes(text, text, jsonb) to anon, authenticated;
grant execute on function public.quiz_room_memes(text, text, text) to anon, authenticated;
grant execute on function public.join_quiz_room(text, text, text, text) to anon, authenticated;
grant execute on function public.quiz_room_snapshot(text, text, text, integer, text) to anon, authenticated;
grant execute on function public.set_quiz_room_scenes(text, text, jsonb) to anon, authenticated;
grant execute on function public.send_quiz_chat(text, text, text) to anon, authenticated;
grant execute on function public.send_quiz_reaction(text, text, text) to anon, authenticated;
grant execute on function public.start_quiz_room(text, text) to anon, authenticated;
grant execute on function public.submit_quiz_answer(text, text, integer, text) to anon, authenticated;
grant execute on function public.reveal_quiz_question(text, text) to anon, authenticated;
grant execute on function public.advance_quiz_question(text, text) to anon, authenticated;
grant execute on function public.close_quiz_room(text, text) to anon, authenticated;
grant execute on function public.leave_quiz_room(text, text) to anon, authenticated;

-- Refresh the Supabase PostgREST RPC schema cache after applying this script.
notify pgrst, 'reload schema';

