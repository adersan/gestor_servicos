/**
 * Ponte tipada do dialogo "Lancar servico" (React) com o app.js/supplier.js.
 * A gravacao e sempre a do app.js (saveServiceEntry/finishNewServiceEntry) - aqui
 * so leitura de estado e rotulos/buscas puras, iguais as do vanilla.
 */
import type { CatalogItem, Client, ServiceEntry, ServiceRequest, Supplier, SupplierEntry } from "@/types/global";

export interface SupplierService {
  id: string;
  supplierId: string;
  code?: string;
  name: string;
  cost: number;
  active?: boolean;
}

export interface ClientRequester {
  id: string;
  clientId: string;
  name: string;
  normalizedName: string;
  active?: boolean;
}

export interface EntryState {
  clients: Client[];
  catalog: CatalogItem[];
  services: ServiceEntry[];
  suppliers: Supplier[];
  supplierServices: SupplierService[];
  supplierEntries: SupplierEntry[];
  clientRequesters?: ClientRequester[];
  serviceRequests?: ServiceRequest[];
}

export interface AdditionalValue { id?: string; catalogId: string; amount: number; locked?: boolean }
export interface SupplierValue {
  id?: string;
  supplierId: string;
  supplierServiceId: string;
  amount: number;
  locked?: boolean;
  fromCatalog?: boolean;
}

export interface ImportRequest {
  id: string;
  clientId: string;
  catalogId?: string;
  requestedDate?: string;
  references?: string[];
  amount?: number;
  requestedBy?: string;
  notes?: string;
}

export interface SaveInput {
  clientId: string;
  catalogId: string;
  amount: string;
  date: string;
  status: string;
  requestedBy: string;
  references: string;
  pendingReferences: string[];
  entryId: string;
  sourceRequestId: string;
  hasAdditionalServices: boolean;
  additionalServices: AdditionalValue[];
  supplierSelection: SupplierValue[] | { error: string } | null;
  editSupplierSelections: SupplierValue[];
}

export type SaveResult =
  | { ok: false; error?: string; field?: string; kind?: string; cancelled?: boolean }
  | { ok: true; existingEntry?: ServiceEntry; persisted: Promise<void> };

interface Bridge {
  getAppState: () => unknown;
  clientById: (id: string) => Client | undefined;
  clientOptionLabel: (client?: Client | null) => string;
  catalogOptionLabel: (item?: CatalogItem | null) => string;
  catalogPriceForClient: (item?: CatalogItem | null, client?: Client | null) => number;
  uniqueClientMatch: (value: string) => Client | null;
  itemByExactLabel: <T extends { name: string; code?: string | number | null }>(items: T[], value: string, label: (item: T) => string) => T | undefined;
  searchableText: (...values: unknown[]) => string;
  matchesSearch: (search: string, ...values: unknown[]) => boolean;
  requestersForClient: (clientId: string) => ClientRequester[];
  addClientRequester: (clientId: string, name: string) => { ok: boolean; message?: string; name?: string };
  localDateKey: (date: Date) => string;
  showAppAlert: (message: string, opts?: { type?: "success" | "warning" | "error" | "info" }) => void;
  showAppConfirm: (message: string) => Promise<boolean>;
  saveState: () => void;
  saveServiceEntry: (input: SaveInput, opts: { onCommitted?: () => void }) => Promise<SaveResult>;
  finishNewServiceEntry: (result: SaveResult) => Promise<void>;
  importClientRequest: (requestId: string) => void;
  formatDate: (value: string) => string;
  catalogUsagePickerItems: (excludeId?: string) => PickerItem[];
}

export interface PickerItem { id: string; label: string }

export const app = window as unknown as Window & Bridge;

export function entryState(): EntryState {
  return app.getAppState() as unknown as EntryState;
}

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
export const formatMoney = (value: number) => money.format(Number(value || 0));

// --- Fornecedor: mesmas regras de supplier.js (rotulo, busca, fornecedor padrao) ---

export function defaultSupplier(): Supplier | undefined {
  const { suppliers } = entryState();
  return suppliers.find((item) => item.isDefault) || suppliers[0];
}

export function supplierOptionLabel(supplier?: Supplier | null): string {
  return supplier ? `${supplier.name}${supplier.isDefault ? " (padrão)" : ""}` : "";
}

export function supplierServiceOptionLabel(service?: SupplierService | null): string {
  if (!service) return "";
  const name = service.code ? `${service.code} - ${service.name}` : service.name;
  return `${name} · ${formatMoney(service.cost)}`;
}

export function findSupplier(value: string): Supplier | null {
  const { suppliers } = entryState();
  const exact = app.itemByExactLabel(suppliers, value, supplierOptionLabel);
  if (exact) return exact;
  const search = app.searchableText(value).trim();
  if (!search) return null;
  const matches = suppliers.filter((item) => app.searchableText(item.name).includes(search));
  return matches.length === 1 ? matches[0] : null;
}

export function findSupplierService(supplierId: string, value: string): SupplierService | null {
  const search = app.searchableText(value).trim();
  if (!search) return null;
  const services = entryState().supplierServices.filter((item) => item.supplierId === supplierId);
  const exact = services.find((item) =>
    app.searchableText(supplierServiceOptionLabel(item)) === search
    || app.searchableText(item.name) === search
    || app.searchableText(item.code || "") === search);
  if (exact) return exact;
  const partial = services.filter((item) => app.searchableText(supplierServiceOptionLabel(item)).includes(search));
  return partial.length === 1 ? partial[0] : null;
}

export function supplierById(id: string) {
  return entryState().suppliers.find((item) => item.id === id);
}

export function supplierServiceById(id: string) {
  return entryState().supplierServices.find((item) => item.id === id);
}

export function catalogById(id: string) {
  return entryState().catalog.find((item) => item.id === id);
}

// Servicos de fornecedor vinculados ao servico do catalogo (mesma regra de applyCatalogSupplierLinks):
// troca de servico tira so o que veio do vinculo anterior; o que foi adicionado a mao fica.
export function withCatalogSupplierLinks(current: SupplierValue[], supplierServiceIds: string[]): SupplierValue[] {
  const kept = current.filter((item) => !item.fromCatalog);
  supplierServiceIds.forEach((id) => {
    const service = supplierServiceById(id);
    if (!service || service.active === false || !supplierById(service.supplierId)) return;
    if (kept.some((item) => item.supplierServiceId === service.id)) return;
    kept.push({ supplierId: service.supplierId, supplierServiceId: service.id, amount: Number(service.cost || 0), fromCatalog: true });
  });
  return kept;
}
