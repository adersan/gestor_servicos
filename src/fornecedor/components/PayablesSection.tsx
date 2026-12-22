import { formatDate, formatMoney } from "@/fornecedor/format";
import { openForPayable, paidForPayable, supplierPreferencesOf } from "@/fornecedor/grouping";
import type { SupplierPayableItem, SupplierPaymentItem } from "@/fornecedor/types";

export function PayablesSection({
  payables,
  payments
}: {
  payables: SupplierPayableItem[];
  payments: SupplierPaymentItem[];
}) {
  return (
    <section className="rounded-2xl border border-line bg-surface p-5">
      <span className="text-[11px] font-bold uppercase tracking-wide text-muted">Financeiro</span>
      <h3 className="mt-1 text-sm font-semibold text-ink">Pagamentos e fechamentos</h3>
      <div className="mt-4 grid gap-3">
        {payables.length ? (
          payables.map((item) => {
            const paid = paidForPayable(payments, item.id);
            const open = openForPayable(item, payments);
            const statusLabel = open <= 0.001 ? "Paga" : paid > 0 ? "Parcial" : item.status;
            const preferences = supplierPreferencesOf(item);
            const preferenceLabel = preferences
              .map((preference) => `${preference.method} · ${formatMoney(preference.amount)}`)
              .join(" + ");
            return (
              <div
                key={item.id}
                className="grid gap-2 rounded-xl border border-line bg-surface-2 p-4 sm:grid-cols-4 sm:items-center"
              >
                <div>
                  <strong className="block text-sm text-ink">
                    {formatDate(item.period_start)} a {formatDate(item.period_end)}
                  </strong>
                  <span className="text-xs text-muted">{statusLabel}</span>
                  {preferences.length > 0 && (
                    <small className="mt-1 block text-xs text-muted">Forma informada: {preferenceLabel}</small>
                  )}
                </div>
                <span className="text-xs text-muted">
                  Total <strong className="block text-sm text-ink">{formatMoney(item.total_due)}</strong>
                </span>
                <span className="text-xs text-muted">
                  Pago <strong className="block text-sm text-ink">{formatMoney(paid)}</strong>
                </span>
                <span className="text-xs text-muted">
                  Saldo <strong className="block text-sm text-ink">{formatMoney(open)}</strong>
                </span>
              </div>
            );
          })
        ) : (
          <p className="text-sm text-muted">Nenhum fechamento no período.</p>
        )}
      </div>
    </section>
  );
}
