drop function if exists public.increment_nexa_run_count(uuid, text);

create or replace function public.increment_nexa_run_count(
  p_user_id uuid,
  p_period_key text,
  p_max_runs integer
) returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count bigint;
begin
  if p_user_id is null or p_period_key is null or length(p_period_key) > 20
     or p_max_runs is null or p_max_runs < 1 then
    raise exception 'invalid usage counter input';
  end if;

  insert into public.nexa_usage_monthly (user_id, period_key, runs_count, updated_at)
  values (p_user_id, p_period_key, 1, now())
  on conflict (user_id, period_key) do update
    set runs_count = coalesce(public.nexa_usage_monthly.runs_count, 0) + 1,
        updated_at = now()
    where coalesce(public.nexa_usage_monthly.runs_count, 0) < p_max_runs
  returning runs_count into v_count;

  if not found then
    return null;
  end if;
  return v_count;
end;
$$;

revoke all on function public.increment_nexa_run_count(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.increment_nexa_run_count(uuid, text, integer) to service_role;
