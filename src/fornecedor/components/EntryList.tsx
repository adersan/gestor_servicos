import { useRef, useState } from "react";

import { amountText, formatDate, SIMPLE_STATUS_INITIALS, statusInfo } from "@/fornecedor/format";
import { filterEntries, sortEntries } from "@/fornecedor/grouping";
import { getStoredEntryDisplayMode, setStoredEntryDisplayMode } from "@/fornecedor/storage";
import type { SupplierEntryItem } from "@/fornecedor/types";

const STATUS_BADGE_CLASS: Record<string, string> = {
  pending: "bg-[#fff2df] text-[var(--orange)]",
  done: "bg-[#e8f1fb] text-[var(--blue)]",
  delivered: "bg-[#eaf7ef] text-[var(--green)]",
  cancelled: "bg-[#fff2df] text-[#b36a12]"
};

// Mesmo padrao das listas simples do painel: A fazer preto em negrito, Feito azul,
// Entregue verde, Cancelado laranja. A zebra vem do fornecedor.css (tbody > tr par).
const STATUS_ROW_CLASS: Record<string, string> = {
  pending: "text-ink font-bold",
  done: "text-[var(--blue)]",
  delivered: "text-[var(--green)]",
  cancelled: "text-[#b36a12]"
};

function StatusBadge({ status }: { status: string }) {
  const info = statusInfo(status);
  return (
    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${STATUS_BADGE_CLASS[info.tone]}`}>
      {info.label}
    </span>
  );
}

interface EntryCardProps {
  item: SupplierEntryItem;
  canEdit: boolean;
  canMarkDone: boolean;
  canCancel: boolean;
  showLinkedNotes: boolean;
  includeFinancial: boolean;
  onEdit: (item: SupplierEntryItem) => void;
  onMarkDone: (item: SupplierEntryItem) => void;
  onCancel: (item: SupplierEntryItem) => void;
}

function EntryCard({
  item,
  canEdit,
  canMarkDone,
  canCancel,
  showLinkedNotes,
  includeFinancial,
  onEdit,
  onMarkDone,
  onCancel
}: EntryCardProps) {
  const canEditThis = canEdit && item.status !== "Cancelado";
  const canMarkDoneThis = canMarkDone && item.status === "A fazer";
  const canCancelThis = canCancel && item.status !== "Cancelado";
  const linkedNote = /^vinculado a\b/i.test(String(item.notes || "").trim());
  const showNote = Boolean(item.notes) && (!linkedNote || showLinkedNotes);

  return (
    <article className="flex items-start justify-between gap-4 rounded-xl border border-line bg-surface p-4">
      <time className="w-14 shrink-0 text-xs text-muted">{formatDate(item.service_date)}</time>
      <div className="min-w-0 flex-1">
        <h3 className="text-sm font-semibold text-ink">{item.service_name}</h3>
        <span className="mt-1 block text-xs text-ink">{item.reference || "Sem referência"}</span>
        {showNote && <span className="mt-1 block text-xs text-muted">{item.notes}</span>}
        {item.cancellation_reason && (
          <span className="mt-1 block text-xs text-muted">
            <strong>Motivo:</strong> {item.cancellation_reason}
          </span>
        )}
        {item.last_changed_by === "Fornecedor" && (
          <span className="mt-1 inline-block rounded-full bg-surface-2 px-2 py-0.5 text-[10px] font-semibold text-muted">
            Alterado pelo fornecedor
          </span>
        )}
      </div>
      <div className="shrink-0 text-right">
        <strong className="block text-sm text-ink">{amountText(item.amount, includeFinancial)}</strong>
        <span className="mt-1 inline-block">
          <StatusBadge status={item.status} />
        </span>
        <div className="mt-2 flex flex-wrap justify-end gap-1.5">
          {canMarkDoneThis && (
            <button
              type="button"
              onClick={() => onMarkDone(item)}
              className="rounded-lg border border-[var(--green)] px-2.5 py-1 text-xs font-semibold text-[var(--green)] hover:bg-[#eaf7ef]"
            >
              Marcar como feito
            </button>
          )}
          {canEditThis && (
            <button
              type="button"
              onClick={() => onEdit(item)}
              className="rounded-lg border border-line px-2.5 py-1 text-xs font-semibold text-ink hover:bg-brand-soft"
            >
              Editar
            </button>
          )}
          {canCancelThis && (
            <button
              type="button"
              onClick={() => onCancel(item)}
              className="rounded-lg border border-[var(--red)] px-2.5 py-1 text-xs font-semibold text-[var(--red)] hover:bg-[#fdecea]"
            >
              Cancelar
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

function EntrySimpleRow({
  item,
  includeFinancial,
  onOpen
}: {
  item: SupplierEntryItem;
  includeFinancial: boolean;
  onOpen: (item: SupplierEntryItem) => void;
}) {
  const statusInitial = SIMPLE_STATUS_INITIALS[item.status] || item.status;
  const rowColor = STATUS_ROW_CLASS[statusInfo(item.status).tone];

  return (
    <tr className={`cursor-pointer border-b border-line last:border-0 hover:bg-brand-soft ${rowColor}`} onClick={() => onOpen(item)}>
      <td className="px-2 py-2 text-xs">{formatDate(item.service_date)}</td>
      <td className="py-2 pr-2 text-xs">{item.reference || "Sem referência"}</td>
      <td className="max-w-[160px] truncate py-2 pr-2 text-xs">{item.service_name}</td>
      <td className="py-2 pr-2">
        <span className="max-sm:hidden">
          <StatusBadge status={item.status} />
        </span>
        <span className="text-xs sm:hidden">{statusInitial}</span>
      </td>
      <td className="py-2 pr-2 text-right text-xs">{amountText(item.amount, includeFinancial)}</td>
    </tr>
  );
}

interface EntryListProps {
  entries: SupplierEntryItem[];
  canEdit: boolean;
  canMarkDone: boolean;
  canCancel: boolean;
  showLinkedNotes: boolean;
  includeFinancial: boolean;
  onCreate: () => void;
  onEdit: (item: SupplierEntryItem) => void;
  onMarkDone: (item: SupplierEntryItem) => void;
  onCancel: (item: SupplierEntryItem) => void;
}

export function EntryList({
  entries,
  canEdit,
  canMarkDone,
  canCancel,
  showLinkedNotes,
  includeFinancial,
  onCreate,
  onEdit,
  onMarkDone,
  onCancel
}: EntryListProps) {
  const [search, setSearch] = useState("");
  const [displayMode, setDisplayMode] = useState<"simple" | "full">(getStoredEntryDisplayMode());
  const [quickViewItem, setQuickViewItem] = useState<SupplierEntryItem | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  const filtered = sortEntries(filterEntries(entries, search));

  function toggleDisplayMode() {
    const next = displayMode === "simple" ? "full" : "simple";
    setDisplayMode(next);
    setStoredEntryDisplayMode(next);
  }

  function openQuickView(item: SupplierEntryItem) {
    setQuickViewItem(item);
    dialogRef.current?.showModal();
  }

  function closeQuickView() {
    dialogRef.current?.close();
    setQuickViewItem(null);
  }

  function withQuickViewClose<T>(handler: (item: T) => void) {
    return (item: T) => {
      closeQuickView();
      handler(item);
    };
  }

  const cardProps = { canEdit, canMarkDone, canCancel, showLinkedNotes, includeFinancial };

  return (
    <section className="rounded-2xl border border-line bg-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wide text-muted">Período autorizado</span>
          <h3 className="mt-1 text-sm font-semibold text-ink">Todos os serviços</h3>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            placeholder="Buscar placa ou serviço"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="min-w-[200px] rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
          />
          <button
            type="button"
            onClick={toggleDisplayMode}
            aria-pressed={displayMode === "simple"}
            className={
              displayMode === "simple"
                ? "rounded-xl bg-brand px-4 py-2 text-xs font-semibold text-white"
                : "rounded-xl border border-line bg-surface px-4 py-2 text-xs font-semibold text-ink hover:bg-brand-soft"
            }
          >
            {displayMode === "simple" ? "Exibir completo" : "Exibir simples"}
          </button>
          {canEdit && (
            <button
              type="button"
              onClick={onCreate}
              className="rounded-xl bg-brand px-4 py-2 text-xs font-semibold text-white"
            >
              Lançar serviço
            </button>
          )}
        </div>
      </div>

      <div className="mt-4">
        {!filtered.length ? (
          <p className="text-sm text-muted">Nenhum serviço encontrado.</p>
        ) : displayMode !== "simple" ? (
          <div className="grid gap-2">
            {filtered.map((item) => (
              <EntryCard key={item.id} item={item} onEdit={onEdit} onMarkDone={onMarkDone} onCancel={onCancel} {...cardProps} />
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-line text-xs text-muted">
                  <th className="px-2 py-2 font-semibold">Data</th>
                  <th className="py-2 pr-2 font-semibold">Referência</th>
                  <th className="py-2 pr-2 font-semibold">Serviço</th>
                  <th className="py-2 pr-2 font-semibold">Status</th>
                  <th className="py-2 pr-2 text-right font-semibold">Valor</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((item) => (
                  <EntrySimpleRow key={item.id} item={item} includeFinancial={includeFinancial} onOpen={openQuickView} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <dialog
        ref={dialogRef}
        onClose={() => setQuickViewItem(null)}
        className="rd-root m-auto w-[min(520px,92vw)] rounded-2xl border border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-black/40"
      >
        <div className="flex items-center justify-between border-b border-line p-5">
          <h2 className="text-lg font-semibold text-ink">Detalhes do serviço</h2>
          <button type="button" aria-label="Fechar" onClick={closeQuickView} className="text-xl text-muted hover:text-ink">
            ×
          </button>
        </div>
        <div className="grid gap-3 p-5">
          {quickViewItem && (
            <EntryCard
              item={quickViewItem}
              onEdit={withQuickViewClose(onEdit)}
              onMarkDone={withQuickViewClose(onMarkDone)}
              onCancel={withQuickViewClose(onCancel)}
              {...cardProps}
            />
          )}
          <button
            type="button"
            onClick={closeQuickView}
            className="w-full rounded-xl border border-line bg-surface px-4 py-2.5 text-sm font-semibold text-ink hover:bg-brand-soft"
          >
            Fechar
          </button>
        </div>
      </dialog>
    </section>
  );
}
