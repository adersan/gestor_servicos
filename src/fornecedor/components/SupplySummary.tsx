import { amountText } from "@/fornecedor/format";
import { groupSupplyByService } from "@/fornecedor/grouping";
import type { SupplierEntryItem } from "@/fornecedor/types";

export function SupplySummary({ entries }: { entries: SupplierEntryItem[] }) {
  const grouped = groupSupplyByService(entries);
  const total = grouped.reduce((sum, item) => sum + item.total, 0);

  return (
    <section className="rounded-2xl border border-line bg-surface p-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wide text-muted">Resumo final</span>
          <h3 className="mt-1 text-sm font-semibold text-ink">Resumo dos fornecimentos</h3>
        </div>
        <strong className="text-lg text-ink">{amountText(total, true)}</strong>
      </div>
      <div className="mt-4 grid gap-2">
        {grouped.length ? (
          grouped.map((item) => (
            <div
              key={item.name}
              className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-2 px-4 py-2.5 text-sm"
            >
              <strong className="text-ink">{item.name}</strong>
              <span className="text-muted">{item.count} serviço(s)</span>
              <strong className="text-ink">{amountText(item.total, true)}</strong>
            </div>
          ))
        ) : (
          <p className="text-sm text-muted">Nenhum fornecimento no período.</p>
        )}
      </div>
    </section>
  );
}
