-- Sign up with an email and password, without a confirmation email (Supabase's own mail service only reaches the team).
-- So an address in auth.users may be made up. Two things must not trust it: the university badge, and an account
-- somebody else made with your address before you did.
set search_path = public, extensions;

-- Turn this on together with "Confirm email" in Supabase, once there is a mail service (SMTP).
alter table public.app_settings add column if not exists emails_proven boolean not null default false;

-- The university of an address that really belongs to this person: Google says so, or they typed in a code we sent.
create or replace function public._proven_uni(p_user uuid, p_email text, p_confirmed boolean)
returns text language sql stable security definer set search_path = '' as $$
  select case when p_confirmed and (
      (select s.emails_proven from public.app_settings s)
      or exists (select 1 from auth.identities i
                  where i.user_id = p_user and i.provider = 'google'
                    and lower(i.identity_data ->> 'email') = lower(p_email)
                    and i.identity_data ->> 'email_verified' = 'true'))
    then public._uni_of(p_email) end
$$;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  g     text := new.raw_user_meta_data ->> 'gender';
  guest boolean := coalesce((to_jsonb(new) ->> 'is_anonymous')::boolean, false);
begin
  insert into public.profiles (id, full_name, gender, email_verified, phone_verified, uni, guest)
  values (
    new.id,
    left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 60),
    case when g in ('female', 'male', 'other') then g::public.gender_t end,
    -- a guest has no email to check, and may only try things out while demo mode is on
    new.email_confirmed_at is not null or (guest and (select demo_mode from public.app_settings)),
    new.phone_confirmed_at is not null,
    public._proven_uni(new.id, new.email, new.email_confirmed_at is not null),
    guest
  ) on conflict (id) do nothing;
  insert into public.profile_private (user_id) values (new.id) on conflict do nothing;
  return new;
end;
$$;

create or replace function public.sync_user_verification()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles
     set email_verified = new.email_confirmed_at is not null,
         phone_verified = new.phone_confirmed_at is not null,
         uni = public._proven_uni(new.id, new.email, new.email_confirmed_at is not null)
   where id = new.id;
  return new;
end;
$$;

-- Google proves who owns the address. If an account with a password already used it, that password may be a stranger's:
-- it stops working, and whoever is signed in with it is signed out.
create or replace function public.handle_google_identity()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not (select emails_proven from public.app_settings) then
    update auth.users set encrypted_password = '' where id = new.user_id and coalesce(encrypted_password, '') <> '';
    if found then delete from auth.sessions where user_id = new.user_id; end if;
  end if;
  update public.profiles p
     set uni = public._proven_uni(u.id, u.email, u.email_confirmed_at is not null)
    from auth.users u
   where u.id = new.user_id and p.id = u.id and p.uni is null;
  return new;
end;
$$;

drop trigger if exists on_google_identity on auth.identities;
create trigger on_google_identity after insert on auth.identities
  for each row when (new.provider = 'google') execute function public.handle_google_identity();

revoke execute on function public._proven_uni(uuid, text, boolean), public.handle_google_identity() from public, anon, authenticated;
