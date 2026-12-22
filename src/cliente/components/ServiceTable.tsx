import { StatusBadge } from "@/acompanhamento/components/ServiceGroupList";
import { formatDate, formatMoney, requesterName } from "@/acompanhamento/format";
import { originCancelledNote, type ServiceGroup } from "@/acompanhamento/grouping";
import { statusRowClass } from "@/cliente/format";
import type { ClientServiceItem } from "@/cliente/types";

const COMPLEMENT_LABEL = "Complementar vinculado ao serviço original";

export function ServiceTable({
  groups,
  emptyText
}: {
  groups: ServiceGroup<ClientServiceItem>[];
  emptyText: string;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full sm:min-w-[560px] border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-line text-xs text-muted">
            <th className="px-2 py-2 font-semibold">Data</th>
            <th className="py-2 pr-2 font-semibold">Serviço</th>
            <th className="py-2 pr-2 font-semibold">Referência</th>
            <th className="py-2 pr-2 font-semibold max-sm:hidden">Solicitante</th>
            <th className="py-2 pr-2 font-semibold max-sm:hidden">Status</th>
            <th className="px-2 py-2 text-right font-semibold">Valor</th>
          </tr>
        </thead>
        <tbody>
          {!groups.length ? (
            <tr>
              <td colSpan={6} className="px-2 py-3 text-xs text-muted">{emptyText}</td>
            </tr>
          ) : (
            groups.map(({ primary: item, secondaries }) => {
              const note = secondaries.length ? "" : originCancelledNote(item);
              const total = [item, ...secondaries].reduce((sum, service) => sum + Number(service.amount), 0);
              return (
                <tr key={item.id} className={`border-b border-line last:border-0 ${statusRowClass(item.status)}`}>
                  <td className="px-2 py-2 align-top text-xs">
                    <span className="max-sm:hidden">{formatDate(item.service_date)}</span>
                    <span className="sm:hidden">{formatDate(item.service_date).slice(0, 5)}</span>
                  </td>
                  <td className="py-2 pr-2 align-top text-xs">
                    {item.service_name}
                    {secondaries.length > 0 && (
                      <div className="mt-0.5 grid gap-0.5 font-normal text-muted">
                        {secondaries.map((secondary) => (
                          <span key={secondary.id}>
                            {secondary.service_name} · {formatMoney(secondary.amount)}
                            {originCancelledNote(secondary, item) && (
                              <em className="ml-1 text-[var(--orange)]">{originCancelledNote(secondary, item)}</em>
                            )}
                          </span>
                        ))}
                      </div>
                    )}
                    {note && <em className="mt-0.5 block font-normal text-[var(--orange)]">{note}</em>}
                    <span className="mt-0.5 block font-normal text-muted sm:hidden">Solicitante: {requesterName(item)}</span>
                    <span className="mt-1 block sm:hidden"><StatusBadge status={item.status} /></span>
                    {(secondaries.length > 0 || item.is_secondary) && (
                      <span className="mt-0.5 block font-normal text-muted">{COMPLEMENT_LABEL}</span>
                    )}
                  </td>
                  <td className="py-2 pr-2 align-top text-xs">{item.reference || "Sem referência"}</td>
                  <td className="py-2 pr-2 align-top text-xs max-sm:hidden">{requesterName(item)}</td>
                  <td className="py-2 pr-2 align-top max-sm:hidden">
                    <StatusBadge status={item.status} />
                  </td>
                  <td className="px-2 py-2 text-right align-top text-xs font-semibold">{formatMoney(total)}</td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}
