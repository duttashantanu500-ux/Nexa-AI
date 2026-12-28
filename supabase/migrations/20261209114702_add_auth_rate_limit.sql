create table if not exists public.nexa_auth_rate_limits (
  key_hash text not null,
  window_start timestamptz not null,
  attempts integer not null default 0,
  primary key (key_hash, window_start)
);
alter table public.nexa_auth_rate_limits enable row level security;
revoke all on public.nexa_auth_rate_limits from anon, authenticated;
grant all on public.nexa_auth_rate_limits to service_role;

create or replace function public.consume_auth_rate_limit(
  p_key_hash text,
  p_limit integer default 10,
  p_window_seconds integer default 900
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_window timestamptz;
  v_attempts integer;
begin
  if p_key_hash is null or length(p_key_hash) <> 64
     or p_limit < 1 or p_window_seconds < 1 then
    raise exception 'invalid rate limit arguments';
  end if;
  v_window := to_timestamp(
    floor(extract(epoch from clock_timestamp()) / p_window_seconds) * p_window_seconds
  );
  insert into public.nexa_auth_rate_limits(key_hash, window_start, attempts)
  values (p_key_hash, v_window, 1)
  on conflict (key_hash, window_start)
  do update set attempts = public.nexa_auth_rate_limits.attempts + 1
  returning attempts into v_attempts;

  delete from public.nexa_auth_rate_limits
  where window_start < clock_timestamp() - interval '2 days';

  return v_attempts <= p_limit;
end;
$$;
revoke all on function public.consume_auth_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_auth_rate_limit(text, integer, integer) to service_role;