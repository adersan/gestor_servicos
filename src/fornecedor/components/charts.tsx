import type { CSSProperties } from "react";

import { groupServiceUsage } from "@/fornecedor/grouping";
import type { SupplierEntryItem } from "@/fornecedor/types";

export function StatusDonut({ pending, done, cancelled }: { pending: number; done: number; cancelled: number }) {
  const total = Math.max(1, pending + done + cancelled);
  const pendingEnd = (pending / total) * 100;
  const doneEnd = ((pending + done) / total) * 100;
  const style = {
    background: `conic-gradient(var(--orange) 0 ${pendingEnd}%, var(--green) ${pendingEnd}% ${doneEnd}%, var(--red) ${doneEnd}%)`
  } as CSSProperties;

  return (
    <div className="flex items-center gap-5">
      <div className="relative aspect-square w-[150px] rounded-full" style={style}>
        <div className="absolute inset-[27px] rounded-full bg-white" />
      </div>
      <div className="grid gap-2.5">
        <div className="flex items-center justify-between gap-2.5 text-xs text-ink">
          <span className="flex items-center">
            <i className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full bg-[var(--orange)]" />A fazer
          </span>
          <strong>{pending}</strong>
        </div>
        <div className="flex items-center justify-between gap-2.5 text-xs text-ink">
          <span className="flex items-center">
            <i className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full bg-[var(--green)]" />
            Feitos
          </span>
          <strong>{done}</strong>
        </div>
        <div className="flex items-center justify-between gap-2.5 text-xs text-ink">
          <span className="flex items-center">
            <i className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full bg-[var(--red)]" />
            Cancelados
          </span>
          <strong>{cancelled}</strong>
        </div>
      </div>
    </div>
  );
}

export function ServiceBarChart({ entries }: { entries: SupplierEntryItem[] }) {
  const grouped = groupServiceUsage(entries);
  if (!grouped.length) {
    return <p className="text-sm text-muted">Sem dados para o gráfico.</p>;
  }
  const max = Math.max(1, ...grouped.map((item) => item.count));

  return (
    <div className="grid gap-2">
      {grouped.map((item) => (
        <div key={item.name} className="grid grid-cols-[minmax(110px,1fr)_2fr_auto] items-center gap-2.5 text-xs text-ink">
          <span className="truncate text-muted">{item.name}</span>
          <div className="h-2.5 overflow-hidden rounded-full bg-[#edf1ef]">
            <div
              className="h-full rounded-full"
              style={{
                width: `${(item.count / max) * 100}%`,
                background: "linear-gradient(90deg, var(--blue), #62a8e7)"
              }}
            />
          </div>
          <strong>{item.count}</strong>
        </div>
      ))}
    </div>
  );
}
