-- Cola de simulación: la web encola, el worker persistente (Surfpool) reclama,
-- simula y deja el resultado. La web re-evalúa con la misma entrada guardada.

-- Entrada exacta del motor (sin simulación) para re-evaluar de forma determinista.
alter table public.verifications add column if not exists evaluation_input jsonb;

create table public.simulation_jobs (
  id uuid primary key default gen_random_uuid(),
  verification_id uuid not null unique references public.verifications(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  cluster text not null check (cluster in ('devnet', 'mainnet-beta')),
  multisig_address text not null,
  transaction_index text not null check (transaction_index ~ '^\d{1,19}$'),
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  attempts int not null default 0,
  result jsonb,
  error text,
  worker_id text,
  claimed_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now()
);

create index on public.simulation_jobs (status, created_at);
create index on public.simulation_jobs (organization_id, created_at desc);

alter table public.simulation_jobs enable row level security;

create policy "miembros leen sus trabajos de simulación"
  on public.simulation_jobs for select
  to authenticated
  using (private.is_member(organization_id));

-- Reclama un trabajo de forma atómica. Reintenta los que quedaron colgados
-- más de 10 minutos, hasta 3 intentos. Solo para el rol de servicio.
create or replace function public.claim_simulation_job(p_worker_id text)
returns setof public.simulation_jobs
language sql
security invoker
set search_path = ''
as $$
  update public.simulation_jobs j
     set status = 'running',
         attempts = j.attempts + 1,
         worker_id = p_worker_id,
         claimed_at = now()
   where j.id = (
     select id from public.simulation_jobs
      where status = 'queued'
         or (status = 'running' and claimed_at < now() - interval '10 minutes' and attempts < 3)
      order by created_at
      for update skip locked
      limit 1
   )
  returning j.*;
$$;

revoke all on function public.claim_simulation_job(text) from public, anon, authenticated;
grant execute on function public.claim_simulation_job(text) to service_role;
