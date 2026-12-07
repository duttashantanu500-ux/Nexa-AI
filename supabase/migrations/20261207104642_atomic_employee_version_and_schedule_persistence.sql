-- Make employee, version, and schedule persistence one atomic database transaction.
create or replace function public.save_nexa_agent(
  p_user_id uuid,
  p_agent_id uuid,
  p_name text,
  p_description text,
  p_status text,
  p_steps jsonb,
  p_schedule jsonb,
  p_schedule_present boolean
) returns table(id uuid, version integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_agent_id uuid;
  v_version integer;
  v_schedule_id uuid;
  v_frequency text;
  v_type text;
  v_enabled boolean;
  v_time text;
  v_timezone text;
  v_next_run timestamptz;
  v_day_of_week integer;
  v_day_of_month integer;
begin
  if p_user_id is null or nullif(btrim(p_name), '') is null then
    raise exception 'invalid employee input';
  end if;
  if length(p_name) > 120 or length(coalesce(p_description, '')) > 500 then
    raise exception 'employee input too long';
  end if;
  if p_status not in ('draft', 'active', 'paused', 'archived', 'ready', 'failed', 'needs_setup') then
    raise exception 'invalid employee status';
  end if;
  if p_steps is null or jsonb_typeof(p_steps) <> 'array' then
    raise exception 'invalid employee steps';
  end if;

  if p_agent_id is not null then
    select a.id, a.current_version + 1
      into v_agent_id, v_version
      from public.nexa_agents a
     where a.id = p_agent_id and a.owner_user_id = p_user_id
     for update;
    if v_agent_id is null then
      raise exception 'employee_not_found';
    end if;

    update public.nexa_agents
       set name = btrim(p_name),
           description = coalesce(p_description, ''),
           status = p_status,
           current_version = v_version,
           updated_at = now()
     where public.nexa_agents.id = v_agent_id
       and public.nexa_agents.owner_user_id = p_user_id;
  else
    insert into public.nexa_agents (owner_user_id, name, description, status, current_version)
    values (p_user_id, btrim(p_name), coalesce(p_description, ''), p_status, 1)
    returning id into v_agent_id;
    v_version := 1;
  end if;

  insert into public.nexa_agent_versions (agent_id, version, steps, created_by)
  values (v_agent_id, v_version, p_steps, p_user_id);

  if coalesce(p_schedule_present, false) then
    v_frequency := coalesce(p_schedule->>'frequency', 'once');
    v_type := case v_frequency
      when 'daily' then 'daily'
      when 'weekly' then 'weekly'
      when 'monthly' then 'monthly'
      else 'one_time'
    end;
    v_enabled := coalesce((p_schedule->>'enabled')::boolean, false) and v_frequency <> 'once';
    v_time := coalesce(nullif(p_schedule->>'time', ''), '09:00');
    v_timezone := coalesce(nullif(p_schedule->>'timezone', ''), 'UTC');
    v_next_run := nullif(p_schedule->>'next_run_at', '')::timestamptz;
    v_day_of_week := nullif(p_schedule->>'day_of_week', '')::integer;
    v_day_of_month := nullif(p_schedule->>'day_of_month', '')::integer;

    if v_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
      raise exception 'invalid schedule time';
    end if;
    if not exists (select 1 from pg_timezone_names where name = v_timezone) then
      raise exception 'invalid schedule timezone';
    end if;
    if v_frequency = 'weekly' and (v_day_of_week is null or v_day_of_week < 0 or v_day_of_week > 6) then
      v_day_of_week := 1;
    end if;
    if v_frequency = 'monthly' and (v_day_of_month is null or v_day_of_month < 1 or v_day_of_month > 31) then
      v_day_of_month := 1;
    end if;
    if v_enabled and v_next_run is null then
      raise exception 'enabled schedule requires next run time';
    end if;

    select s.id into v_schedule_id
      from public.nexa_schedules s
     where s.agent_id = v_agent_id
     order by s.created_at
     limit 1
     for update;

    if v_schedule_id is not null then
      update public.nexa_schedules
         set type = v_type,
             timezone = v_timezone,
             time_of_day = v_time,
             day_of_week = v_day_of_week,
             day_of_month = v_day_of_month,
             enabled = v_enabled,
             next_run_at = case when v_enabled then v_next_run else null end,
             updated_at = now()
       where public.nexa_schedules.id = v_schedule_id;
    elsif v_enabled then
      insert into public.nexa_schedules (
        agent_id, type, timezone, time_of_day, day_of_week, day_of_month,
        enabled, next_run_at
      ) values (
        v_agent_id, v_type, v_timezone, v_time, v_day_of_week, v_day_of_month,
        true, v_next_run
      );
    end if;
  end if;

  return query select v_agent_id, v_version;
end;
$$;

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
         next_run_at = case when v_enabled then next_run_at else null end,
         updated_at = now()
   where agent_id = p_agent_id;
  return true;
end;
$$;

revoke all on function public.save_nexa_agent(uuid, uuid, text, text, text, jsonb, jsonb, boolean) from public, anon, authenticated;
revoke all on function public.set_nexa_agent_status(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.save_nexa_agent(uuid, uuid, text, text, text, jsonb, jsonb, boolean) to service_role;
grant execute on function public.set_nexa_agent_status(uuid, uuid, text) to service_role;
