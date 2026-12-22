/**
 * Equivalentes das funcoes de formatacao do fornecedor.js vanilla.
 */

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export const SIMPLE_STATUS_INITIALS: Record<string, string> = {
  "A fazer": "AF",
  Feito: "F",
  Entregue: "E",
  Cancelado: "C"
};

export function formatDate(value?: string | null): string {
  return value ? value.split("-").reverse().join("/") : "";
}

export function formatMoney(value: number | string | null | undefined): string {
  return money.format(Number(value || 0));
}

export function amountText(value: number | string | null | undefined, includeFinancial: boolean): string {
  return includeFinancial === false ? "Valor sob consulta" : formatMoney(value);
}

export function normalizedText(value: string | null | undefined): string {
  return String(value || "")
    .normalize("NFD")
    .replace(new RegExp("[\\u0300-\\u036f]", "g"), "")
    .toLowerCase();
}

export interface StatusInfo {
  label: string;
  tone: "pending" | "done" | "delivered" | "cancelled";
}

export function statusInfo(status: string): StatusInfo {
  if (status === "Feito") return { label: "Feito", tone: "done" };
  if (status === "Entregue") return { label: "Entregue", tone: "delivered" };
  if (status === "Cancelado") return { label: "Cancelado", tone: "cancelled" };
  return { label: "A fazer", tone: "pending" };
}
