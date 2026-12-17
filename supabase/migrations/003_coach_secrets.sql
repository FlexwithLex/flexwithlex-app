-- Private per-coach settings (e.g. the secret Google Calendar iCal address).
-- RLS on with no policies: only the server (service role) can read or write it.
create table if not exists public.coach_secrets (
  coach_id uuid primary key references auth.users(id) on delete cascade,
  ical_url text,
  updated_at timestamptz not null default now()
);
alter table public.coach_secrets enable row level security;
revoke all on public.coach_secrets from anon, authenticated;
