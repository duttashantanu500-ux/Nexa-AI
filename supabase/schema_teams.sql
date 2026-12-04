-- Nexa Teams — group AI employees under shared objectives
-- Run in Supabase SQL Editor. Non-destructive.

create table if not exists public.nexa_teams (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  objective text not null default '',
  status text not null default 'active'
    check (status in ('active', 'paused', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists nexa_teams_user_idx
  on public.nexa_teams (user_id, updated_at desc);

create table if not exists public.nexa_team_members (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.nexa_teams(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  employee_id text not null,
  role_label text not null default '',
  responsibilities text not null default '',
  created_at timestamptz not null default now(),
  unique (team_id, employee_id)
);

create index if not exists nexa_team_members_team_idx
  on public.nexa_team_members (team_id);

create table if not exists public.nexa_team_tasks (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.nexa_teams(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  assigned_employee_id text,
  title text not null,
  status text not null default 'pending'
    check (status in (
      'pending', 'running', 'waiting_approval',
      'completed', 'partial', 'failed', 'cancelled'
    )),
  task_id uuid references public.nexa_tasks(id) on delete set null,
  result_summary text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists nexa_team_tasks_team_idx
  on public.nexa_team_tasks (team_id, updated_at desc);

alter table public.nexa_teams enable row level security;
alter table public.nexa_team_members enable row level security;
alter table public.nexa_team_tasks enable row level security;

drop policy if exists nexa_teams_own on public.nexa_teams;
drop policy if exists nexa_teams_owner_all on public.nexa_teams;
create policy nexa_teams_owner_all on public.nexa_teams
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists nexa_team_members_own on public.nexa_team_members;
drop policy if exists nexa_team_members_owner_all on public.nexa_team_members;
create policy nexa_team_members_owner_all on public.nexa_team_members
  for all to authenticated using ((select auth.uid()) = user_id and exists (select 1 from public.nexa_teams t where t.id = team_id and t.user_id = (select auth.uid())))
  with check ((select auth.uid()) = user_id and exists (select 1 from public.nexa_teams t where t.id = team_id and t.user_id = (select auth.uid())));

drop policy if exists nexa_team_tasks_own on public.nexa_team_tasks;
drop policy if exists nexa_team_tasks_owner_all on public.nexa_team_tasks;
create policy nexa_team_tasks_owner_all on public.nexa_team_tasks
  for all to authenticated using ((select auth.uid()) = user_id and exists (select 1 from public.nexa_teams t where t.id = team_id and t.user_id = (select auth.uid())))
  with check ((select auth.uid()) = user_id and exists (select 1 from public.nexa_teams t where t.id = team_id and t.user_id = (select auth.uid())));
