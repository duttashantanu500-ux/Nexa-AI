create table if not exists public.missions (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  goal text not null,
  status text not null default 'ready',
  progress integer default 0,
  plan jsonb default '[]'::jsonb,
  activity jsonb default '[]'::jsonb,
  deliverable jsonb,
  result text,
  research_query text,
  error text,
  schedule_cadence text,
  next_run_at timestamptz,
  last_run_at timestamptz,
  checkpoint jsonb default '{}'::jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create table if not exists public.job_queue (
  id uuid primary key default gen_random_uuid(),
  mission_id uuid not null references public.missions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null default 'execute',
  status text not null default 'pending',
  attempts integer default 0,
  max_attempts integer default 3,
  run_after timestamptz default now(),
  locked_at timestamptz,
  last_error text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create index if not exists missions_due_idx on public.missions(status, next_run_at);
create index if not exists missions_user_idx on public.missions(user_id, updated_at desc);
create index if not exists job_queue_due_idx on public.job_queue(status, run_after) where status in ('pending','retry');
create index if not exists job_queue_mission_id_idx on public.job_queue(mission_id);
create index if not exists job_queue_user_id_idx on public.job_queue(user_id);
alter table public.missions enable row level security;
alter table public.job_queue enable row level security;
revoke all on table public.missions from anon;
revoke all on table public.job_queue from anon;
revoke insert, update, delete on table public.job_queue from authenticated;
grant select on table public.job_queue to authenticated;
drop policy if exists missions_own on public.missions;
create policy missions_own on public.missions for all to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);
drop policy if exists jobs_own_read on public.job_queue;
create policy jobs_own_read on public.job_queue for select to authenticated
using ((select auth.uid()) = user_id);