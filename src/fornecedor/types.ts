/**
 * Tipos fieis ao payload real devolvido pelas Netlify Functions do portal do
 * fornecedor (supplier-portal-data.mjs, supplier-portal-save.mjs). Nao
 * reaproveita SupplierEntry/SupplierPayable/SupplierPayment de
 * src/types/global.d.ts porque aqueles descrevem o estado ja normalizado do
 * admin (camelCase); aqui e o retorno bruto do Supabase (snake_case), e alguns
 * campos ficam ausentes quando a permissao showEntries e falsa.
 */

export type SupplierTier = "restricted" | "full" | "full-legacy";
export type SupplierLinkMode = "gated" | "legacy";
export type SupplierEntryStatus = "A fazer" | "Feito" | "Cancelado";

export interface SupplierServiceCatalogItem {
  id: string;
  code: string;
  name: string;
  default_cost: number;
}

export interface SupplierEntryItem {
  id?: string;
  supplier_service_id?: string;
  service_date?: string;
  service_name: string;
  reference?: string | null;
  amount: number;
  status: SupplierEntryStatus | string;
  source?: string;
  notes?: string | null;
  cancellation_reason?: string | null;
  cancellation_original_amount?: number | null;
  last_changed_by?: string | null;
  updated_at?: string;
}

export interface SupplierPaymentPreference {
  id: string;
  method: "PIX" | "Transferência" | "Dinheiro" | "Outro" | string;
  pixKey?: string;
  holder?: string;
  amount: number;
  note?: string;
  updatedAt?: string;
  source?: string;
}

export interface SupplierPayableItem {
  id: string;
  period_start: string;
  period_end: string;
  total_due: number;
  status: "Aberta" | "Parcial" | "Paga" | "Cancelada" | string;
  snapshot?: {
    paymentPreferences?: SupplierPaymentPreference[];
    paymentPreference?: { method: string; amount: number; pixKey?: string; holder?: string; note?: string };
  } | null;
}

export interface SupplierPaymentItem {
  id: string;
  payable_id: string;
  payment_date: string;
  amount: number;
  method?: string | null;
  notes?: string | null;
}

export interface SupplierPermissions {
  canEdit: boolean;
  canMarkDone: boolean;
  canCancel: boolean;
  showLinkedNotes: boolean;
  showEntries: boolean;
}

export interface SupplierPeriod {
  startDate: string;
  endDate: string;
}

export interface SupplierApiResponse {
  supplier: { id: string; name: string };
  services: SupplierServiceCatalogItem[];
  entries: SupplierEntryItem[];
  payables: SupplierPayableItem[];
  payments: SupplierPaymentItem[];
  period: SupplierPeriod;
  weekOffset: number;
  canGoBack: boolean;
  canGoForward: boolean;
  permissions: SupplierPermissions;
  linkMode: SupplierLinkMode;
  tier: SupplierTier;
  includeFinancial: boolean;
  expiresAt: string;
}

export interface SupplierCredentials {
  identifier?: string;
  password?: string;
}

export interface SupplierSaveEntryPayload {
  entryId?: string;
  serviceId: string;
  date: string;
  reference: string;
  amount: string;
  status: string;
  notes: string;
}

export interface SupplierPaymentPreferencePayload {
  payableId: string;
  method: string;
  pixKey?: string;
  holder?: string;
  amount: string;
  note?: string;
}

export type SupplierEntryDisplayMode = "simple" | "full";
