-- Run after both setup files. The transaction rolls back all test data.
begin;
do $$
declare
  code text := 'F' || upper(substr(md5(random()::text),1,11));
  token text := repeat('x',64);
  result jsonb;
  rejected boolean := false;
begin
  insert into public.quiz_rooms(room_code,host_token_hash,questions)
  values(code,encode(extensions.digest(convert_to(token,'UTF8'),'sha256'),'hex'),
    '[{"answer":"A","question":"Satu","croppedImage":"crop1","fullImage":"full1"},
      {"answer":"B","question":"Dua","croppedImage":"crop2","fullImage":"full2"}]'::jsonb);
  perform public.join_quiz_room(code,'player-one','Satu');
  perform public.join_quiz_room(code,'player-two','Dua');
  result:=public.frogs_round_action(code,'start',null,token,'{"mode":"binary","auto":true,"tieIndex":0}');
  if result->>'roomStatus'<>'playing' then raise exception 'Room status failed'; end if;
  begin
    perform public.join_quiz_room(code,'new-player','Baru');
  exception when others then rejected:=true; end;
  if not rejected then raise exception 'New player joined after start'; end if;
  perform public.join_quiz_room(code,'player-one','Satu');
  perform public.frogs_round_action(code,'buzz','player-one');
  perform public.frogs_round_action(code,'guess',null,token);
  result:=public.frogs_round_action(code,'correct',null,token);
  if result->>'phase'<>'ROUND_END' then raise exception 'Binary scoring failed'; end if;
  perform public.frogs_round_action(code,'next',null,token);
  perform public.frogs_round_action(code,'buzz','player-two');
  perform public.frogs_round_action(code,'guess',null,token);
  perform public.frogs_round_action(code,'correct',null,token);
  result:=public.frogs_round_action(code,'next',null,token);
  if result->>'tie'<>'true' then raise exception 'Tie-break failed'; end if;
  perform public.frogs_round_action(code,'buzz','player-one');
  perform public.frogs_round_action(code,'guess',null,token);
  perform public.frogs_round_action(code,'correct',null,token);
  result:=public.frogs_round_action(code,'next',null,token);
  if result->>'phase'<>'FINISHED' or result->>'tieWinner'<>'Satu' then raise exception 'Tie winner failed'; end if;
  perform public.join_quiz_room(code,'player-one','Satu');
end $$;
rollback;

begin;
do $$
declare
  code text := 'B' || upper(substr(md5(random()::text),1,11));
  token text := repeat('y',64);
  result jsonb;
begin
  insert into public.quiz_rooms(room_code,host_token_hash,questions)
  values(code,encode(extensions.digest(convert_to(token,'UTF8'),'sha256'),'hex'),
    '[{"answer":"Target","question":"Siapa","croppedImage":"crop","fullImage":"full"}]'::jsonb);
  perform public.join_quiz_room(code,'player-one','Satu');
  perform public.frogs_round_action(code,'start',null,token,'{"mode":"boss","auto":true,"rebuzz":true}');
  perform public.frogs_round_action(code,'buzz','player-one');
  perform public.frogs_round_action(code,'guess',null,token);
  result:=public.frogs_round_action(code,'wrong',null,token);
  if result->>'phase'<>'BUZZ_OPEN' then raise exception 'Rebuzz did not reopen'; end if;
  perform public.frogs_round_action(code,'buzz','player-one');
  perform public.frogs_round_action(code,'guess',null,token);
  result:=public.frogs_round_action(code,'correct',null,token);
  if result->>'phase'<>'SCORING' or (result->'board'->0->>'score')::integer<>0 then
    raise exception 'Boss scoring phase failed'; end if;
  result:=public.frogs_round_action(code,'award',null,token,'{"points":200}');
  if (result->'board'->0->>'score')::integer<>200 then raise exception 'Boss score failed'; end if;
end $$;
rollback;
