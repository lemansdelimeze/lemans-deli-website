-- Additive migration: does not change the active campaign, orders, or stock.
begin;
create table if not exists public.preorder_email_log (
  preorder_id uuid not null references public.preorders(id) on delete cascade,
  event text not null check(event in ('customer_received','customer_confirmed','customer_cancelled','merchant_received')),
  status text not null check(status in ('sending','sent','failed')),
  attempt_token uuid not null,
  attempted_at timestamptz not null default now(),
  sent_at timestamptz,
  provider_id text,
  last_error text,
  primary key(preorder_id,event)
);
alter table public.preorder_email_log enable row level security;
revoke all on public.preorder_email_log from public,anon,authenticated;
grant select,insert,update on public.preorder_email_log to service_role;

-- An event is claimed once; concurrent requests cannot both send it.
-- If the worker dies, the claim becomes retryable after 2 minutes.
create or replace function public.claim_preorder_email(p_id uuid,p_event text,p_token uuid)
returns boolean
language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  insert into public.preorder_email_log as l(preorder_id,event,status,attempt_token,attempted_at)
  values(p_id,p_event,'sending',p_token,clock_timestamp())
  on conflict(preorder_id,event) do update
    set status='sending',attempt_token=excluded.attempt_token,attempted_at=excluded.attempted_at,last_error=null
    where l.status='failed' or (l.status='sending' and l.attempted_at < clock_timestamp()-interval '2 minutes');
  return found;
end; $$;
revoke all on function public.claim_preorder_email(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.claim_preorder_email(uuid,text,uuid) to service_role;
commit;
