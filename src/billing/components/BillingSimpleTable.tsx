import { money } from "@/lib/format";
import type { Billing } from "@/types/global";

// Mesma cor por situacao que as listas simples de lancamentos (.status-row-*).
function rowClass(item: Billing): string {
  const card = window.billingCardStatusClass(item);
  if (card === "billing-overdue-card") return "status-row-atrasado";
  if (card === "billing-paid") return "status-row-entregue";
  if (card === "billing-consolidated") return "status-row-cancelado";
  const status = window.billingCurrentStatus(item);
  if (status === "Parcial") return "status-row-feito";
  if (status === "Cancelada") return "status-row-cancelado";
  return "status-row-afazer";
}

// Lista compacta de cobrancas. Clicar na linha abre o relatorio (o atributo
// data-view-report ja e tratado pelo ouvinte generico do app.js).
export function BillingSimpleTable({ items }: { items: Billing[] }) {
  return (
    <div className="max-h-[640px] overflow-auto rounded-2xl border border-border bg-surface">
      <table className="w-full min-w-[640px] border-collapse text-sm">
        <thead>
          <tr className="sticky top-0 z-10 bg-surface-2 text-left text-xs font-semibold uppercase tracking-wide text-muted">
            <th className="px-4 py-3">Nº</th>
            <th className="px-4 py-3">Período</th>
            <th className="px-4 py-3">Cliente</th>
            <th className="px-4 py-3">Status</th>
            <th className="px-4 py-3">Total</th>
            <th className="px-4 py-3">Em aberto</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {items.map((item) => (
            <tr
              key={item.id}
              data-view-report={item.id}
              className={`cursor-pointer border-l-4 border-l-[var(--status-color)] hover:bg-[var(--brand-soft)] ${rowClass(item)}`}
            >
              <td className="whitespace-nowrap px-4 py-3 font-semibold text-ink">{item.billingNumber ? `#${item.billingNumber}` : "—"}</td>
              <td className="whitespace-nowrap px-4 py-3">
                {window.formatDate(item.startDate)} a {window.formatDate(item.endDate)}
              </td>
              <td className="px-4 py-3 text-ink">{window.clientById(item.clientId)?.name ?? ""}</td>
              <td className="whitespace-nowrap px-4 py-3">
                <span className="status-pill inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold">
                  {window.billingStatusLabel(item)}
                </span>
              </td>
              <td className="whitespace-nowrap px-4 py-3">{money.format(Number(item.amount) || 0)}</td>
              <td className="whitespace-nowrap px-4 py-3 font-semibold text-ink">{money.format(window.billingOpenAmount(item))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
