-- Mori Bites profile table for Supabase Auth.
-- Run this file in Supabase Dashboard > SQL Editor.

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name varchar(160) not null default '',
  email varchar(255) not null unique,
  phone varchar(40),
  role varchar(20) not null default 'customer' check (role in ('customer', 'admin')),
  avatar_url text,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, email, avatar_url, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1)),
    new.email,
    coalesce(new.raw_user_meta_data ->> 'avatar_url', new.raw_user_meta_data ->> 'picture'),
    'customer'
  )
  on conflict (id) do update
    set email = excluded.email,
        full_name = case when public.profiles.full_name='' then excluded.full_name else public.profiles.full_name end,
        avatar_url = coalesce(public.profiles.avatar_url,excluded.avatar_url);
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

insert into public.profiles (id, full_name, email, role)
select
  id,
  coalesce(raw_user_meta_data ->> 'full_name', raw_user_meta_data ->> 'name', split_part(email, '@', 1)),
  email,
  'customer'
from auth.users
where email is not null
on conflict (id) do nothing;

drop policy if exists "Users can read own profile" on public.profiles;
create policy "Users can read own profile"
  on public.profiles for select to authenticated
  using (id = (select auth.uid()));

grant update (full_name,phone,avatar_url) on public.profiles to authenticated;
drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile"
  on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

drop policy if exists "Admins can read all profiles" on public.profiles;
create or replace function public.is_mori_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role = 'admin'
  );
$$;

create policy "Admins can read all profiles"
  on public.profiles for select to authenticated
  using ((select public.is_mori_admin()));


  update public.profiles
set role = 'admin'
where email = 'admin.moribites@gmail.com';

-- Keep role changes out of the browser. Promote an account manually in SQL Editor:
-- update public.profiles set role = 'admin' where email = 'admin@example.com';
