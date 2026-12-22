import { useState } from "react";

import { formatDate, formatMoney } from "@/acompanhamento/format";
import { advanceFilterField, FILTER_FIELD_CLASS, FILTER_LABEL_CLASS } from "@/cliente/components/filterKeys";
import type { ClientBillingHistoryItem } from "@/cliente/types";

export function HistoryView({
  history,
  openingId,
  onOpen
}: {
  history: ClientBillingHistoryItem[];
  openingId: string | null;
  onOpen: (billingId: string) => void;
}) {
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [status, setStatus] = useState("");
  const items = history.filter((billing) =>
    (!start || billing.period_end >= start)
    && (!end || billing.period_start <= end)
    && (!status || billing.status === status));

  return (
    <section className="min-w-0 rounded-2xl border border-line bg-surface p-4 sm:p-5">
      <h3 className="mb-3 text-sm font-semibold text-ink">Histórico de cobranças</h3>
      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3" onKeyDown={advanceFilterField}>
        <label className={FILTER_LABEL_CLASS}>De<input type="date" value={start} onChange={(e) => setStart(e.target.value)} className={FILTER_FIELD_CLASS} /></label>
        <label className={FILTER_LABEL_CLASS}>Até<input type="date" value={end} onChange={(e) => setEnd(e.target.value)} className={FILTER_FIELD_CLASS} /></label>
        <label className={FILTER_LABEL_CLASS}>Status
          <select value={status} onChange={(e) => setStatus(e.target.value)} className={FILTER_FIELD_CLASS}>
            <option value="">Todos</option>
            {["Aberta", "Parcial", "Paga", "Consolidada"].map((option) => <option key={option} value={option}>{option}</option>)}
          </select>
        </label>
      </div>
      {!items.length ? (
        <p className="rounded-xl border border-dashed border-line p-4 text-center text-sm text-muted">Nenhuma cobrança anterior encontrada.</p>
      ) : (
        <div className="grid gap-2">
          {items.map((billing) => (
            <article key={billing.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface-2 p-3">
              <div>
                <span className="block text-xs font-semibold uppercase tracking-wide text-muted">
                  {formatDate(billing.period_start)} a {formatDate(billing.period_end)}
                </span>
                <strong className="mt-1 block text-base text-ink">{formatMoney(billing.total_due)}</strong>
                <span className="mt-1 inline-block rounded-full bg-surface px-2 py-0.5 text-xs text-muted">{billing.status}</span>
              </div>
              <button
                type="button"
                disabled={openingId !== null}
                onClick={() => onOpen(billing.id)}
                className="rounded-lg border border-line bg-white px-3 py-2 text-xs font-semibold text-ink hover:bg-brand-soft disabled:opacity-60"
              >
                {openingId === billing.id ? "Abrindo..." : "Ver cobrança"}
              </button>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
