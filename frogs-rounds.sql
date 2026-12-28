-- Run after supabase-setup.sql. All round mutations lock the room row.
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
  s jsonb; hist jsonb; q jsonb; item jsonb; queue jsonb; cfg jsonb;
  host_ok boolean; phase text; act integer; idx integer; n integer; i integer;
  ts bigint; deadline bigint; pts integer; perf integer; winner text;
  scores jsonb; board jsonb; public_queue jsonb; own jsonb; asset text; image_key text;
  prompt text; tied jsonb; k text; score_row record; top_score integer;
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
  if found then s:=g.state; hist:=g.history; end if;
  ts:=floor(extract(epoch from clock_timestamp())*1000)::bigint;
  if p_action='start' then
    if not host_ok or r.status<>'waiting' then raise exception 'Aksi Host tidak valid.'; end if;
    if not exists(select 1 from public.quiz_players where room_code=r.room_code
      and last_seen>now()-interval '30 seconds') then
      raise exception 'Tunggu peserta bergabung.'; end if;
    cfg:=jsonb_build_object(
      'mode',case when p_args->>'mode' in ('hybrid','binary','boss') then p_args->>'mode' else 'hybrid' end,
      'cooldown',coalesce((p_args->>'cooldown')::boolean,true),
      'rebuzz',coalesce((p_args->>'rebuzz')::boolean,false),
      'duration',greatest(5,least(120,coalesce((p_args->>'duration')::integer,15))),
      'tieIndex',greatest(0,least(jsonb_array_length(r.questions)-1,
        coalesce((p_args->>'tieIndex')::integer,jsonb_array_length(r.questions)-1))),
      'auto',coalesce((p_args->>'auto')::boolean,false));
    s:=jsonb_build_object('phase',case when (cfg->>'auto')::boolean then 'BUZZ_OPEN' else 'CLUE_READY' end,
      'round',0,'config',cfg,'queue','[]'::jsonb,'active',-1,'blocked','[]'::jsonb,
      'stage','tight','focus',4,'tiles',jsonb_build_array(4),'prompt',0,
      'remaining',(cfg->>'duration')::integer*1000,'deadline',null,'winner',null,
      'tie',false,'eligible','[]'::jsonb,'tieWinner',null);
    hist:='[]';
    insert into public.frogs_rounds(room_code,state,history) values(r.room_code,s,hist)
      on conflict(room_code) do update set state=excluded.state,history=excluded.history;
    update public.quiz_rooms set status='playing',question_index=0,deadline=null where room_code=r.room_code
      returning status into r.status;
  elsif p_action<>'state' then
    if s is null then raise exception 'Permainan belum dimulai.'; end if;
    phase:=s->>'phase'; idx:=(s->>'round')::integer;
    queue:=s->'queue'; act:=(s->>'active')::integer; cfg:=s->'config';
    if p_action='buzz' then
      if host_ok or phase not in ('BUZZ_OPEN','IMPERSONATE','GUESSING') then raise exception 'Buzzer terkunci.'; end if;
      if (s->'blocked') ? p_player_id or
        (not (s->>'tie')::boolean and (cfg->>'cooldown')::boolean and me.last_won_round=idx-1) then
        raise exception 'Kamu sedang terkunci untuk ronde ini.'; end if;
      if (s->>'tie')::boolean and not ((s->'eligible') ? p_player_id) then
        raise exception 'Khusus peserta yang seri.'; end if;
      if exists(select 1 from jsonb_array_elements(queue) e where e->>'pid'=p_player_id
        and not ((cfg->>'rebuzz')::boolean and phase='BUZZ_OPEN' and e->>'status'='wrong')) then
        raise exception 'Kamu sudah masuk antrean.'; end if;
      if phase in ('IMPERSONATE','GUESSING') and ts > 0 and me.joined_at >
        to_timestamp(coalesce((queue->0->>'ts')::numeric,ts)/1000.0) then
        raise exception 'Tunggu ronde berikutnya.'; end if;
      -- Row lock serializes arrivals. The array index breaks equal millisecond timestamps.
      item:=jsonb_build_object('pid',p_player_id,'name',me.player_name,'ts',ts,
        'status',case when phase='BUZZ_OPEN' then 'active' else 'pending' end);
      queue:=queue||jsonb_build_array(item);
      s:=s||jsonb_build_object('queue',queue);
      if phase='BUZZ_OPEN' then
        s:=s||jsonb_build_object('phase','IMPERSONATE','active',jsonb_array_length(queue)-1,
          'remaining',(cfg->>'duration')::integer*1000,'deadline',null);
      end if;
    elsif p_action='react' then
      if host_ok or phase not in ('GUESSING','IMPERSONATE','SCORING') or
        coalesce(p_args->>'emoji','') not in ('👍','❤️','😂','🔥','👏') then
        raise exception 'Reaksi tidak valid.'; end if;
      if exists(select 1 from public.quiz_reactions where room_code=r.room_code and player_id=p_player_id
        and created_at>clock_timestamp()-interval '500 milliseconds') then
        raise exception 'Tunggu sebentar sebelum mengirim reaksi.'; end if;
      insert into public.quiz_reactions(room_code,player_id,player_name,reaction)
        values(r.room_code,p_player_id,me.player_name,p_args->>'emoji');
      return jsonb_build_object('sent',true);
    else
      if not host_ok then raise exception 'Aksi khusus Host.'; end if;
      if p_action='undo' then
        n:=jsonb_array_length(hist);
        if n=0 then raise exception 'Tidak ada aksi untuk dibatalkan.'; end if;
        item:=hist->(n-1); s:=item->'state';
        hist:=hist-(n-1);
        for score_row in select * from jsonb_to_recordset(item->'scores')
          as x(pid text,score integer,correct_count integer,wrong_count integer,streak integer,
            fastest_wins integer,impersonation_points integer,last_won_round integer)
        loop
          update public.quiz_players set score=score_row.score,correct_count=score_row.correct_count,
            wrong_count=score_row.wrong_count,streak=score_row.streak,fastest_wins=score_row.fastest_wins,
            impersonation_points=score_row.impersonation_points,last_won_round=score_row.last_won_round
            where room_code=r.room_code and player_id=score_row.pid;
        end loop;
        s:=s||jsonb_build_object('deadline',null);
      else
        select coalesce(jsonb_agg(jsonb_build_object('pid',player_id,'score',score,
          'correct_count',correct_count,'wrong_count',wrong_count,'streak',streak,
          'fastest_wins',fastest_wins,'impersonation_points',impersonation_points,
          'last_won_round',last_won_round)),'[]') into scores
          from public.quiz_players where room_code=r.room_code;
        hist:=hist||jsonb_build_array(jsonb_build_object('state',s,'scores',scores));
        if jsonb_array_length(hist)>30 then hist:=hist-0; end if;
        if p_action='open' and phase='CLUE_READY' then
          s:=s||'{"phase":"BUZZ_OPEN"}';
        elsif p_action='clue' and phase in ('CLUE_READY','BUZZ_OPEN','IMPERSONATE','GUESSING') then
          s:=s||jsonb_build_object('stage',case when p_args->>'stage' in ('tight','mid','grid')
            then p_args->>'stage' else s->>'stage' end,
            'focus',greatest(0,least(8,coalesce((p_args->>'focus')::integer,4))));
          if p_args ? 'tile' then
            i:=(p_args->>'tile')::integer;
            if i between 0 and 8 and not ((s->'tiles') @> to_jsonb(i)) then
              s:=s||jsonb_build_object('tiles',(s->'tiles')||to_jsonb(i));
            end if;
          end if;
        elsif p_action='guess' and phase='IMPERSONATE' and act>=0 then
          s:=s||jsonb_build_object('phase','GUESSING','deadline',null);
        elsif p_action in ('correct','wrong','skip') and phase='GUESSING' and act>=0 then
          item:=queue->act; winner:=item->>'pid';
          if p_action='correct' then
            queue:=jsonb_set(queue,array[act::text,'status'],'"won"');
            pts:=case when cfg->>'mode' in ('hybrid','binary') then 100 else 0 end;
            update public.quiz_players set score=score+pts,correct_count=correct_count+1,
              fastest_wins=fastest_wins+case when act=0 then 1 else 0 end,
              last_won_round=idx,streak=streak+1 where room_code=r.room_code and player_id=winner;
            s:=s||jsonb_build_object('queue',queue,'winner',winner,'stage','full',
              'phase',case when cfg->>'mode'='binary' then 'ROUND_END' else 'SCORING' end,'deadline',null);
          else
            queue:=jsonb_set(queue,array[act::text,'status'],to_jsonb(case when p_action='wrong' then 'wrong'::text else 'skipped'::text end));
            if p_action='wrong' then
              s:=s||jsonb_build_object('blocked',(s->'blocked')||to_jsonb(winner));
              update public.quiz_players set wrong_count=wrong_count+1,streak=0
                where room_code=r.room_code and player_id=winner;
            end if;
            n:=-1;
            for i in 0..jsonb_array_length(queue)-1 loop
              if queue->i->>'status'='pending' then n:=i; exit; end if;
            end loop;
            if n>=0 then queue:=jsonb_set(queue,array[n::text,'status'],'"active"'); end if;
            s:=s||jsonb_build_object('queue',queue,'active',n,'phase',case when n<0 then 'BUZZ_OPEN' else 'IMPERSONATE' end,
              'remaining',(cfg->>'duration')::integer*1000,'deadline',null,'prompt',0);
            if n<0 and (cfg->>'rebuzz')::boolean then
              s:=s||jsonb_build_object('blocked','[]'::jsonb);
            end if;
          end if;
        elsif p_action='reset' and phase in ('BUZZ_OPEN','IMPERSONATE','GUESSING') then
          s:=s||jsonb_build_object('queue','[]'::jsonb,'blocked','[]'::jsonb,'active',-1,
            'phase','BUZZ_OPEN','deadline',null,'remaining',(cfg->>'duration')::integer*1000);
        elsif p_action='abandon' and phase in ('CLUE_READY','BUZZ_OPEN','IMPERSONATE','GUESSING') and not (s->>'tie')::boolean then
          s:=s||'{"phase":"ROUND_END","stage":"full","winner":null,"active":-1,"deadline":null}';
        elsif p_action='timer' and phase='IMPERSONATE' then
          k:=p_args->>'command';
          if k='start' and s->>'deadline' is null then
            deadline:=ts+(s->>'remaining')::bigint;
            s:=s||jsonb_build_object('deadline',deadline);
          elsif k='pause' then
            deadline:=coalesce((s->>'deadline')::bigint,ts);
            s:=s||jsonb_build_object('remaining',greatest(0,deadline-ts),'deadline',null);
          elsif k='reset' then
            s:=s||jsonb_build_object('remaining',(cfg->>'duration')::integer*1000,'deadline',null);
          else raise exception 'Perintah timer tidak valid.'; end if;
        elsif p_action='reroll' and phase='IMPERSONATE' then
          s:=s||jsonb_build_object('prompt',((s->>'prompt')::integer+1+floor(random()*5)::integer)%6);
        elsif p_action='award' and phase='SCORING' then
          winner:=s->>'winner'; perf:=(p_args->>'points')::integer;
          if winner is null or perf is null or
            (cfg->>'mode'='hybrid' and perf not in (20,40,60,80,100)) or
            (cfg->>'mode'='boss' and perf not in (50,100,150,200)) then
            raise exception 'Nilai tidak valid.'; end if;
          update public.quiz_players set score=score+perf,impersonation_points=impersonation_points+perf
            where room_code=r.room_code and player_id=winner;
          s:=s||'{"phase":"ROUND_END","deadline":null}';
        elsif p_action='next' and phase='ROUND_END' then
          n:=jsonb_array_length(r.questions);
          if (s->>'tie')::boolean then
            s:=s||jsonb_build_object('phase','FINISHED','tieWinner',s->>'winner');
          elsif idx+1>=n then
            select max(score) into top_score from public.quiz_players where room_code=r.room_code;
            select coalesce(jsonb_agg(player_id),'[]') into tied from public.quiz_players
              where room_code=r.room_code and score=top_score;
            if jsonb_array_length(tied)>1 then
              s:=s||jsonb_build_object('round',n,'tie',true,'eligible',tied);
            else s:=s||jsonb_build_object('phase','FINISHED'); end if;
          else s:=s||jsonb_build_object('round',idx+1); end if;
          if s->>'phase'<>'FINISHED' then
            s:=s||jsonb_build_object('phase',case when (cfg->>'auto')::boolean then 'BUZZ_OPEN' else 'CLUE_READY' end,
              'queue','[]'::jsonb,'active',-1,'blocked','[]'::jsonb,'winner',null,'stage','tight',
              'focus',4,'tiles',jsonb_build_array(4),'prompt',0,'deadline',null,
              'remaining',(cfg->>'duration')::integer*1000);
          end if;
        else raise exception 'Aksi tidak sesuai fase permainan.'; end if;
      end if;
    end if;
    update public.frogs_rounds set state=s,history=hist where room_code=r.room_code;
    update public.quiz_rooms set question_index=least((s->>'round')::integer,jsonb_array_length(questions)-1),
      status=case when s->>'phase'='FINISHED' then 'finished' else 'playing' end,
      deadline=null where room_code=r.room_code returning status into r.status;
  end if;
  if s is null then return jsonb_build_object('phase','LOBBY','roomStatus',r.status); end if;
  idx:=(s->>'round')::integer; phase:=s->>'phase'; cfg:=s->'config';
  q:=r.questions->(case when (s->>'tie')::boolean then (cfg->>'tieIndex')::integer
    else least(idx,jsonb_array_length(r.questions)-1) end);
  select coalesce(jsonb_agg(jsonb_build_object('name',e->>'name','status',e->>'status',
    'deltaMs',(e->>'ts')::bigint-(s->'queue'->0->>'ts')::bigint,
    'isYou',e->>'pid'=p_player_id) order by ord),'[]') into public_queue
    from jsonb_array_elements(s->'queue') with ordinality as a(e,ord);
  select coalesce(jsonb_agg(jsonb_build_object('name',player_name,'score',score,
    'correct',correct_count,'fastest',fastest_wins,'impersonation',impersonation_points,
    'character_id',character_id,'isYou',player_id=p_player_id) order by score desc,correct_count desc,player_name),'[]')
    into board from public.quiz_players where room_code=r.room_code;
  select player_name into winner from public.quiz_players where room_code=r.room_code and player_id=s->>'winner';
  own:=null;
  if not host_ok then
    own:=jsonb_build_object('name',me.player_name,'score',me.score,'character_id',me.character_id,
      'cooldown',coalesce(not (s->>'tie')::boolean and (cfg->>'cooldown')::boolean and me.last_won_round=idx-1,false),
      'blocked',(s->'blocked') ? p_player_id,'eligible',not (s->>'tie')::boolean or (s->'eligible') ? p_player_id);
  end if;
  asset:=case when s->>'stage'='full' then q->>'fullImage'
    when s->>'stage' in ('mid','grid') and host_ok then q->>'fullImage'
    when host_ok then q->>'croppedImage' else null end;
  -- Only the Host receives the source photo while the clue is concealed.
  image_key:=idx::text||':'||(s->>'stage');
  return jsonb_build_object('phase',phase,'roomStatus',r.status,'round',idx,'total',jsonb_array_length(r.questions),
    'config',cfg,'stage',s->>'stage','focus',s->'focus','tiles',s->'tiles',
    'queue',public_queue,'active',s->'active','prompt',s->'prompt','winner',winner,
    'answer',case when host_ok or phase in ('SCORING','ROUND_END','FINISHED') then q->>'answer' else null end,
    'division',case when phase in ('SCORING','ROUND_END','FINISHED') then q->>'division' else null end,
    'question',q->>'question','imageKey',image_key,
    'image',case when (host_ok or s->>'stage'='full') and coalesce(p_asset_key,'')<>image_key then asset else null end,
    'remaining',s->'remaining','deadline',s->'deadline','serverMs',ts,
    'tie',s->'tie','canUndo',jsonb_array_length(hist)>0,
    'tieWinner',case when phase='FINISHED' then (select player_name from public.quiz_players
      where room_code=r.room_code and player_id=s->>'tieWinner') else null end,
    'reactions',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'emoji',reaction) order by id),'[]') from
      (select id,reaction from public.quiz_reactions where room_code=r.room_code
       and created_at>now()-interval '4 seconds' order by id desc limit 12) recent),
    'board',board,'you',own,'host',host_ok);
end;
$$;
revoke all on function public.frogs_round_action(text,text,text,text,jsonb,text) from public;
grant execute on function public.frogs_round_action(text,text,text,text,jsonb,text) to anon, authenticated;
notify pgrst, 'reload schema';
