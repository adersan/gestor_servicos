/**
 * Ponte tipada dos dialogos do admin em React com o app.js. A gravacao e sempre a do app.js
 * (savePayment etc.); aqui so leitura de estado e rotulos/buscas, iguais as do vanilla.
 */
import type { Client, ServiceEntry } from "@/types/global";

export interface PaymentRecord {
  id: string;
  clientId: string;
  billingId?: string | null;
  date: string;
  amount: number;
  method?: string;
  note?: string;
}

export interface BillingRecord {
  id: string;
  clientId: string;
  startDate: string;
  endDate: string;
}

export interface PaymentMethodRecord { id: string; name: string; type?: string; active?: boolean; details?: string; link?: string }
export interface PaymentMethodInput { methodId: string; type: string; name: string; details: string; link: string; active: boolean }
export interface PriceTableInput { originalName: string; name: string }

export interface BillingInput {
  clientId?: string;
  startDate: string;
  endDate: string;
  paymentMethodIds: string[];
  cardSurcharge: boolean;
  historyEnabled: boolean;
}

export type GenerateResult =
  | { ok: true }
  | { ok: false; error?: string; field?: string; cancelled?: boolean; failed?: boolean };

export interface GenerateOptions { onWorking?: () => void; onCommitted?: () => void }

export interface PaymentInput {
  paymentId: string;
  billingId: string;
  clientId: string;
  date: string;
  amount: string;
  method: string;
  note: string;
}

export type SaveResult = { ok: true } | { ok: false; error: string; field?: string };

export interface ClientInput {
  clientId: string;
  name: string;
  phone: string;
  document: string;
  email: string;
  contactName: string;
  zipCode: string;
  address: string;
  addressNumber: string;
  addressComplement: string;
  neighborhood: string;
  city: string;
  state: string;
  notes: string;
  priceGroup: string;
  billingFrequency: string;
}

export interface CatalogRecord {
  id: string;
  code?: string;
  name: string;
  prices: Record<string, number>;
  supplierServiceIds?: string[];
}

export interface SupplierRecord { id: string; name: string; isDefault?: boolean }
export interface SupplierServiceRecord { id: string; supplierId: string; code?: string; name: string; cost: number; active?: boolean }

export interface CatalogInput {
  catalogId: string;
  code: string;
  name: string;
  prices: Record<string, string>;
  supplierServiceIds: string[];
}

export interface SupplierEntryRecord {
  id: string;
  supplierId: string;
  supplierServiceId?: string;
  clientId?: string | null;
  clientServiceEntryId?: string | null;
  date: string;
  reference?: string;
  amount: number;
  status: string;
  notes?: string;
}

export interface SupplierEntryInput {
  id: string;
  supplierId: string;
  supplierServiceId: string;
  clientId: string;
  clientServiceEntryId: string;
  date: string;
  reference: string;
  amount: string;
  status: string;
  notes: string;
}

export interface SupplierFormRecord {
  id: string;
  name: string;
  phone?: string;
  whatsappDestination?: string;
  whatsappGroupName?: string;
  document?: string;
  notes?: string;
  isDefault?: boolean;
}

export interface SupplierInput {
  id: string;
  name: string;
  phone: string;
  whatsappDestination: string;
  whatsappGroupName: string;
  document: string;
  notes: string;
  isDefault: boolean;
}

export interface SupplierServiceInput { id: string; supplierId: string; code: string; name: string; cost: string }

export interface PayableInput { supplierId: string; startDate: string; endDate: string; generatePortalLink: boolean; showEntries: boolean }

export interface SupplierPayableRecord { id: string; supplierId: string; startDate: string; endDate: string }
export interface SupplierPaymentRecord {
  id: string;
  supplierId: string;
  payableId?: string | null;
  date: string;
  amount: number;
  method?: string;
  note?: string;
}
export interface SupplierBaixaInput { payableId: string; supplierId: string; date: string; amount: string; method: string; note: string }
export interface SupplierAdvancePaymentInput { paymentId: string; payableId: string; supplierId: string; date: string; amount: string; method: string; note: string }

export interface CancelServiceInput { entryId: string; reason: string; cancelComplementary: boolean; cancelSupplier: boolean }
export interface DeleteServiceInput { entryId: string; deleteComplementary: boolean; deleteSupplier: boolean }

export interface SupplierReportView {
  id: string;
  supplierName: string;
  document: string;
  phone: string;
  status: string;
  period: string;
  amount: number;
  paid: number;
  open: number;
  entryCount: number;
  preferences: Array<{ method: string; holder: string; amount: number; pixKey: string; note: string; updatedLabel: string }>;
  entries: Array<{ id: string; date: string; description: string; reference: string; status: string; amount: number; cancelled: boolean; note: string }>;
  payments: Array<{ id: string; date: string; method: string; note: string; amount: number }>;
  portal: { url: string; identifier: string; password: string; summaryOnly: boolean } | null;
}

export interface SupplierModuleBridge {
  supplierReportViewData: (payableId: string) => SupplierReportView | null;
  shareSupplierRequests: (supplierId: string, selectedIds: string[], includeGreeting: boolean) => Promise<void>;
  cancelSupplierEntry: (input: { entryId: string; reason: string }, opts: { onCommitted?: () => void }) => SaveResult;
  supplierCancelDescription: (entry: SupplierEntryRecord) => string;
  saveSupplierPayableBaixa: (input: SupplierBaixaInput, opts: { onCommitted?: () => void }) => SaveResult;
  saveSupplierAdvancePayment: (input: SupplierAdvancePaymentInput, opts: { onCommitted?: () => void }) => SaveResult;
  supplierBaixaPrefill: (payable: SupplierPayableRecord, mode: string) => { amount: string; method: string; note: string };
  supplierPaymentHintFor: (supplierId: string) => { payableId: string; text: string };
  payableOpen: (payable: SupplierPayableRecord) => number;
  generateSupplierPayable: (input: PayableInput, opts: { onCommitted?: () => void }) => Promise<SaveResult>;
  generateSupplierAccess: (input: { supplierId: string; startDate: string; endDate: string; validDays: string; canEdit: boolean; canMarkDone: boolean; canCancel: boolean; showLinkedNotes: boolean; showEntries: boolean }) => Promise<{ ok: true; url: string; text: string; identifier: string; password: string; supplierName: string } | { ok: false; error: string }>;
  shareSupplierAccessViaWhatsApp: (text: string) => void;
  saveSupplier: (input: SupplierInput, opts: { onCommitted?: () => void }) => SaveResult;
  saveSupplierService: (input: SupplierServiceInput, opts: { onCommitted?: () => void }) => SaveResult;
  saveSupplierEntry: (input: SupplierEntryInput, opts: { onCommitted?: () => void }) => Promise<SaveResult>;
  defaultSupplier: () => SupplierRecord | undefined;
  supplierOptionLabel: (supplier?: SupplierRecord | null) => string;
  supplierServiceOptionLabel: (service?: SupplierServiceRecord | null) => string;
  supplierServiceById: (id: string) => SupplierServiceRecord | undefined;
  deleteSupplierServices: (ids: string[]) => Promise<number>;
  openSupplierService: (item: SupplierServiceRecord | null, presetSupplierId?: string) => void;
  findSupplierByText: (value: string) => SupplierRecord | null;
  findSupplierServiceByText: (supplierId: string, value: string) => SupplierServiceRecord | null;
  supplierPaymentDetailData: (payment: SupplierPaymentRecord) => PaymentDetailData;
  deleteSupplierPaymentRecord: (paymentId: string, opts: { onCommitted?: () => void }) => Promise<boolean>;
  openSupplierAdvancePaymentForm: (payment: SupplierPaymentRecord) => void;
  pickerSuppliers: () => Array<{ id: string; label: string }>;
  pickerServicesForSupplier: (supplierId: string) => Array<{ id: string; label: string }>;
}

// Funcoes do supplier.js (window.supplierModule) usadas pelos dialogos de fornecedor em React.
export function supplierModule(): SupplierModuleBridge {
  return (window as unknown as { supplierModule: SupplierModuleBridge }).supplierModule;
}

interface AdminState {
  priceTables: string[];
  catalog: CatalogRecord[];
  suppliers: SupplierRecord[];
  supplierServices: SupplierServiceRecord[];
  supplierEntries: Array<SupplierEntryRecord & { payableId?: string | null }>;
  clients: Client[];
  paymentMethods: PaymentMethodRecord[];
}

export interface PaymentDetailData {
  eyebrow: string;
  name: string;
  amount: string;
  allocationState: string;
  rows: Array<{ label: string; value: string; pill?: boolean }>;
  editable: boolean;
}

interface Bridge {
  getAppState: () => unknown;
  clientById: (id: string) => Client | undefined;
  clientOptionLabel: (client?: Client | null) => string;
  uniqueClientMatch: (value: string) => Client | null;
  itemByExactLabel: <T extends { name: string; code?: string | number | null }>(items: T[], value: string, label: (item: T) => string) => T | undefined;
  matchesSearch: (search: string, ...values: unknown[]) => boolean;
  localDateKey: (date: Date) => string;
  formatDate: (value: string) => string;
  showAppAlert: (message: string, opts?: { type?: "success" | "warning" | "error" | "info" }) => void;
  savePayment: (input: PaymentInput, opts: { onCommitted?: () => void }) => SaveResult;
  paymentBillingHintFor: (clientId: string) => { billingId: string; text: string };
  paymentPresetBillingHint: (billing: BillingRecord) => string;
  billingOpenAmount: (billing: BillingRecord) => number;
  generateBilling: (input: BillingInput, opts: GenerateOptions) => Promise<GenerateResult>;
  generateBillingBatch: (input: BillingInput, opts: GenerateOptions) => Promise<GenerateResult>;
  currentOperationalWeek: () => { startDate: string; endDate: string };
  saveClient: (input: ClientInput, opts: { onCommitted?: () => void }) => SaveResult;
  formatCpfCnpjInput: (value: string) => string;
  generatePaymentLink: (input: { clientId: string; amount: string }) => Promise<{ ok: true; url: string } | { ok: false; error: string; kind: "warning" | "error"; field?: string }>;
  requestersForClient: (clientId: string) => Array<{ id: string; name: string }>;
  saveManagedRequester: (clientId: string, name: string) => boolean;
  renameManagedRequester: (id: string, name: string) => { ok: true } | { ok: false; error: string };
  deleteManagedRequester: (id: string) => { ok: true } | { ok: false; error: string };
  showAppConfirm: (message: string) => Promise<boolean>;
  paymentDetailData: (payment: PaymentRecord) => PaymentDetailData;
  deletePaymentRecord: (payment: PaymentRecord, opts: { onCommitted?: () => void }) => Promise<boolean>;
  openPaymentForm: (payment: PaymentRecord) => void;
  notificationPanelData: () => {
    receivedToday: number;
    openTotal: number;
    alerts: Array<{ key: string; type: string; title: string; detail: string }>;
    archived: Array<{ key: string; title: string; detail: string; archivedAt: string }>;
  };
  markAlertRead: (key: string) => void;
  deleteAlertMessage: (key: string) => void;
  openAlertTarget: (type: string) => void;
  generateTrackingLink: (input: { clientId: string; startDate: string; endDate: string; validDays: string; allowRequests: boolean; visibleServiceIds: string[] }) => Promise<{ ok: true; url: string; identifier: string; password: string } | { ok: false; error: string; kind: "warning" | "error"; field?: string }>;
  sharePaymentLinkViaWhatsApp: (clientId: string, url: string) => void;
  copyText: (value: string, label: string) => Promise<void>;
  cancelServiceOptions: (entry: ServiceEntry) => { description: string; hasComplementary: boolean; hasSupplier: boolean };
  deleteServiceOptions: (entry: ServiceEntry) => { description: string; hasComplementary: boolean; hasRemovableSupplier: boolean; hasLockedSupplier: boolean };
  cancelServiceEntry: (input: CancelServiceInput, opts: { onCommitted?: () => void }) => SaveResult;
  deleteServiceEntry: (input: DeleteServiceInput, opts: { onCommitted?: () => void }) => SaveResult;
  savePaymentMethod: (input: PaymentMethodInput, opts: { onCommitted?: () => void }) => SaveResult;
  savePriceTable: (input: PriceTableInput, opts: { onCommitted?: () => void }) => SaveResult;
  saveCatalogItem: (input: CatalogInput, opts: { onCommitted?: () => void }) => SaveResult;
  nextCatalogCode: () => string;
  searchableText: (...values: unknown[]) => string;
}

export const app = window as unknown as Window & Bridge;

export function adminState(): AdminState {
  return app.getAppState() as unknown as AdminState;
}

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
export const formatMoney = (value: number) => money.format(Number(value || 0));

// Mesma busca de cliente dos dialogos antigos: rotulo exato ou um unico nome que contenha o texto.
export function findClient(value: string): Client | null {
  const { clients } = adminState();
  return app.itemByExactLabel(clients, value, app.clientOptionLabel) || app.uniqueClientMatch(value) || null;
}

export function warnAmbiguousClient(value: string) {
  const search = value.trim();
  if (search && adminState().clients.filter((client) => app.matchesSearch(search, client.name)).length > 1) {
    app.showAppAlert("Vários clientes encontrados. Digite mais letras do nome.", { type: "warning" });
  }
}
