-- Nexa workforce tasks / multi-step execution persistence
-- Run in Supabase SQL Editor. Non-destructive (IF NOT EXISTS).

create table if not exists public.nexa_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  objective text not null,
  status text not null default 'pending'
    check (status in (
      'pending', 'running', 'waiting_approval',
      'completed', 'partial', 'failed', 'cancelled'
    )),
  source text not null default 'chat'
    check (source in ('chat', 'employee', 'team', 'schedule')),
  employee_id text,
  plan jsonb not null default '[]'::jsonb,
  result_summary text,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz
);

create index if not exists nexa_tasks_user_updated_idx
  on public.nexa_tasks (user_id, updated_at desc);

create index if not exists nexa_tasks_user_status_idx
  on public.nexa_tasks (user_id, status);

create table if not exists public.nexa_task_steps (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.nexa_tasks(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  step_index int not null default 0,
  title text not null,
  toolkit text,
  tool_slug text,
  args jsonb default '{}'::jsonb,
  status text not null default 'pending'
    check (status in (
      'pending', 'running', 'waiting_approval', 'approved',
      'completed', 'partial', 'failed', 'cancelled', 'skipped'
    )),
  requires_approval boolean not null default false,
  read_only boolean not null default true,
  approved_at timestamptz,
  result jsonb,
  result_summary text,
  error text,
  verified boolean not null default false,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists nexa_task_steps_task_step_unique
  on public.nexa_task_steps (task_id, step_index);

create index if not exists nexa_task_steps_task_idx
  on public.nexa_task_steps (task_id, step_index);

create index if not exists nexa_task_steps_user_idx
  on public.nexa_task_steps (user_id, created_at desc);

alter table public.nexa_tasks enable row level security;
alter table public.nexa_task_steps enable row level security;

drop policy if exists "nexa_tasks_own" on public.nexa_tasks;
create policy "nexa_tasks_own" on public.nexa_tasks
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "nexa_task_steps_own" on public.nexa_task_steps;
create policy "nexa_task_steps_own" on public.nexa_task_steps
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);


-- Safe upgrade for existing installations: add one-time approval state.
alter table public.nexa_task_steps
  add column if not exists approved_at timestamptz;

alter table public.nexa_task_steps
  drop constraint if exists nexa_task_steps_status_check;

alter table public.nexa_task_steps
  add constraint nexa_task_steps_status_check
  check (status in (
    'pending', 'running', 'waiting_approval', 'approved',
    'completed', 'partial', 'failed', 'cancelled', 'skipped'
  ));
