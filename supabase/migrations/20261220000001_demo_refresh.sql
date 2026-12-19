-- Keeps the demo alive at any hour: the demo people's posts always leave within the next hour.
-- Only touches the seeded posts, which have fixed ids b0000000-0000-4000-8000-0000000000NN.
set search_path = public, extensions;

create or replace function public.refresh_demo() returns int
language plpgsql security definer set search_path = public, extensions as $$
declare
  u uuid;
  n int;
begin
  -- Old requests and unfinished rides are closed, so the drivers' seats become free again.
  for u in select id from auth.users where email like '%@saathchalo.test' loop
    perform public._sync_rides(u);
  end loop;
  update public.posts p
     set status = 'live', repeat_days = '{0,1,2,3,4,5,6}',
         depart_at = date_trunc('hour', now()) + interval '5 minutes' * (ceil(extract(minute from now()) / 5)::int + 4 + right(p.id::text, 2)::int % 7)
   where p.id::text like 'b0000000-0000-4000-8000-0000000000__';
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function public.refresh_demo() from public, anon, authenticated;

-- Runs every 10 minutes on Supabase. Local tests have no pg_cron and skip this.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron with schema pg_catalog;
    perform cron.schedule('refresh-demo', '*/10 * * * *', 'select public.refresh_demo()');
  end if;
end;
$$;
