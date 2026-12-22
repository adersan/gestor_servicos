import { amountText } from "@/fornecedor/format";

interface SummaryCardsProps {
  activeCount: number;
  pendingCount: number;
  doneCount: number;
  cancelledCount: number;
  totalAmount: number;
  includeFinancial: boolean;
}

export function SummaryCards({
  activeCount,
  pendingCount,
  doneCount,
  cancelledCount,
  totalAmount,
  includeFinancial
}: SummaryCardsProps) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
      <article className="rounded-xl border border-line bg-brand-soft p-4">
        <span className="block text-xs text-muted">Serviços</span>
        <strong className="mt-1 block text-xl text-ink">{activeCount}</strong>
      </article>
      <article className="rounded-xl border border-line bg-[#fff2df] p-4">
        <span className="block text-xs text-muted">A fazer</span>
        <strong className="mt-1 block text-xl text-ink">{pendingCount}</strong>
      </article>
      <article className="rounded-xl border border-line bg-[#eaf7ef] p-4">
        <span className="block text-xs text-muted">Feitos</span>
        <strong className="mt-1 block text-xl text-ink">{doneCount}</strong>
      </article>
      <article className="rounded-xl border border-line bg-[#fdecea] p-4">
        <span className="block text-xs text-muted">Cancelados</span>
        <strong className="mt-1 block text-xl text-ink">{cancelledCount}</strong>
      </article>
      <article className="rounded-xl border border-line bg-surface-2 p-4">
        <span className="block text-xs text-muted">Total lançado</span>
        <strong className="mt-1 block text-xl text-ink">{amountText(totalAmount, includeFinancial)}</strong>
      </article>
    </div>
  );
}
