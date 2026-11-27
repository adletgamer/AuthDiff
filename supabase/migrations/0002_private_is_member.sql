-- is_member fuera del esquema expuesto por la API REST (advisor 0028/0029).
-- Las políticas RLS la referencian por OID y siguen funcionando.
create schema if not exists private;
alter function public.is_member(uuid) set schema private;
revoke all on function private.is_member(uuid) from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.is_member(uuid) to authenticated;
