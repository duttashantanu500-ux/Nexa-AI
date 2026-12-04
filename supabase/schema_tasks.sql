-- Nexa workforce storage and owner access.
-- Safe to re-run. Run in the Supabase SQL editor for a new project.

create table if not exists public.nexa_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  objective text not null,
  status text not null default 'pending' check (status in ('pending','running','waiting_approval','completed','partial','failed','cancelled')),
  source text not null default 'chat' check (source in ('chat','employee','team','schedule')),
  employee_id text,
  plan jsonb not null default '[]'::jsonb,
  result_summary text,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists nexa_tasks_user_updated_idx on public.nexa_tasks(user_id, updated_at desc);
create index if not exists nexa_tasks_user_status_idx on public.nexa_tasks(user_id, status);

create table if not exists public.nexa_task_steps (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.nexa_tasks(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  step_index integer not null default 0,
  title text not null,
  toolkit text,
  tool_slug text,
  args jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending','approved','running','waiting_approval','completed','partial','failed','cancelled','skipped')),
  requires_approval boolean not null default false,
  read_only boolean not null default true,
  result jsonb,
  result_summary text,
  error text,
  verified boolean not null default false,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  unique(task_id, step_index)
);
create index if not exists nexa_task_steps_task_idx on public.nexa_task_steps(task_id, step_index);
create index if not exists nexa_task_steps_user_idx on public.nexa_task_steps(user_id, created_at desc);

alter table public.nexa_tasks enable row level security;
alter table public.nexa_task_steps enable row level security;
drop policy if exists nexa_tasks_own on public.nexa_tasks;
drop policy if exists nexa_tasks_owner_all on public.nexa_tasks;
create policy nexa_tasks_owner_all on public.nexa_tasks for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists nexa_task_steps_own on public.nexa_task_steps;
drop policy if exists nexa_task_steps_owner_all on public.nexa_task_steps;
create policy nexa_task_steps_owner_all on public.nexa_task_steps for all to authenticated
  using (((select auth.uid()) = user_id) and exists (
    select 1 from public.nexa_tasks t where t.id = task_id and t.user_id = (select auth.uid())
  ))
  with check (((select auth.uid()) = user_id) and exists (
    select 1 from public.nexa_tasks t where t.id = task_id and t.user_id = (select auth.uid())
  ));

-- Owner access follows the owning employee or run.
drop policy if exists nexa_connections_own on public.nexa_connections;
drop policy if exists nexa_connections_owner_all on public.nexa_connections;
create policy nexa_connections_owner_all on public.nexa_connections for all to authenticated
  using ((select auth.uid()) = owner_user_id) with check ((select auth.uid()) = owner_user_id);
drop policy if exists nexa_employee_chats_own on public.nexa_employee_chats;
drop policy if exists nexa_employee_chats_owner_all on public.nexa_employee_chats;
create policy nexa_employee_chats_owner_all on public.nexa_employee_chats for all to authenticated
  using ((select auth.uid()) = owner_user_id) with check ((select auth.uid()) = owner_user_id);
drop policy if exists nexa_agents_own on public.nexa_agents;
drop policy if exists nexa_agents_owner_all on public.nexa_agents;
create policy nexa_agents_owner_all on public.nexa_agents for all to authenticated
  using ((select auth.uid()) = owner_user_id) with check ((select auth.uid()) = owner_user_id);
drop policy if exists nexa_agent_versions_own on public.nexa_agent_versions;
drop policy if exists nexa_agent_versions_owner_all on public.nexa_agent_versions;
create policy nexa_agent_versions_owner_all on public.nexa_agent_versions for all to authenticated
  using (exists (select 1 from public.nexa_agents a where a.id = agent_id and a.owner_user_id = (select auth.uid())))
  with check (exists (select 1 from public.nexa_agents a where a.id = agent_id and a.owner_user_id = (select auth.uid())));
drop policy if exists nexa_schedules_own on public.nexa_schedules;
drop policy if exists nexa_schedules_owner_all on public.nexa_schedules;
create policy nexa_schedules_owner_all on public.nexa_schedules for all to authenticated
  using (exists (select 1 from public.nexa_agents a where a.id = agent_id and a.owner_user_id = (select auth.uid())))
  with check (exists (select 1 from public.nexa_agents a where a.id = agent_id and a.owner_user_id = (select auth.uid())));
drop policy if exists nexa_runs_own on public.nexa_runs;
drop policy if exists nexa_runs_owner_all on public.nexa_runs;
create policy nexa_runs_owner_all on public.nexa_runs for all to authenticated
  using (exists (select 1 from public.nexa_agents a where a.id = agent_id and a.owner_user_id = (select auth.uid())))
  with check (exists (select 1 from public.nexa_agents a where a.id = agent_id and a.owner_user_id = (select auth.uid())));
drop policy if exists nexa_run_steps_own on public.nexa_run_steps;
drop policy if exists nexa_run_steps_owner_all on public.nexa_run_steps;
create policy nexa_run_steps_owner_all on public.nexa_run_steps for all to authenticated
  using (exists (select 1 from public.nexa_runs r join public.nexa_agents a on a.id = r.agent_id where r.id = run_id and a.owner_user_id = (select auth.uid())))
  with check (exists (select 1 from public.nexa_runs r join public.nexa_agents a on a.id = r.agent_id where r.id = run_id and a.owner_user_id = (select auth.uid())));
drop policy if exists nexa_approvals_own on public.nexa_approvals;
drop policy if exists nexa_approvals_owner_all on public.nexa_approvals;
create policy nexa_approvals_owner_all on public.nexa_approvals for all to authenticated
  using (exists (select 1 from public.nexa_runs r join public.nexa_agents a on a.id = r.agent_id where r.id = run_id and a.owner_user_id = (select auth.uid())))
  with check (exists (select 1 from public.nexa_runs r join public.nexa_agents a on a.id = r.agent_id where r.id = run_id and a.owner_user_id = (select auth.uid())));


-- Signed-in users can access only their own application data.
drop policy if exists business_own on public.business_contexts;
create policy business_own on public.business_contexts for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists conversations_own on public.conversations;
create policy conversations_own on public.conversations for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists memories_own on public.memories;
create policy memories_own on public.memories for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists messages_own on public.messages;
create policy messages_own on public.messages for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists subs_select_own on public.nexa_subscriptions;
create policy subs_select_own on public.nexa_subscriptions for select to authenticated
  using ((select auth.uid()) = user_id);
drop policy if exists usage_select_own on public.nexa_usage_monthly;
create policy usage_select_own on public.nexa_usage_monthly for select to authenticated
  using ((select auth.uid()) = user_id);
drop policy if exists profiles_own on public.profiles;
create policy profiles_own on public.profiles for all to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

revoke all on table public.business_contexts, public.conversations, public.memories,
  public.messages, public.nexa_subscriptions, public.nexa_usage_monthly, public.profiles,
  public.nexa_tasks, public.nexa_task_steps, public.nexa_connections,
  public.nexa_employee_chats, public.nexa_agents, public.nexa_agent_versions,
  public.nexa_schedules, public.nexa_runs, public.nexa_run_steps, public.nexa_approvals
from anon;

-- Tokens and webhook events are server-only.
alter table public.nexa_oauth_tokens enable row level security;
alter table public.nexa_webhook_events enable row level security;
revoke all on table public.nexa_oauth_tokens from public, anon, authenticated;
revoke all on table public.nexa_webhook_events from public, anon, authenticated;
grant all on table public.nexa_oauth_tokens to service_role;
grant all on table public.nexa_webhook_events to service_role;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.nexa_init_free_subscription() from public, anon, authenticated;
