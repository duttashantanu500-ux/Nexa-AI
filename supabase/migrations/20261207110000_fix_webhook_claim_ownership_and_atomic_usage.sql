-- Ensure only one webhook request owns a claim and usage counters cannot lose increments.
create or replace function public.claim_nexa_webhook_event(
  p_webhook_id text,
  p_event_type text
) returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_claimed text;
  v_status text;
begin
  if p_webhook_id is null or length(p_webhook_id) < 1 or length(p_webhook_id) > 255 then
    raise exception 'invalid webhook id';
  end if;

  insert into public.nexa_webhook_events (
    webhook_id, event_type, processing_status, processed_at, updated_at
  ) values (
    p_webhook_id, p_event_type, 'processing', now(), now()
  )
  on conflict (webhook_id) do update
    set event_type = excluded.event_type,
        processing_status = 'processing',
        processed_at = now(),
        updated_at = now()
    where public.nexa_webhook_events.processing_status = 'failed'
       or (
         public.nexa_webhook_events.processing_status = 'processing'
         and public.nexa_webhook_events.updated_at < now() - interval '5 minutes'
       )
  returning processing_status into v_claimed;

  if found then
    return 'claimed';
  end if;

  select processing_status into v_status
    from public.nexa_webhook_events
   where webhook_id = p_webhook_id;

  return coalesce(v_status, 'failed');
end;
$$;

create or replace function public.increment_nexa_run_count(
  p_user_id uuid,
  p_period_key text
) returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count bigint;
begin
  if p_user_id is null or p_period_key is null or length(p_period_key) > 20 then
    raise exception 'invalid usage counter input';
  end if;

  insert into public.nexa_usage_monthly (user_id, period_key, runs_count, updated_at)
  values (p_user_id, p_period_key, 1, now())
  on conflict (user_id, period_key) do update
    set runs_count = coalesce(public.nexa_usage_monthly.runs_count, 0) + 1,
        updated_at = now()
  returning runs_count into v_count;

  return v_count;
end;
$$;

revoke all on function public.claim_nexa_webhook_event(text, text) from public, anon, authenticated;
revoke all on function public.finish_nexa_webhook_event(text, text) from public, anon, authenticated;
revoke all on function public.increment_nexa_run_count(uuid, text) from public, anon, authenticated;
grant execute on function public.claim_nexa_webhook_event(text, text) to service_role;
grant execute on function public.finish_nexa_webhook_event(text, text) to service_role;
grant execute on function public.increment_nexa_run_count(uuid, text) to service_role;
