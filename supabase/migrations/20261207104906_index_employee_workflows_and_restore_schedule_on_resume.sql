-- Remove redundant task-step indexes and add indexes for hot foreign-key joins.
drop index if exists public.nexa_task_steps_task_idx;
drop index if exists public.nexa_task_steps_task_step_unique;

create index if not exists messages_user_id_idx
  on public.messages (user_id);
create index if not exists nexa_approvals_run_id_idx
  on public.nexa_approvals (run_id);
create index if not exists nexa_approvals_run_step_id_idx
  on public.nexa_approvals (run_step_id);
create index if not exists nexa_schedules_agent_id_idx
  on public.nexa_schedules (agent_id);

-- Resuming an employee with an existing schedule must make it due again.
create or replace function public.set_nexa_agent_status(
  p_user_id uuid,
  p_agent_id uuid,
  p_status text
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_enabled boolean;
begin
  if p_user_id is null or p_agent_id is null
     or p_status not in ('draft', 'active', 'paused', 'archived', 'ready', 'failed', 'needs_setup') then
    raise exception 'invalid employee status input';
  end if;

  update public.nexa_agents
     set status = p_status, updated_at = now()
   where id = p_agent_id and owner_user_id = p_user_id;
  if not found then
    return false;
  end if;

  v_enabled := p_status in ('active', 'ready');
  update public.nexa_schedules
     set enabled = v_enabled,
         next_run_at = case when v_enabled then coalesce(next_run_at, now()) else null end,
         updated_at = now()
   where agent_id = p_agent_id;
  return true;
end;
$$;

revoke all on function public.set_nexa_agent_status(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.set_nexa_agent_status(uuid, uuid, text) to service_role;
