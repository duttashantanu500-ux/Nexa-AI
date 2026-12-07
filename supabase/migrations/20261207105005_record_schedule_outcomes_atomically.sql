-- Make repeated scheduler failure accounting atomic.
create or replace function public.record_nexa_schedule_failure(
  p_schedule_id uuid,
  p_status text
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_schedule_id is null then
    raise exception 'invalid schedule id';
  end if;
  update public.nexa_schedules
     set last_run_status = left(coalesce(p_status, 'failed'), 80),
         consecutive_failures = coalesce(consecutive_failures, 0) + 1,
         updated_at = now()
   where id = p_schedule_id;
  return found;
end;
$$;

create or replace function public.record_nexa_schedule_success(
  p_schedule_id uuid
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_schedule_id is null then
    raise exception 'invalid schedule id';
  end if;
  update public.nexa_schedules
     set last_run_status = 'succeeded',
         consecutive_failures = 0,
         updated_at = now()
   where id = p_schedule_id;
  return found;
end;
$$;

revoke all on function public.record_nexa_schedule_failure(uuid, text) from public, anon, authenticated;
revoke all on function public.record_nexa_schedule_success(uuid) from public, anon, authenticated;
grant execute on function public.record_nexa_schedule_failure(uuid, text) to service_role;
grant execute on function public.record_nexa_schedule_success(uuid) to service_role;
