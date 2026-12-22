import type { KeyboardEvent } from "react";

// Barra de filtro ao vivo: Enter vai pro proximo campo; no ultimo so fica.
export function advanceFilterField(event: KeyboardEvent<HTMLElement>): void {
  if (event.key !== "Enter" || event.shiftKey) return;
  const target = event.target as HTMLElement;
  if (!target.matches("input, select")) return;
  event.preventDefault();
  const fields = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("input, select"))
    .filter((field) => !(field as HTMLInputElement).disabled && field.offsetParent !== null);
  fields[fields.indexOf(target) + 1]?.focus();
}

export const FILTER_FIELD_CLASS = "w-full rounded-lg border border-line bg-white px-2 py-2 text-sm text-ink";
export const FILTER_LABEL_CLASS = "grid gap-1 text-xs font-semibold text-muted";
