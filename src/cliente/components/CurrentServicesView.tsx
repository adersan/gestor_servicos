import { useState } from "react";

import { formatMoney, requesterName, searchableText } from "@/acompanhamento/format";
import { groupedServices, type ServiceGroup } from "@/acompanhamento/grouping";
import { advanceFilterField, FILTER_FIELD_CLASS, FILTER_LABEL_CLASS } from "@/cliente/components/filterKeys";
import { ServiceTable } from "@/cliente/components/ServiceTable";
import { matchesStatusFilter } from "@/cliente/format";
import type { ClientServiceItem } from "@/cliente/types";

function byDateDesc(a: ServiceGroup<ClientServiceItem>, b: ServiceGroup<ClientServiceItem>) {
  return b.primary.service_date.localeCompare(a.primary.service_date)
    || requesterName(a.primary).localeCompare(requesterName(b.primary), "pt-BR");
}

export function CurrentServicesView({ services }: { services: ClientServiceItem[] }) {
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");

  const needle = searchableText(search);
  const items = services.filter((item) =>
    (!start || item.service_date >= start)
    && (!end || item.service_date <= end)
    && matchesStatusFilter(item.status, status)
    && (!needle || searchableText(item.service_name, item.reference, item.status, item.requested_by).includes(needle)));
  const groups = groupedServices(items).sort(byDateDesc);
  const total = items.reduce((sum, item) => sum + Number(item.amount), 0);
  const count = items.filter((item) => !item.is_secondary).length;

  return (
    <div className="grid grid-cols-1 gap-5">
      <div className="grid grid-cols-2 gap-3">
        <article className="rounded-xl border border-line bg-[#eef6ff] p-4">
          <span className="block text-xs text-muted">Consumo ainda não cobrado</span>
          <strong className="mt-1 block text-lg text-ink">{formatMoney(total)}</strong>
        </article>
        <article className="rounded-xl border border-line bg-[#fff7eb] p-4">
          <span className="block text-xs text-muted">Quantidade de serviços</span>
          <strong className="mt-1 block text-lg text-ink">{count}</strong>
        </article>
      </div>
      <section className="min-w-0 rounded-2xl border border-line bg-surface p-4 sm:p-5">
        <h3 className="mb-3 text-sm font-semibold text-ink">Consumo atual</h3>
        <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4" onKeyDown={advanceFilterField}>
          <label className={FILTER_LABEL_CLASS}>De<input type="date" value={start} onChange={(e) => setStart(e.target.value)} className={FILTER_FIELD_CLASS} /></label>
          <label className={FILTER_LABEL_CLASS}>Até<input type="date" value={end} onChange={(e) => setEnd(e.target.value)} className={FILTER_FIELD_CLASS} /></label>
          <label className={FILTER_LABEL_CLASS}>Buscar<input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Placa ou serviço" className={FILTER_FIELD_CLASS} /></label>
          <label className={FILTER_LABEL_CLASS}>Status
            <select value={status} onChange={(e) => setStatus(e.target.value)} className={FILTER_FIELD_CLASS}>
              <option value="">Todos</option>
              <option value="A fazer">A fazer</option>
              <option value="Feito">Feito</option>
              <option value="Entregue">Entregue</option>
            </select>
          </label>
        </div>
        <ServiceTable groups={groups} emptyText="Nenhum serviço encontrado." />
      </section>
    </div>
  );
}
