-- AuthDiff: esquema inicial. Escrito antes del evento; sin aplicar todavía.
-- Todas las tablas con RLS. Las escrituras de trabajos e informes las hace
-- el servidor con la service role; los usuarios solo leen lo de su organización.

create extension if not exists pgcrypto;

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

create table public.memberships (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'member')),
  created_at timestamptz not null default now(),
  primary key (organization_id, user_id)
);

create table public.api_keys (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  key_hash text not null unique,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

create table public.policies (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now()
);

-- Versiones inmutables: no hay política de update ni delete.
create table public.policy_versions (
  id uuid primary key default gen_random_uuid(),
  policy_id uuid not null references public.policies(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  version integer not null check (version > 0),
  rules jsonb not null,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  unique (policy_id, version)
);

create table public.verifications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  idempotency_key text not null,
  request_hash text not null,
  cluster text not null check (cluster in ('devnet', 'mainnet-beta')),
  multisig_address text not null,
  proposal_address text not null,
  policy_version_id uuid not null references public.policy_versions(id),
  checks text[] not null,
  status text not null default 'pending' check (status in ('pending', 'running', 'completed', 'failed')),
  stage text not null default 'queued' check (stage in ('queued', 'reading_state', 'simulating', 'evaluating', 'done')),
  error text,
  workflow_run_id text,
  revalidates uuid references public.verifications(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, idempotency_key)
);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  verification_id uuid not null unique references public.verifications(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  verdict text not null check (verdict in ('PASS', 'POLICY_VIOLATION', 'REVIEW_REQUIRED', 'INCONCLUSIVE')),
  engine_version text not null,
  report jsonb not null,
  created_at timestamptz not null default now()
);

create index on public.verifications (organization_id, created_at desc);
create index on public.reports (organization_id, created_at desc);
create index on public.memberships (user_id);
create index on public.api_keys (organization_id);
create index on public.policies (organization_id);
create index on public.policy_versions (organization_id);
create index on public.verifications (policy_version_id);
create index on public.verifications (revalidates);
create index on public.reports (organization_id);

-- Pertenencia a la organización, usada por las políticas RLS (se mueve a private en 0002).
create or replace function public.is_member(org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.organization_id = org and m.user_id = (select auth.uid())
  );
$$;
revoke execute on function public.is_member(uuid) from anon;

alter table public.organizations enable row level security;
alter table public.memberships enable row level security;
alter table public.api_keys enable row level security;
alter table public.policies enable row level security;
alter table public.policy_versions enable row level security;
alter table public.verifications enable row level security;
alter table public.reports enable row level security;

create policy "miembros leen su organización" on public.organizations
  for select to authenticated using (public.is_member(id));
create policy "miembros ven las membresías de su organización" on public.memberships
  for select to authenticated using (public.is_member(organization_id));
create policy "miembros leen políticas" on public.policies
  for select to authenticated using (public.is_member(organization_id));
create policy "miembros leen versiones de política" on public.policy_versions
  for select to authenticated using (public.is_member(organization_id));
create policy "miembros leen verificaciones" on public.verifications
  for select to authenticated using (public.is_member(organization_id));
create policy "miembros leen informes" on public.reports
  for select to authenticated using (public.is_member(organization_id));
-- api_keys: sin políticas para usuarios; solo el servidor las gestiona.

-- Evidencias: bucket privado, ruta <organization_id>/<verification_id>/...
insert into storage.buckets (id, name, public) values ('evidence', 'evidence', false)
  on conflict (id) do nothing;

create policy "miembros leen evidencias de su organización" on storage.objects
  for select to authenticated
  using (bucket_id = 'evidence' and public.is_member(((storage.foldername(name))[1])::uuid));
