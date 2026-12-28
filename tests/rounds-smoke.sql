-- Run after both setup files in a Supabase SQL Editor. All test data rolls back.
begin;
do $$
declare
  code text := 'T' || upper(substr(md5(random()::text),1,11));
  token text := repeat('x',64);
  result jsonb;
begin
  insert into public.quiz_rooms(room_code,host_token_hash,questions)
  values(code,encode(extensions.digest(convert_to(token,'UTF8'),'sha256'),'hex'),
    '[{"answer":"Target","question":"Siapa","croppedImage":"crop","fullImage":"full"}]'::jsonb);
  insert into public.quiz_players(room_code,player_id,player_name)
    values(code,'test-player-one','Satu'),(code,'test-player-two','Dua');
  result:=public.frogs_round_action(code,'start',null,token,'{"mode":"hybrid"}');
  if result->>'phase'<>'CLUE_READY' then raise exception 'Start failed'; end if;
  perform public.frogs_round_action(code,'open',null,token);
  result:=public.frogs_round_action(code,'buzz','test-player-one');
  if result->>'phase'<>'IMPERSONATE' then raise exception 'Performance first failed'; end if;
  result:=public.frogs_round_action(code,'buzz','test-player-two');
  if result->>'phase'<>'IMPERSONATE' or jsonb_array_length(result->'queue')<>2 then
    raise exception 'Queue failed'; end if;
  perform public.frogs_round_action(code,'guess',null,token);
  result:=public.frogs_round_action(code,'wrong',null,token);
  if result->>'active'<>'1' or result->>'phase'<>'IMPERSONATE' then raise exception 'Advance queue failed'; end if;
  perform public.frogs_round_action(code,'guess',null,token);
  result:=public.frogs_round_action(code,'correct',null,token);
  if result->>'phase'<>'SCORING' or result->>'stage'<>'full' then raise exception 'Correct failed'; end if;
  result:=public.frogs_round_action(code,'award',null,token,'{"points":80}');
  if result->>'phase'<>'ROUND_END' or (result->'board'->0->>'score')::integer<>180 then
    raise exception 'Scoring failed'; end if;
  result:=public.frogs_round_action(code,'undo',null,token);
  if result->>'phase'<>'SCORING' or (result->'board'->0->>'score')::integer<>100 then
    raise exception 'Undo failed'; end if;
  perform public.frogs_round_action(code,'award',null,token,'{"points":80}');
  result:=public.frogs_round_action(code,'next',null,token);
  if result->>'phase'<>'FINISHED' then raise exception 'Finish failed'; end if;
  raise notice 'Frogs round smoke test passed';
end $$;
rollback;
