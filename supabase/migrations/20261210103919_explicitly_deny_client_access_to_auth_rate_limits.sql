drop policy if exists nexa_auth_rate_limits_deny_client_access on public.nexa_auth_rate_limits;
create policy nexa_auth_rate_limits_deny_client_access
on public.nexa_auth_rate_limits
for all
to anon, authenticated
using (false)
with check (false);