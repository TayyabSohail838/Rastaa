-- Demo mode: the seeded people answer by themselves, and some of them turn up on any route in the country.
-- Off by default. seed.sql switches it on. Before real users travel with this app, switch it off:
--   update app_settings set demo_mode = false; select refresh_demo();
set search_path = public, extensions;

alter table public.app_settings add column if not exists demo_mode boolean not null default false;
-- Set on posts made up for one person's route. Only that person can see them.
alter table public.posts add column if not exists demo_for uuid references public.posts (id) on delete cascade;
create index if not exists posts_demo_for_idx on public.posts (demo_for) where demo_for is not null;

-- When somebody last used a demo account. Its automatic answers wait while a person is at the wheel.
create table if not exists public.demo_presence (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  seen_at timestamptz not null default now()
);
alter table public.demo_presence enable row level security;
revoke all on public.demo_presence from anon, authenticated;

create or replace function public._is_demo(p_user uuid) returns boolean
language sql immutable set search_path = '' as $$ select p_user::text like 'a0000000-0000-4000-8000-%' $$;

create or replace function public._is_bot(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public._is_demo(p_user)
     and not exists (select 1 from public.demo_presence where user_id = p_user and seen_at > now() - interval '90 seconds')
$$;

-- Same as before, plus `demo`, so the app can label invented people.
create or replace function public._person(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', p.id, 'name', coalesce(nullif(split_part(p.full_name, ' ', 1), ''), 'Rider'), 'gender', p.gender,
    'verified', p.student_verified, 'uni', p.uni, 'bio', p.bio, 'rides', p.rides_count,
    'thumbsUp', case when p.thumbs_total > 0 then round(100.0 * p.thumbs_up / p.thumbs_total) end,
    'demo', public._is_demo(p.id))
    from public.profiles p where p.id = p_id
$$;

-- Same rule as before, plus: posts made for one person's route are for that person only.
create or replace function public._can_see(viewer public.profiles, p public.posts) returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select p.user_id <> viewer.id
     and public._is_open(p)
     and (p.demo_for is null or exists (select 1 from public.posts m where m.id = p.demo_for and m.user_id = viewer.id))
     and public._welcomes(p.pref_gender, viewer.gender)
     and (not p.verified_only or viewer.student_verified)
     and (not viewer.women_only_mode or o.gender is not distinct from 'female')
     and (not o.women_only_mode or viewer.gender is not distinct from 'female')
     and (not (p.verified_only and p.same_uni) or coalesce(o.uni = viewer.uni, false))
     and not public._blocked(viewer.id, p.user_id)
     and case p.mode
           when 'going' then public._seats_left(p) > 0
           else not exists (select 1 from public.connections c
                             where c.rider_post = p.id and c.status in ('scheduled', 'live'))
         end
    from public.profiles o where o.id = p.user_id
$$;

create or replace function public.my_connections() returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare me public.profiles := public._me();
begin
  if public._is_demo(me.id) then
    insert into public.demo_presence (user_id) values (me.id) on conflict (user_id) do update set seen_at = now();
  end if;
  perform public._sync_rides(me.id);
  return (
    select coalesce(jsonb_agg(public._connection_json(c, me.id) order by c.created_at desc), '[]')
      from public.connections c
     where me.id in (c.rider_id, c.driver_id) and c.status <> 'cancelled'
       and not (c.status = 'declined' and c.updated_at < now() - interval '1 day')
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Three demo people along every new route, wherever it is
-- ---------------------------------------------------------------------------
create or replace function public._demo_company() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare
  me    public.profiles;
  go_at timestamptz := public._next_at(new);
begin
  if tg_op = 'UPDATE' then -- the plan changed, so start again, but keep anyone already agreed with
    delete from public.posts d where d.demo_for = new.id
       and not exists (select 1 from public.connections c
                        where d.id in (c.rider_post, c.driver_post) and (public._seated(c.status) or c.status = 'done'));
  end if;
  if new.status <> 'live' or not public._is_open(new) or not (select demo_mode from public.app_settings) then return null; end if;
  select * into me from public.profiles where id = new.user_id;

  insert into public.posts (demo_for, user_id, mode, from_label, to_label, from_pt, to_pt, route, distance_m, depart_at, flex_min,
                            repeat_days, vehicle, seats, cost_type, notes)
  select new.id, w.id, case new.mode when 'need' then 'going' else 'need' end,
         left('Near ' || coalesce(nullif(new.from_label, ''), 'your start'), 200), left('Near ' || coalesce(nullif(new.to_label, ''), 'your stop'), 200),
         ST_StartPoint(x.g)::geography, ST_EndPoint(x.g)::geography, x.g::geography, ST_Length(x.g::geography),
         greatest(date_trunc('minute', go_at) + make_interval(mins => s.gap), date_trunc('minute', now()) + interval '10 minutes'), 30,
         new.repeat_days, case when new.mode = 'need' then 'car'::public.vehicle_t end, case when new.mode = 'need' then 4 else 1 end, s.cost, s.note
    from (select p.id, row_number() over (order by md5(p.id::text || new.id::text)) as n
            from public.profiles p
           where public._is_demo(p.id) and p.id <> new.user_id
             and right(p.id::text, 2) not in ('01', '06') -- Ayesha and Fatima are for logging in
             and public._welcomes(new.pref_gender, p.gender)
             and (not me.women_only_mode or p.gender = 'female')
             and (not new.verified_only or p.student_verified)
             and (not new.same_uni or p.uni = me.uni)
             and not public._blocked(me.id, p.id)
             and not exists (select 1 from public.posts d where d.demo_for = new.id and d.user_id = p.id)) w
    join (values (1, 0.0::float8, 0.96::float8, 5, 'split', 'I wait five minutes at the pickup.'),
                 (2, 0.06, 1.0, -5, 'free', 'Happy to have company.'),
                 (3, 0.12, 0.85, 10, 'split', null)) as s(n, a, b, gap, cost, note) on s.n = w.n
   cross join lateral (select ST_LineSubstring(new.route::geometry, least(s.a, 3000 / new.distance_m), greatest(s.b, 1 - 5000 / new.distance_m)) as g) x;
  return null;
end;
$$;
drop trigger if exists demo_company on public.posts;
create trigger demo_company
  after insert or update of route, depart_at, flex_min, seats, status, pref_gender, verified_only, same_uni on public.posts
  for each row when (new.demo_for is null and new.id::text not like 'b0000000-%')
  execute function public._demo_company();

-- ---------------------------------------------------------------------------
-- Automatic answers, a few seconds late like a real person
-- ---------------------------------------------------------------------------
create or replace function public._demo_reply(p_text text, p_n int) returns text
language sql immutable set search_path = '' as $$
  -- English by default. A message in Roman Urdu (or Urdu script) gets Roman Urdu mixed with English.
  select case when p_text ~* '\m(kahan|kahaan|kidhar|kab|kitn[aei]|kya|kia|kyun|kaise|kaisi|kese|kon|kaun|konsi|kaunsi|hai|hain|hy|hun|hoon|ho|hoga|hogi|aap|ap|tum|mujhe|mera|meri|apka|apki|nahi|nahin|nai|haan|jee|acha|achha|theek|thik|shukriya|shukria|meherbani|paise|paisa|paisay|gaari|gari|jagah|milna|milen|milte|milein|raha|rahi|rahe|rha|rhi|gaya|gayi|gya|gyi|karo|karna|krna|kro|kar|kr|bhai|yaar|jaldi|abhi|ruko|rukna|baje|der|pohanch|pohnch|bhejo|batao|chalo|ka|ki|ke|ko|aur)\M|[\u0600-\u06FF]'
              then t.mixed else t.english end
    from (values
      (1, '\m(thank|thanks|thx|shukriya|shukria|meherbani)|شکریہ', 'Any time.', 'Koi baat nahi, any time!'),
      (2, '\m(late|wait|traffic|stuck|ruko|rukna)\M|\mder (ho|se)\M', 'No problem, I''ll wait.', 'No problem, aaram se aa jao.'),
      (3, '\m(when|what time|how long|time|kab|kitne baje|kitni der)\M|کب', 'I''ll leave on time, and I have a few minutes to spare.', 'Time par niklenge, paanch das minute ka margin hai.'),
      (4, '\m(here|arrived|at the gate|reached|(pohanch|pohnch|aa|a) (gaya|gayi|gya|gyi))\M', 'Great, I''m almost there too.', 'Great, bas do minute mein pickup par milte hain.'),
      (5, '\m(on my way|coming|aa rah[ai]|aa rh[ai]|nikal\w*|\d+ ?(min|mins|minute|minutes))\M', 'Perfect, see you there.', 'Perfect, phir wahin milte hain.'),
      (6, '\m(number|phone|whatsapp|call)\M', 'Let''s keep it in this chat, I check it all the time.', 'Isi chat mein baat karte hain, yahan reply fast milega.'),
      (7, '\m(money|cost|fuel|petrol|pay|paise|paisa|paisay|rs|rupees|kiraya|kitn[aei])\M', 'We can settle it when we arrive, no stress.', 'Paison ki tension nahi, pohanch kar settle kar lenge.'),
      (8, '\m(where|meet|pickup|location|kahan|kahaan|kidhar|jagah|mil(na|en|te|ein))\M|کہاں', 'Main road near the start works for me. You can drop a pickup pin too.', 'Start ke paas main road theek hai. Chaho to pickup pin bhi drop kar do.'),
      (9, '\m(car|bike|gari|gaari|helmet)\M', 'You will spot it easily, I will have my lights on.', 'Easily pehchan lo ge, lights on hongi.'),
      (10, '\m(hi|hey|hello|salam|salaam|assalam|assalamualaikum|aoa)\M|سلام', 'Walaikum salam! Where should we meet?', 'Walaikum salam! Batao, kahan milna hai?'),
      (11, '', (array['Sounds good.', 'Okay, done.', 'Sure, that works for me.', 'Great, no problem.'])[1 + p_n % 4],
               (array['Theek hai, done.', 'Okay, koi masla nahi.', 'Sure, mere liye theek hai.', 'Theek hai, no problem.'])[1 + p_n % 4])
    ) as t(n, topic, english, mixed)
   where p_text ~* t.topic order by t.n limit 1
$$;

-- One small step for every conversation that waits for a demo person. Runs every 5 seconds.
create or replace function public.run_demo() returns int
language plpgsql security definer set search_path = public, extensions as $$
declare
  c     public.connections;
  last  public.messages;
  bot   uuid;
  human uuid;
  steps int := 0;
begin
  if not (select demo_mode from public.app_settings) or not pg_try_advisory_xact_lock(7301) then return 0; end if;

  for c in select * from public.connections x
            where x.status in ('pending', 'connected', 'scheduled', 'live') and x.ride_at > now() - interval '2 hours'
              and (public._is_bot(x.rider_id) <> public._is_bot(x.driver_id))
            order by x.created_at limit 200
  loop
    bot := case when public._is_bot(c.rider_id) then c.rider_id else c.driver_id end;
    human := case when bot = c.rider_id then c.driver_id else c.rider_id end;
    perform set_config('request.jwt.claim.sub', bot::text, true); -- act as this person
    begin
      if c.status = 'pending' then
        -- 8 to 17 seconds to think about it
        if c.requester_id = human and c.created_at < now() - make_interval(secs => 8 + get_byte(uuid_send(c.id), 15) % 10) then
          begin
            perform public.answer_connection(c.id, true);
          exception when raise_exception then -- no seats left, or too late
            perform public.answer_connection(c.id, false);
          end;
          steps := steps + 1;
        end if;
        continue;
      end if;

      last := null;
      select * into last from public.messages m
       where m.room = c.room and m.sender_id is not null and m.created_at >= c.connected_at order by m.created_at desc limit 1;

      if c.status = 'connected' and not (case when bot = c.rider_id then c.rider_confirmed else c.driver_confirmed end)
         and (case when bot = c.rider_id then c.driver_confirmed else c.rider_confirmed end) then
        if c.updated_at < now() - interval '7 seconds' then
          perform public.confirm_ride(c.room);
          steps := steps + 1;
        end if;
      elsif c.status = 'live' and (case when bot = c.rider_id then c.driver_arrival else c.rider_arrival end) = 'here'
            and (case when bot = c.rider_id then c.rider_arrival else c.driver_arrival end) is null then
        if c.updated_at < now() - interval '9 seconds' then
          perform public.set_arrival(c.room, 'here');
          steps := steps + 1;
        end if;
      elsif last.id is null then
        if c.connected_at < now() - interval '6 seconds' then
          perform public.send_message(c.room, 'Salam ' || public._name(human) || '! Where should we meet?');
          steps := steps + 1;
        end if;
      elsif last.sender_id = human and last.kind is distinct from 'confirm'
            and last.created_at < now() - make_interval(secs => 4 + get_byte(uuid_send(last.id), 15) % 5) then
        perform public.send_message(c.room, case when last.kind = 'pickup' then 'That spot works for me.'
                                                 else public._demo_reply(last.body, get_byte(uuid_send(last.id), 14)) end);
        steps := steps + 1;
      end if;
    exception when others then
      raise warning 'run_demo: % (%)', sqlerrm, c.id; -- one stuck chat must not stop the others
    end;
  end loop;
  perform set_config('request.jwt.claim.sub', '', true);
  return steps;
end;
$$;

-- Keeps the seeded posts leaving within the hour. Takes them down when demo mode is off.
create or replace function public.refresh_demo() returns int
language plpgsql security definer set search_path = public, extensions as $$
declare
  u uuid;
  n int;
begin
  if not (select demo_mode from public.app_settings) then
    update public.posts set status = 'paused' where status = 'live' and (demo_for is not null or id::text like 'b0000000-%');
    return 0;
  end if;
  -- Old requests and unfinished rides are closed, so the drivers' seats become free again.
  for u in select id from auth.users where email like '%@saathchalo.test' loop
    perform public._sync_rides(u);
  end loop;
  update public.posts p
     set status = 'live', repeat_days = '{0,1,2,3,4,5,6}',
         depart_at = date_trunc('hour', now()) + interval '5 minutes' * (ceil(extract(minute from now()) / 5)::int + 4 + right(p.id::text, 2)::int % 7)
   where p.id::text like 'b0000000-0000-4000-8000-0000000000__';
  get diagnostics n = row_count;
  if to_regclass('cron.job_run_details') is not null then
    execute $q$delete from cron.job_run_details where start_time < now() - interval '1 hour'$q$;
  end if;
  return n;
end;
$$;

revoke execute on function public._is_demo(uuid), public._is_bot(uuid), public._person(uuid), public._demo_company(), public._demo_reply(text, int),
                           public.run_demo(), public.refresh_demo()
  from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron with schema pg_catalog;
    perform cron.schedule('refresh-demo', '*/10 * * * *', 'select public.refresh_demo()');
    perform cron.schedule('run-demo', '5 seconds', 'select public.run_demo()');
  end if;
end;
$$;
