/**
 * Porte das funcoes puras de agrupamento/busca do fornecedor.js vanilla.
 */
import { formatMoney, normalizedText } from "@/fornecedor/format";
import type {
  SupplierEntryItem,
  SupplierPaymentItem,
  SupplierPaymentPreference,
  SupplierPayableItem,
  SupplierServiceCatalogItem
} from "@/fornecedor/types";

export function serviceOptionLabel(item: SupplierServiceCatalogItem | null | undefined): string {
  if (!item) return "";
  const name = item.code ? `${item.code} - ${item.name}` : item.name;
  return `${name} · ${formatMoney(item.default_cost)}`;
}

export function serviceMatch(
  services: SupplierServiceCatalogItem[],
  value: string
): SupplierServiceCatalogItem | null {
  const search = normalizedText(value).trim();
  if (!search) return null;
  const exact = services.find(
    (item) =>
      normalizedText(serviceOptionLabel(item)) === search ||
      normalizedText(item.name) === search ||
      normalizedText(item.code) === search
  );
  if (exact) return exact;
  const partial = services.filter((item) => normalizedText(serviceOptionLabel(item)).includes(search));
  return partial.length === 1 ? partial[0] : null;
}

const ENTRY_STATUS_ORDER: Record<string, number> = { "A fazer": 0, Feito: 1, Entregue: 2, Cancelado: 3 };

export function sortEntries(entries: SupplierEntryItem[]): SupplierEntryItem[] {
  return [...entries].sort((a, b) => {
    const statusDifference = (ENTRY_STATUS_ORDER[a.status] ?? 3) - (ENTRY_STATUS_ORDER[b.status] ?? 3);
    if (statusDifference) return statusDifference;
    const dateDifference = String(b.service_date || "").localeCompare(String(a.service_date || ""));
    if (dateDifference) return dateDifference;
    return String(b.updated_at || "").localeCompare(String(a.updated_at || ""));
  });
}

export function filterEntries(entries: SupplierEntryItem[], search: string): SupplierEntryItem[] {
  const normalizedSearch = normalizedText(search);
  return entries.filter((item) =>
    normalizedText([item.reference, item.service_name].join(" ")).includes(normalizedSearch)
  );
}

export function paidForPayable(payments: SupplierPaymentItem[], payableId: string): number {
  return payments
    .filter((item) => item.payable_id === payableId)
    .reduce((sum, item) => sum + Number(item.amount), 0);
}

export function openForPayable(payable: SupplierPayableItem, payments: SupplierPaymentItem[]): number {
  return Math.max(0, Number(payable.total_due) - paidForPayable(payments, payable.id));
}

export function supplierPreferencesOf(payable: SupplierPayableItem | null | undefined): SupplierPaymentPreference[] {
  if (!payable?.snapshot) return [];
  if (payable.snapshot.paymentPreferences) return payable.snapshot.paymentPreferences;
  if (payable.snapshot.paymentPreference) return [{ id: "legacy", ...payable.snapshot.paymentPreference }];
  return [];
}

export interface SupplyGroup {
  name: string;
  count: number;
  total: number;
}

export function groupSupplyByService(entries: SupplierEntryItem[]): SupplyGroup[] {
  const map = new Map<string, SupplyGroup>();
  entries
    .filter((item) => item.status !== "Cancelado")
    .forEach((item) => {
      const group = map.get(item.service_name) || { name: item.service_name, count: 0, total: 0 };
      group.count += 1;
      group.total += Number(item.amount);
      map.set(item.service_name, group);
    });
  return [...map.values()].sort((a, b) => b.total - a.total);
}

export interface ServiceUsage {
  name: string;
  count: number;
}

export function groupServiceUsage(entries: SupplierEntryItem[]): ServiceUsage[] {
  const map = new Map<string, ServiceUsage>();
  entries.forEach((item) => {
    const group = map.get(item.service_name) || { name: item.service_name, count: 0 };
    group.count += 1;
    map.set(item.service_name, group);
  });
  return [...map.values()].sort((a, b) => b.count - a.count).slice(0, 6);
}
