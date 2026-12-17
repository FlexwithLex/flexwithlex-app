-- FlexWithLex: core tables and row-level security
-- Applied to Supabase project wfpfsqaosjzugtgrhstl (Sydney, ap-southeast-2)

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('coach','client')),
  client_id text,
  created_at timestamptz not null default now()
);

create table public.coach_state (
  coach_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table public.shared (
  coach_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table public.clients (
  id text primary key,
  coach_id uuid not null references auth.users(id) on delete cascade,
  user_id uuid unique references auth.users(id) on delete set null,
  email text,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create index clients_coach_idx on public.clients(coach_id);

create table public.client_logs (
  client_id text primary key references public.clients(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table public.messages (
  id bigint generated always as identity primary key,
  client_id text not null references public.clients(id) on delete cascade,
  sender text not null check (sender in ('coach','client')),
  body text not null check (char_length(body) between 1 and 5000),
  created_at timestamptz not null default now()
);
create index messages_client_idx on public.messages(client_id, created_at);

-- Helper functions live in a private schema (not exposed through the API)
create schema if not exists private;
grant usage on schema private to authenticated;

create or replace function private.is_coach() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.profiles where id = auth.uid() and role = 'coach');
$$;
create or replace function private.my_client_id() returns text
language sql stable security definer set search_path = public as $$
  select client_id from public.profiles where id = auth.uid() and role = 'client';
$$;
create or replace function private.my_coach_id() returns uuid
language sql stable security definer set search_path = public as $$
  select c.coach_id from public.clients c join public.profiles p on p.client_id = c.id where p.id = auth.uid();
$$;
revoke all on function private.is_coach() from public, anon;
revoke all on function private.my_client_id() from public, anon;
revoke all on function private.my_coach_id() from public, anon;
grant execute on function private.is_coach() to authenticated;
grant execute on function private.my_client_id() to authenticated;
grant execute on function private.my_coach_id() to authenticated;

alter table public.profiles enable row level security;
alter table public.coach_state enable row level security;
alter table public.shared enable row level security;
alter table public.clients enable row level security;
alter table public.client_logs enable row level security;
alter table public.messages enable row level security;

create policy "read own profile" on public.profiles for select to authenticated using (id = (select auth.uid()));

create policy "coach manages own state" on public.coach_state for all to authenticated
  using (coach_id = (select auth.uid()) and (select private.is_coach()))
  with check (coach_id = (select auth.uid()) and (select private.is_coach()));

create policy "coach manages shared" on public.shared for all to authenticated
  using (coach_id = (select auth.uid()) and (select private.is_coach()))
  with check (coach_id = (select auth.uid()) and (select private.is_coach()));
create policy "clients read coach shared" on public.shared for select to authenticated
  using (coach_id = (select private.my_coach_id()));

create policy "coach manages clients" on public.clients for all to authenticated
  using (coach_id = (select auth.uid()) and (select private.is_coach()))
  with check (coach_id = (select auth.uid()) and (select private.is_coach()));
create policy "client reads own row" on public.clients for select to authenticated
  using (id = (select private.my_client_id()));

create policy "client manages own logs" on public.client_logs for all to authenticated
  using (client_id = (select private.my_client_id()))
  with check (client_id = (select private.my_client_id()));
create policy "coach manages client logs" on public.client_logs for all to authenticated
  using (exists(select 1 from public.clients c where c.id = client_id and c.coach_id = (select auth.uid())) and (select private.is_coach()))
  with check (exists(select 1 from public.clients c where c.id = client_id and c.coach_id = (select auth.uid())) and (select private.is_coach()));

create policy "coach reads and sends messages" on public.messages for all to authenticated
  using (exists(select 1 from public.clients c where c.id = client_id and c.coach_id = (select auth.uid())) and (select private.is_coach()))
  with check (sender = 'coach' and exists(select 1 from public.clients c where c.id = client_id and c.coach_id = (select auth.uid())) and (select private.is_coach()));
create policy "client reads own messages" on public.messages for select to authenticated
  using (client_id = (select private.my_client_id()));
create policy "client sends own messages" on public.messages for insert to authenticated
  with check (sender = 'client' and client_id = (select private.my_client_id()));

alter publication supabase_realtime add table public.messages;
