-- Jalankan setelah kedua file SQL utama. Seluruh data uji di-rollback.
begin;
do $$
declare
  code text := 'T' || upper(substr(md5(random()::text),1,11));
  token text := repeat('x',64);
  result jsonb;
begin
  insert into public.quiz_rooms(room_code,host_token_hash,questions)
  values(code,encode(extensions.digest(convert_to(token,'UTF8'),'sha256'),'hex'),
    '[{"answer":"Target","croppedImage":"crop","fullImage":"full"}]'::jsonb);
  insert into public.quiz_players(room_code,player_id,player_name)
    values(code,'one','Satu'),(code,'two','Dua');
  result:=public.frogs_round_action(code,'start',null,token);
  if result->>'phase'<>'PREPARE' then raise exception 'Persiapan gagal'; end if;
  update public.frogs_rounds set state=jsonb_set(state,'{deadline}','0') where room_code=code;
  result:=public.frogs_round_action(code,'advance',null,token);
  if result->>'phase'<>'BUZZ_OPEN' then raise exception 'Pembukaan gagal'; end if;
  perform public.frogs_round_action(code,'buzz','one');
  perform public.frogs_round_action(code,'buzz','two');
  result:=public.frogs_round_action(code,'state',null,token);
  if result->>'active'<>'0' then raise exception 'Antrean gagal'; end if;
  perform public.frogs_round_action(code,'wrong',null,token);
  result:=public.frogs_round_action(code,'state',null,token);
  if result->>'active'<>'1' then raise exception 'Giliran berikutnya gagal'; end if;
  result:=public.frogs_round_action(code,'correct',null,token);
  if result->>'phase'<>'ROUND_END' or result->>'stage'<>'full'
    or (result->'board'->0->>'score')::integer<>100 then raise exception 'Hasil gagal'; end if;
  update public.frogs_rounds set state=jsonb_set(state,'{deadline}','0') where room_code=code;
  result:=public.frogs_round_action(code,'advance',null,token);
  if result->>'phase'<>'FINISHED' then raise exception 'Akhir gagal'; end if;
end $$;
rollback;
