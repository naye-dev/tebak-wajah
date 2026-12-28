-- Uji seri dan masuk kembali. Seluruh data uji di-rollback.
begin;
do $$
declare
  code text := 'F' || upper(substr(md5(random()::text),1,11));
  token text := repeat('y',64);
  result jsonb;
  rejected boolean:=false;
begin
  insert into public.quiz_rooms(room_code,host_token_hash,questions)
  values(code,encode(extensions.digest(convert_to(token,'UTF8'),'sha256'),'hex'),
    '[{"answer":"A","croppedImage":"crop","fullImage":"full"}]'::jsonb);
  perform public.join_quiz_room(code,'test-player-one','Satu');
  perform public.join_quiz_room(code,'test-player-two','Dua');
  perform public.frogs_round_action(code,'start',null,token);
  begin
    perform public.join_quiz_room(code,'test-player-new','Baru');
  exception when others then rejected:=true; end;
  if not rejected then raise exception 'Peserta baru masuk setelah mulai'; end if;
  update public.frogs_rounds set state=jsonb_set(state,'{deadline}','0') where room_code=code;
  perform public.frogs_round_action(code,'advance',null,token);
  perform public.frogs_round_action(code,'buzz','test-player-one');
  perform public.frogs_round_action(code,'buzz','test-player-two');
  perform public.frogs_round_action(code,'wrong',null,token,'{"round":0,"active":0}');
  rejected:=false;
  begin
    perform public.frogs_round_action(code,'wrong',null,token,'{"round":0,"active":0}');
  exception when others then rejected:=true; end;
  if not rejected then raise exception 'Keputusan berulang diterima'; end if;
  perform public.frogs_round_action(code,'abandon',null,token);
  update public.frogs_rounds set state=jsonb_set(state,'{deadline}','0') where room_code=code;
  result:=public.frogs_round_action(code,'advance',null,token);
  if result->>'tie'<>'true' then raise exception 'Ronde penentu gagal'; end if;
  update public.frogs_rounds set state=jsonb_set(state,'{deadline}','0') where room_code=code;
  perform public.frogs_round_action(code,'advance',null,token);
  perform public.frogs_round_action(code,'buzz','test-player-one');
  perform public.frogs_round_action(code,'correct',null,token);
  update public.frogs_rounds set state=jsonb_set(state,'{deadline}','0') where room_code=code;
  result:=public.frogs_round_action(code,'advance',null,token);
  if result->>'phase'<>'FINISHED' or result->>'tieWinner'<>'Satu' then raise exception 'Pemenang seri gagal'; end if;
  perform public.join_quiz_room(code,'test-player-one','Satu');
end $$;
rollback;
