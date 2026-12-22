import { statusData } from "@/acompanhamento/format";

// Mesmas cores das listas simples do admin e do acompanhamento.
const STATUS_ROW_CLASS: Record<string, string> = {
  pending: "text-ink font-bold",
  done: "text-[var(--blue)]",
  delivered: "text-[var(--green)]",
  cancelled: "text-[#b36a12]"
};

export function statusRowClass(status: string): string {
  return STATUS_ROW_CLASS[statusData(status).className] || "";
}

// No banco "Feito" e gravado como "Pronto" (legado); o filtro da tela fala "Feito".
export function matchesStatusFilter(status: string, filter: string): boolean {
  if (!filter) return true;
  if (filter === "Feito") return status === "Pronto" || status === "Feito";
  return status === filter;
}

export function isCardPaymentMethod(method: { type?: string | null }): boolean {
  return String(method.type || "").toUpperCase().includes("CARTÃO");
}

export function pixKeyFrom(details: string): string {
  return details.includes(":") ? details.split(":").pop()!.trim() : details.trim();
}

export async function copyText(value: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(value);
  } catch {
    const field = document.createElement("textarea");
    field.value = value;
    document.body.appendChild(field);
    field.select();
    document.execCommand("copy");
    field.remove();
  }
}
