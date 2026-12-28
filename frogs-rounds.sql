-- Jalankan setelah supabase-setup.sql. Buat room baru setelah pembaruan ini.
create table if not exists public.frogs_rounds (
  room_code text primary key references public.quiz_rooms(room_code) on delete cascade,
  state jsonb not null,
  history jsonb not null default '[]'
);
alter table public.frogs_rounds enable row level security;
revoke all on public.frogs_rounds from anon, authenticated;
alter table public.quiz_players add column if not exists fastest_wins integer not null default 0;
alter table public.quiz_players add column if not exists impersonation_points integer not null default 0;
alter table public.quiz_players add column if not exists last_won_round integer;

create or replace function public.frogs_round_action(
  p_room_code text, p_action text, p_player_id text default null,
  p_host_token text default null, p_args jsonb default '{}', p_asset_key text default null
) returns jsonb
language plpgsql security definer
set search_path = public, extensions, pg_temp
as $$
declare
  r public.quiz_rooms%rowtype;
  g public.frogs_rounds%rowtype;
  me public.quiz_players%rowtype;
  s jsonb; q jsonb; queue jsonb; item jsonb; board jsonb; public_queue jsonb; own jsonb;
  host_ok boolean; phase text; idx integer; i integer; next_i integer; n integer;
  ts bigint; winner_id text; winner_name text; asset text; image_key text;
  tied jsonb; top_score integer;
begin
  if p_action='state' then
    select * into r from public.quiz_rooms where room_code=upper(trim(p_room_code));
  else
    select * into r from public.quiz_rooms where room_code=upper(trim(p_room_code)) for update;
  end if;
  if not found then raise exception 'Room tidak ditemukan.'; end if;
  host_ok := p_host_token is not null and r.host_token_hash =
    encode(extensions.digest(convert_to(coalesce(p_host_token,''),'UTF8'),'sha256'),'hex');
  if p_host_token is not null and not host_ok then raise exception 'Token Host tidak valid.'; end if;
  if not host_ok then
    select * into me from public.quiz_players where room_code=r.room_code and player_id=p_player_id;
    if not found then raise exception 'Peserta belum bergabung.'; end if;
    update public.quiz_players set last_seen=now() where room_code=r.room_code and player_id=p_player_id
      and last_seen<now()-interval '10 seconds';
  end if;
  select * into g from public.frogs_rounds where room_code=r.room_code;
  if found then s:=g.state; end if;
  ts:=floor(extract(epoch from clock_timestamp())*1000)::bigint;

  if p_action='start' then
    if not host_ok or r.status<>'waiting' then raise exception 'Aksi Host tidak valid.'; end if;
    if not exists(select 1 from public.quiz_players where room_code=r.room_code
      and last_seen>now()-interval '30 seconds') then raise exception 'Tunggu peserta bergabung.'; end if;
    if jsonb_array_length(r.questions)<1 then raise exception 'Belum ada foto ronde.'; end if;
    s:=jsonb_build_object('phase','PREPARE','round',0,'queue','[]'::jsonb,'active',-1,
      'stage','tight','deadline',ts+5000,'winner',null,'tie',false,'eligible','[]'::jsonb,'tieWinner',null);
    insert into public.frogs_rounds(room_code,state,history) values(r.room_code,s,'[]')
      on conflict(room_code) do update set state=excluded.state,history=excluded.history;
    update public.quiz_rooms set status='playing',question_index=0,deadline=null
      where room_code=r.room_code returning status into r.status;
  elsif p_action<>'state' then
    if s is null then raise exception 'Permainan belum dimulai.'; end if;
    phase:=s->>'phase'; idx:=(s->>'round')::integer; queue:=s->'queue';
    if p_action in ('correct','wrong','abandon') and p_args ? 'round' then
      if (p_args->>'round')::integer<>idx then raise exception 'Ronde sudah berubah. Muat status terbaru.'; end if;
      if p_action in ('correct','wrong') and (p_args->>'active')::integer<>(s->>'active')::integer then
        raise exception 'Giliran sudah berubah. Muat status terbaru.';
      end if;
    end if;
    if p_action='buzz' then
      if host_ok or phase not in ('BUZZ_OPEN','IMPERSONATE') then raise exception 'Acungan belum dibuka.'; end if;
      if (s->>'tie')::boolean and not ((s->'eligible') ? p_player_id) then
        raise exception 'Khusus peserta yang seri.'; end if;
      if exists(select 1 from jsonb_array_elements(queue) e where e->>'pid'=p_player_id) then
        raise exception 'Kamu sudah mendapat giliran ronde ini.'; end if;
      queue:=queue||jsonb_build_array(jsonb_build_object('pid',p_player_id,'name',me.player_name,
        'ts',ts,'status','pending'));
      if phase='BUZZ_OPEN' then
        next_i:=-1;
        for i in 0..jsonb_array_length(queue)-1 loop
          if queue->i->>'status'='pending' then next_i:=i; exit; end if;
        end loop;
        queue:=jsonb_set(queue,array[next_i::text,'status'],'"active"');
        s:=s||jsonb_build_object('queue',queue,'active',next_i,'phase','IMPERSONATE');
      else
        s:=s||jsonb_build_object('queue',queue);
      end if;
    else
      if not host_ok then raise exception 'Aksi khusus Host.'; end if;
      if p_action='advance' then
        -- Permintaan berulang setelah pergantian tidak mengubah ronde lagi.
        if phase in ('PREPARE','ROUND_END') and coalesce((s->>'deadline')::bigint,ts+1)<=ts then
          if phase='PREPARE' then
            s:=s||jsonb_build_object('phase','BUZZ_OPEN','deadline',null);
          else
            n:=jsonb_array_length(r.questions);
            if (s->>'tie')::boolean then
              s:=s||jsonb_build_object('phase','FINISHED','deadline',null,'tieWinner',s->>'winnerName');
            elsif idx+1>=n then
              select max(score) into top_score from public.quiz_players where room_code=r.room_code;
              select coalesce(jsonb_agg(player_id),'[]') into tied from public.quiz_players
                where room_code=r.room_code and score=top_score;
              if jsonb_array_length(tied)>1 then
                s:=s||jsonb_build_object('round',n,'tie',true,'eligible',tied);
              else
                s:=s||jsonb_build_object('phase','FINISHED','deadline',null);
              end if;
            else s:=s||jsonb_build_object('round',idx+1);
            end if;
            if s->>'phase'<>'FINISHED' then
              s:=s||jsonb_build_object('phase','PREPARE','queue','[]'::jsonb,'active',-1,
                'stage','tight','winner',null,'winnerName',null,'deadline',ts+5000);
            end if;
          end if;
        end if;
      elsif p_action in ('correct','wrong') and phase='IMPERSONATE' and (s->>'active')::integer>=0 then
        i:=(s->>'active')::integer; item:=queue->i; winner_id:=item->>'pid';
        if p_action='correct' then
          queue:=jsonb_set(queue,array[i::text,'status'],'"won"');
          update public.quiz_players set score=score+100,correct_count=correct_count+1,
            fastest_wins=fastest_wins+case when i=0 then 1 else 0 end,
            last_won_round=idx,streak=streak+1 where room_code=r.room_code and player_id=winner_id;
          s:=s||jsonb_build_object('queue',queue,'phase','ROUND_END','stage','full',
            'winner',winner_id,'winnerName',item->>'name','deadline',ts+4000);
        else
          queue:=jsonb_set(queue,array[i::text,'status'],'"wrong"');
          update public.quiz_players set wrong_count=wrong_count+1,streak=0
            where room_code=r.room_code and player_id=winner_id;
          next_i:=-1;
          for i in 0..jsonb_array_length(queue)-1 loop
            if queue->i->>'status'='pending' then next_i:=i; exit; end if;
          end loop;
          if next_i>=0 then queue:=jsonb_set(queue,array[next_i::text,'status'],'"active"'); end if;
          s:=s||jsonb_build_object('queue',queue,'active',next_i,
            'phase',case when next_i>=0 then 'IMPERSONATE' else 'BUZZ_OPEN' end);
        end if;
      elsif p_action='abandon' and phase in ('PREPARE','BUZZ_OPEN','IMPERSONATE') then
        s:=s||jsonb_build_object('phase','ROUND_END','stage','full','winner',null,
          'winnerName',null,'deadline',ts+4000,'active',-1);
      else raise exception 'Aksi tidak sesuai tahap permainan.'; end if;
    end if;
    update public.frogs_rounds set state=s where room_code=r.room_code;
    update public.quiz_rooms set question_index=least((s->>'round')::integer,jsonb_array_length(questions)-1),
      status=case when s->>'phase'='FINISHED' then 'finished' else 'playing' end,deadline=null
      where room_code=r.room_code returning status into r.status;
  end if;
  if s is null then return jsonb_build_object('version',3,'phase','LOBBY','roomStatus',r.status); end if;
  idx:=(s->>'round')::integer; phase:=s->>'phase';
  q:=r.questions->(case when (s->>'tie')::boolean then jsonb_array_length(r.questions)-1
    else least(idx,jsonb_array_length(r.questions)-1) end);
  select coalesce(jsonb_agg(jsonb_build_object('name',e->>'name','status',e->>'status',
    'isYou',e->>'pid'=p_player_id) order by ord),'[]') into public_queue
    from jsonb_array_elements(s->'queue') with ordinality as a(e,ord);
  select coalesce(jsonb_agg(jsonb_build_object('name',player_name,'score',score,'correct',correct_count,
    'fastest',fastest_wins,'isYou',player_id=p_player_id) order by score desc,correct_count desc,player_name),'[]')
    into board from public.quiz_players where room_code=r.room_code;
  own:=null;
  if not host_ok then
    own:=jsonb_build_object('name',me.player_name,'score',me.score,
      'eligible',not (s->>'tie')::boolean or (s->'eligible') ? p_player_id);
  end if;
  asset:=case when s->>'stage'='full' then q->>'fullImage' else q->>'croppedImage' end;
  image_key:=idx::text||':'||(s->>'stage');
  return jsonb_build_object('version',3,'phase',phase,'roomStatus',r.status,'round',idx,'total',jsonb_array_length(r.questions),
    'stage',s->>'stage','queue',public_queue,'active',s->'active','winner',s->>'winnerName',
    'answer',case when host_ok or phase in ('ROUND_END','FINISHED') then q->>'answer' else null end,
    'division',case when phase in ('ROUND_END','FINISHED') then q->>'division' else null end,
    'imageKey',image_key,'image',case when host_ok and coalesce(p_asset_key,'')<>image_key then asset else null end,
    'deadline',s->'deadline','serverMs',ts,'tie',s->'tie','tieWinner',s->>'tieWinner',
    'board',board,'you',own,'host',host_ok);
end;
$$;
revoke all on function public.frogs_round_action(text,text,text,text,jsonb,text) from public;
grant execute on function public.frogs_round_action(text,text,text,text,jsonb,text) to anon, authenticated;
notify pgrst, 'reload schema';
