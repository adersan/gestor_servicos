-- Codigo automatico em todos os cadastros.
-- Novos: clients, suppliers, client_requesters, payment_methods (code integer, sequencia propria,
-- preenchida por trigger quando o insert nao traz codigo - cobre tambem os insert feitos pelas
-- Netlify Functions dos portais). Existentes sem codigo recebem numero pela ordem de cadastro.
-- service_catalog e supplier_services ja tinham code (texto): so preenche os que estao vazios,
-- continuando a partir do maior codigo numerico ja usado.

do $$
declare
  t text;
begin
  foreach t in array array['clients', 'suppliers', 'client_requesters', 'payment_methods'] loop
    execute format('alter table public.%I add column if not exists code integer', t);

    execute format($f$
      with numbered as (
        select id, row_number() over (order by created_at asc, id asc) as seq
        from public.%I
        where code is null
      )
      update public.%I x
      set code = numbered.seq + coalesce((select max(code) from public.%I), 0)
      from numbered
      where x.id = numbered.id
    $f$, t, t, t);

    execute format('create sequence if not exists public.%I', t || '_code_seq');
    execute format('select setval(%L, greatest(coalesce((select max(code) from public.%I), 0), 1), coalesce((select max(code) from public.%I), 0) > 0)',
      'public.' || t || '_code_seq', t, t);
    execute format('create unique index if not exists %I on public.%I (code)', t || '_code_idx', t);
  end loop;
end $$;

create or replace function public.assign_automatic_code()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.code is null then
    new.code := nextval(format('public.%I', tg_table_name || '_code_seq')::regclass);
  end if;
  return new;
end;
$$;

drop trigger if exists clients_assign_code on public.clients;
create trigger clients_assign_code before insert on public.clients
  for each row execute function public.assign_automatic_code();
drop trigger if exists suppliers_assign_code on public.suppliers;
create trigger suppliers_assign_code before insert on public.suppliers
  for each row execute function public.assign_automatic_code();
drop trigger if exists client_requesters_assign_code on public.client_requesters;
create trigger client_requesters_assign_code before insert on public.client_requesters
  for each row execute function public.assign_automatic_code();
drop trigger if exists payment_methods_assign_code on public.payment_methods;
create trigger payment_methods_assign_code before insert on public.payment_methods
  for each row execute function public.assign_automatic_code();

-- Catalogo de servicos: codigos vazios recebem o proximo numero, pela ordem de cadastro.
with base as (
  select coalesce(max(code::integer), 0) as top
  from public.service_catalog
  where code ~ '^[0-9]{1,9}$'
), numbered as (
  select id, row_number() over (order by created_at asc, id asc) as seq
  from public.service_catalog
  where code is null or btrim(code) = ''
)
update public.service_catalog c
set code = (numbered.seq + base.top)::text
from numbered, base
where c.id = numbered.id;

-- Servicos de fornecedor: o codigo e unico por fornecedor, entao a contagem recomeca em cada um.
with base as (
  select supplier_id, coalesce(max(code::integer), 0) as top
  from public.supplier_services
  where code ~ '^[0-9]{1,9}$'
  group by supplier_id
), numbered as (
  select id, supplier_id, row_number() over (partition by supplier_id order by created_at asc, id asc) as seq
  from public.supplier_services
  where code is null or btrim(code) = ''
)
update public.supplier_services s
set code = (numbered.seq + coalesce(base.top, 0))::text
from numbered
left join base on base.supplier_id = numbered.supplier_id
where s.id = numbered.id;
