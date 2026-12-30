-- Jalankan sekali setelah supabase-setup.sql.
-- Jawaban dan penjelasan hanya dikirim setelah Host mengungkap soal.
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

revoke all on function public.frogs_inside_snapshot(text,text,text) from public;
grant execute on function public.frogs_inside_snapshot(text,text,text) to anon, authenticated;
notify pgrst, 'reload schema';
