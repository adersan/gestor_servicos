/**
 * Formato bruto (snake_case) devolvido por netlify/functions/client-statement.mjs.
 * Os itens de servico/pagamento/forma de pagamento tem o mesmo formato dos do
 * acompanhamento, entao reaproveita aqueles tipos.
 */
import type {
  TrackingBillingServiceItem,
  TrackingPayment,
  TrackingPaymentMethod
} from "@/acompanhamento/types";

export type ClientServiceItem = TrackingBillingServiceItem;
export type ClientPayment = TrackingPayment;
export type ClientPaymentMethod = TrackingPaymentMethod;

export interface ClientBilling {
  id: string;
  client_id: string;
  period_start: string;
  period_end: string;
  status: "Aberta" | "Parcial" | "Paga" | "Cancelada" | "Consolidada" | string;
  previous_balance: number;
  services_total: number;
  total_due: number;
  open_amount: number;
  created_at: string;
  snapshot?: { rolledIntoBillingId?: string; cardSurchargePercent?: number } | null;
}

export interface ClientBillingHistoryItem {
  id: string;
  period_start: string;
  period_end: string;
  total_due: number;
  status: string;
  created_at: string;
}

export interface ClientStatement {
  client: { id: string; name: string; price_table_id: string | null };
  billing: ClientBilling;
  services: ClientServiceItem[];
  payments: ClientPayment[];
  paymentMethods: ClientPaymentMethod[];
  currentServices: ClientServiceItem[];
  historyEnabled: boolean;
  accessBillingId: string;
  billingHistory: ClientBillingHistoryItem[];
}

export type ClientView = "billing" | "current-services" | "history";

export type PaymentReturnStatus = "success" | "pending" | "failure";
