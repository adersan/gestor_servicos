-- Servicos de fornecedor vinculados a um servico do catalogo do cliente.
-- Lista de ids de supplier_services; ao lancar o servico, esses itens entram
-- automaticamente na parte de fornecedor do lancamento (lancamento novo apenas).
alter table public.service_catalog
  add column if not exists supplier_service_ids jsonb not null default '[]'::jsonb;
