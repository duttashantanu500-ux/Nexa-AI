-- Atomic Dodo webhook claims. Existing rows are already processed.
alter table public.nexa_webhook_events
  add column if not exists processing_status text not null default 'processed'
    check (processing_status in ('processing', 'processed', 'failed')),
  add column if not exists updated_at timestamptz not null default now();

create or replace function public.claim_nexa_webhook_event(
  p_webhook_id text,
  p_event_type text
) returns text
language plpgsql
security definer
set search_path = public
as $$
declare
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
       );

  select processing_status into v_status
    from public.nexa_webhook_events
   where webhook_id = p_webhook_id;

  return coalesce(v_status, 'failed');
end;
$$;

create or replace function public.finish_nexa_webhook_event(
  p_webhook_id text,
  p_status text
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_status not in ('processed', 'failed') then
    raise exception 'invalid webhook status';
  end if;

  update public.nexa_webhook_events
     set processing_status = p_status,
         processed_at = now(),
         updated_at = now()
   where webhook_id = p_webhook_id
     and processing_status = 'processing';

  return found;
end;
$$;

revoke all on function public.claim_nexa_webhook_event(text, text) from public, anon, authenticated;
revoke all on function public.finish_nexa_webhook_event(text, text) from public, anon, authenticated;
grant execute on function public.claim_nexa_webhook_event(text, text) to service_role;
grant execute on function public.finish_nexa_webhook_event(text, text) to service_role;
