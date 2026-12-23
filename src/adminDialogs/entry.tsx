/**
 * Pacote unico dos dialogos do admin migrados para React (um React so para todos, em vez de um
 * pacote por dialogo). Cada dialogo registra um window.openReact<Nome>, chamado pelo app.js quando
 * o React esta ligado; sem o pacote, o app.js abre o dialogo antigo.
 */
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

import type {
  BillingRecord, CatalogRecord, PaymentMethodRecord, PaymentRecord, SupplierEntryRecord, SupplierFormRecord, SupplierPayableRecord,
  SupplierPaymentRecord, SupplierServiceRecord
} from "@/adminDialogs/bridge";
import type { Client, ServiceEntry } from "@/types/global";
import { BillingDialog, type BillingOpenArgs } from "@/adminDialogs/BillingDialog";
import { CatalogDialog, type CatalogOpenArgs } from "@/adminDialogs/CatalogDialog";
import { ContinueEntryDialog, type ContinueEntryOpenArgs } from "@/adminDialogs/ContinueEntryDialog";
import { WhatsAppDialog, type WhatsAppOpenArgs } from "@/adminDialogs/WhatsAppDialog";
import { SupplierRequestShareDialog, type SupplierRequestShareOpenArgs, type SupplierRequestShareCard } from "@/adminDialogs/SupplierRequestShareDialog";
import { SupplierReportDialog, type SupplierReportOpenArgs } from "@/adminDialogs/SupplierReportDialog";
import { BillingReportDialog, type BillingReportOpenArgs } from "@/adminDialogs/BillingReportDialog";
import { ReferenceHistoryDialog, type ReferenceHistoryOpenArgs, type ReferenceHistoryData } from "@/adminDialogs/ReferenceHistoryDialog";
import { NotificationsDialog, type NotificationsOpenArgs } from "@/adminDialogs/NotificationsDialog";
import { PaymentDetailDialog, type PaymentDetailOpenArgs } from "@/adminDialogs/PaymentDetailDialog";
import { ClientDialog, type ClientOpenArgs } from "@/adminDialogs/ClientDialog";
import { PaymentDialog, type PaymentOpenArgs } from "@/adminDialogs/PaymentDialog";
import {
  CancelServiceDialog,
  DeleteServiceDialog,
  SupplierCancelDialog,
  type CancelServiceOpenArgs,
  type DeleteServiceOpenArgs,
  type SupplierCancelOpenArgs
} from "@/adminDialogs/ConfirmDialogs";
import { PaymentLinkDialog, type PaymentLinkOpenArgs } from "@/adminDialogs/PaymentLinkDialog";
import { PaymentMethodDialog, PriceTableDialog, type PaymentMethodOpenArgs, type PriceTableOpenArgs } from "@/adminDialogs/SmallFormDialogs";
import { RequestersDialog, type RequestersOpenArgs } from "@/adminDialogs/RequestersDialog";
import { SupplierServicesListDialog, type SupplierServicesListOpenArgs } from "@/adminDialogs/SupplierServicesListDialog";
import { SupplierAccessDialog, type SupplierAccessOpenArgs } from "@/adminDialogs/SupplierAccessDialog";
import { TrackingDialog, type TrackingOpenArgs } from "@/adminDialogs/TrackingDialog";
import { SupplierEntryDialog, type SupplierEntryOpenArgs } from "@/adminDialogs/SupplierEntryDialog";
import { SupplierPayableDialog, type SupplierPayableOpenArgs } from "@/adminDialogs/SupplierPayableDialog";
import {
  SupplierAdvancePaymentDialog,
  SupplierPaymentDialog,
  type SupplierAdvancePaymentOpenArgs,
  type SupplierPaymentOpenArgs
} from "@/adminDialogs/SupplierPaymentDialogs";
import {
  SupplierFormDialog,
  SupplierServiceFormDialog,
  type SupplierFormOpenArgs,
  type SupplierServiceFormOpenArgs
} from "@/adminDialogs/SupplierFormDialogs";
import "@/index.css";

function AdminDialogsHost() {
  const [payment, setPayment] = useState<PaymentOpenArgs | null>(null);
  const [billing, setBilling] = useState<BillingOpenArgs | null>(null);
  const [client, setClient] = useState<ClientOpenArgs | null>(null);
  const [catalog, setCatalog] = useState<CatalogOpenArgs | null>(null);
  const [supplierEntry, setSupplierEntry] = useState<SupplierEntryOpenArgs | null>(null);
  const [requesters, setRequesters] = useState<RequestersOpenArgs | null>(null);
  const [servicesList, setServicesList] = useState<SupplierServicesListOpenArgs | null>(null);
  const [supplierAccess, setSupplierAccess] = useState<SupplierAccessOpenArgs | null>(null);
  const [tracking, setTracking] = useState<TrackingOpenArgs | null>(null);
  const [paymentLink, setPaymentLink] = useState<PaymentLinkOpenArgs | null>(null);
  const [paymentDetail, setPaymentDetail] = useState<PaymentDetailOpenArgs | null>(null);
  const [notifications, setNotifications] = useState<NotificationsOpenArgs | null>(null);
  const [continueEntry, setContinueEntry] = useState<ContinueEntryOpenArgs | null>(null);
  const [whatsapp, setWhatsapp] = useState<WhatsAppOpenArgs | null>(null);
  const [requestShare, setRequestShare] = useState<SupplierRequestShareOpenArgs | null>(null);
  const [supplierReport, setSupplierReport] = useState<SupplierReportOpenArgs | null>(null);
  const [billingReport, setBillingReport] = useState<BillingReportOpenArgs | null>(null);
  const [referenceHistory, setReferenceHistory] = useState<ReferenceHistoryOpenArgs | null>(null);
  const [cancelService, setCancelService] = useState<CancelServiceOpenArgs | null>(null);
  const [deleteService, setDeleteService] = useState<DeleteServiceOpenArgs | null>(null);
  const [supplierCancel, setSupplierCancel] = useState<SupplierCancelOpenArgs | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodOpenArgs | null>(null);
  const [priceTable, setPriceTable] = useState<PriceTableOpenArgs | null>(null);
  const [supplierPayment, setSupplierPayment] = useState<SupplierPaymentOpenArgs | null>(null);
  const [supplierAdvance, setSupplierAdvance] = useState<SupplierAdvancePaymentOpenArgs | null>(null);
  const [supplierPayable, setSupplierPayable] = useState<SupplierPayableOpenArgs | null>(null);
  const [supplierForm, setSupplierForm] = useState<SupplierFormOpenArgs | null>(null);
  const [supplierServiceForm, setSupplierServiceForm] = useState<SupplierServiceFormOpenArgs | null>(null);
  useEffect(() => {
    // Chamado por openPaymentForm (app.js).
    window.openReactPayment = (item = null, billing = null, mode = "partial") => {
      setPayment({ key: Date.now(), item: item || null, billing: billing || null, mode: mode || "partial" });
    };
    // Chamado pelos botoes "Gerar cobranca"/"Gerar todas" (data-dialog, app.js).
    window.openReactBilling = (batch = false) => {
      setBilling({ key: Date.now(), batch: Boolean(batch) });
    };
    // Chamado por openClientForm (app.js): "Novo cliente" e "Editar" do cadastro.
    window.openReactClientForm = (item = null) => {
      setClient({ key: Date.now(), client: item || null });
    };
    // Chamado por openCatalogForm (app.js): "Novo servico" e "Editar" do catalogo.
    window.openReactCatalogForm = (item = null) => {
      setCatalog({ key: Date.now(), item: item || null });
    };
    // Chamado por openSupplierEntry (supplier.js): "Lancamento direto" e "Editar" do fornecedor.
    window.openReactSupplierEntry = (item = null) => {
      setSupplierEntry({ key: Date.now(), item: item || null });
    };
    // Chamados por openSupplier/openSupplierService (supplier.js).
    window.openReactSupplierForm = (item = null) => {
      setSupplierForm({ key: Date.now(), item: item || null });
    };
    window.openReactSupplierServiceForm = (item = null, presetSupplierId = "") => {
      setSupplierServiceForm({ key: Date.now(), item: item || null, presetSupplierId: presetSupplierId || "" });
    };
    // Chamado por openPayable (supplier.js): "Gerar conta a pagar".
    window.openReactSupplierPayable = () => {
      setSupplierPayable({ key: Date.now() });
    };
    // Chamados pela baixa de uma conta (data-pay-supplier) e por "Registrar pagamento" do fornecedor.
    window.openReactSupplierPayment = (payable, mode = "partial") => {
      setSupplierPayment({ key: Date.now(), payable, mode });
    };
    window.openReactSupplierAdvancePayment = (item = null) => {
      setSupplierAdvance({ key: Date.now(), item: item || null });
    };
    // Chamados por openPaymentMethodForm/openPriceTableForm (app.js).
    window.openReactPaymentMethod = (item = null) => {
      setPaymentMethod({ key: Date.now(), item: item || null });
    };
    window.openReactPriceTable = (originalName = "") => {
      setPriceTable({ key: Date.now(), originalName: originalName || "" });
    };
    // Chamados por openServiceCancellation/openServiceDeletion (app.js) e pelo cancelar do fornecedor (supplier.js).
    window.openReactCancelService = (entry) => {
      setCancelService({ key: Date.now(), entry });
    };
    window.openReactDeleteService = (entry) => {
      setDeleteService({ key: Date.now(), entry });
    };
    window.openReactSupplierCancel = (entry) => {
      setSupplierCancel({ key: Date.now(), entry });
    };
    // Chamado por openPaymentDetail (app.js) e openSupplierPaymentDetail (supplier.js).
    window.openReactPaymentDetail = (kind, payment) => {
      setPaymentDetail({ key: Date.now(), kind, payment } as PaymentDetailOpenArgs);
    };
    // Chamado pelo sino do topo (app.js): "Central de alertas".
    window.openReactNotifications = () => {
      setNotifications({ key: Date.now() });
    };
    // Chamado por askEntryContinuation (app.js): "Lançamento salvo - fazer outro?".
    window.openReactContinueEntry = (resolve) => {
      setContinueEntry({ key: Date.now(), resolve });
    };
    // Chamado por openPaymentLinkForm (app.js): "Gerar link de pagamento".
    window.openReactPaymentLink = () => {
      setPaymentLink({ key: Date.now() });
    };
    // Chamado por openTrackingForm (app.js): "Acompanhamento do cliente".
    window.openReactTracking = (clientId = "") => {
      setTracking({ key: Date.now(), clientId: clientId || "" });
    };
    // Chamado por openAccess (supplier.js): "Link do fornecedor".
    window.openReactSupplierAccess = () => {
      setSupplierAccess({ key: Date.now() });
    };
    // Chamado por openClientRequesterManager (app.js): "Solicitantes" do cliente.
    window.openReactRequesters = (clientId) => {
      setRequesters({ key: Date.now(), clientId });
    };
    // Chamado por openSupplierServicesList (supplier.js): lista "Serviços do fornecedor".
    window.openReactSupplierServicesList = (supplierId) => {
      setServicesList({ key: Date.now(), supplierId });
    };
    // Chamado por confirmHistoricalReferenceReuse (app.js): aviso de referência já utilizada.
    window.openReactReferenceHistory = (data, allowRemoveDuplicates, resolve) => {
      setReferenceHistory({ key: Date.now(), data, allowRemoveDuplicates, resolve });
    };
    // Chamado por openBillingReport (app.js): "Relatório de cobrança".
    window.openReactBillingReport = (billingId) => {
      setBillingReport({ key: Date.now(), billingId });
    };
    // Chamado por openSupplierReport (supplier.js): "Conta do fornecedor" (demonstrativo).
    window.openReactSupplierReport = (payableId) => {
      setSupplierReport({ key: Date.now(), payableId });
    };
    // Chamado por offerSupplierRequestShare (supplier.js): "Enviar serviços agora?".
    window.openReactSupplierRequestShare = (cards, resolve) => {
      setRequestShare({ key: Date.now(), cards, resolve });
    };
    // Chamado pelo botão "Conectar WhatsApp" de Configurações (app.js).
    window.openReactWhatsApp = () => {
      setWhatsapp({ key: Date.now() });
    };
    return () => {
      delete window.openReactWhatsApp;
      delete window.openReactSupplierRequestShare;
      delete window.openReactSupplierReport;
      delete window.openReactBillingReport;
      delete window.openReactReferenceHistory;
      delete window.openReactSupplierServicesList;
      delete window.openReactRequesters;
      delete window.openReactSupplierAccess;
      delete window.openReactTracking;
      delete window.openReactPaymentLink;
      delete window.openReactContinueEntry;
      delete window.openReactNotifications;
      delete window.openReactPaymentDetail;
      delete window.openReactCancelService; delete window.openReactDeleteService; delete window.openReactSupplierCancel;
      delete window.openReactPaymentMethod; delete window.openReactPriceTable;
      delete window.openReactSupplierPayment; delete window.openReactSupplierAdvancePayment;
      delete window.openReactSupplierPayable;
      delete window.openReactSupplierForm; delete window.openReactSupplierServiceForm;
      delete window.openReactPayment; delete window.openReactBilling;
      delete window.openReactClientForm; delete window.openReactCatalogForm;
      delete window.openReactSupplierEntry;
    };
  }, []);
  return (
    <>
      {payment && (
        <PaymentDialog
          key={payment.key}
          args={payment}
          onClosed={() => setPayment((current) => (current?.key === payment.key ? null : current))}
        />
      )}
      {client && (
        <ClientDialog
          key={client.key}
          args={client}
          onClosed={() => setClient((current) => (current?.key === client.key ? null : current))}
        />
      )}
      {catalog && (
        <CatalogDialog
          key={catalog.key}
          args={catalog}
          onClosed={() => setCatalog((current) => (current?.key === catalog.key ? null : current))}
        />
      )}
      {supplierEntry && (
        <SupplierEntryDialog
          key={supplierEntry.key}
          args={supplierEntry}
          onClosed={() => setSupplierEntry((current) => (current?.key === supplierEntry.key ? null : current))}
        />
      )}
      {requesters && (
        <RequestersDialog
          key={requesters.key}
          args={requesters}
          onClosed={() => setRequesters((current) => (current?.key === requesters.key ? null : current))}
        />
      )}
      {servicesList && (
        <SupplierServicesListDialog
          key={servicesList.key}
          args={servicesList}
          onClosed={() => setServicesList((current) => (current?.key === servicesList.key ? null : current))}
        />
      )}
      {supplierAccess && (
        <SupplierAccessDialog
          key={supplierAccess.key}
          args={supplierAccess}
          onClosed={() => setSupplierAccess((current) => (current?.key === supplierAccess.key ? null : current))}
        />
      )}
      {tracking && (
        <TrackingDialog
          key={tracking.key}
          args={tracking}
          onClosed={() => setTracking((current) => (current?.key === tracking.key ? null : current))}
        />
      )}
      {paymentDetail && (
        <PaymentDetailDialog
          key={paymentDetail.key}
          args={paymentDetail}
          onClosed={() => setPaymentDetail((current) => (current?.key === paymentDetail.key ? null : current))}
        />
      )}
      {notifications && (
        <NotificationsDialog
          key={notifications.key}
          args={notifications}
          onClosed={() => setNotifications((current) => (current?.key === notifications.key ? null : current))}
        />
      )}
      {whatsapp && (
        <WhatsAppDialog
          key={whatsapp.key}
          args={whatsapp}
          onClosed={() => setWhatsapp((current) => (current?.key === whatsapp.key ? null : current))}
        />
      )}
      {requestShare && (
        <SupplierRequestShareDialog
          key={requestShare.key}
          args={requestShare}
          onClosed={() => setRequestShare((current) => (current?.key === requestShare.key ? null : current))}
        />
      )}
      {supplierReport && (
        <SupplierReportDialog
          key={supplierReport.key}
          args={supplierReport}
          onClosed={() => setSupplierReport((current) => (current?.key === supplierReport.key ? null : current))}
        />
      )}
      {billingReport && (
        <BillingReportDialog
          key={billingReport.key}
          args={billingReport}
          onClosed={() => setBillingReport((current) => (current?.key === billingReport.key ? null : current))}
        />
      )}
      {referenceHistory && (
        <ReferenceHistoryDialog
          key={referenceHistory.key}
          args={referenceHistory}
          onClosed={() => setReferenceHistory((current) => (current?.key === referenceHistory.key ? null : current))}
        />
      )}
      {continueEntry && (
        <ContinueEntryDialog
          key={continueEntry.key}
          args={continueEntry}
          onClosed={() => setContinueEntry((current) => (current?.key === continueEntry.key ? null : current))}
        />
      )}
      {paymentLink && (
        <PaymentLinkDialog
          key={paymentLink.key}
          args={paymentLink}
          onClosed={() => setPaymentLink((current) => (current?.key === paymentLink.key ? null : current))}
        />
      )}
      {cancelService && (
        <CancelServiceDialog
          key={cancelService.key}
          args={cancelService}
          onClosed={() => setCancelService((current) => (current?.key === cancelService.key ? null : current))}
        />
      )}
      {deleteService && (
        <DeleteServiceDialog
          key={deleteService.key}
          args={deleteService}
          onClosed={() => setDeleteService((current) => (current?.key === deleteService.key ? null : current))}
        />
      )}
      {supplierCancel && (
        <SupplierCancelDialog
          key={supplierCancel.key}
          args={supplierCancel}
          onClosed={() => setSupplierCancel((current) => (current?.key === supplierCancel.key ? null : current))}
        />
      )}
      {paymentMethod && (
        <PaymentMethodDialog
          key={paymentMethod.key}
          args={paymentMethod}
          onClosed={() => setPaymentMethod((current) => (current?.key === paymentMethod.key ? null : current))}
        />
      )}
      {priceTable && (
        <PriceTableDialog
          key={priceTable.key}
          args={priceTable}
          onClosed={() => setPriceTable((current) => (current?.key === priceTable.key ? null : current))}
        />
      )}
      {supplierPayment && (
        <SupplierPaymentDialog
          key={supplierPayment.key}
          args={supplierPayment}
          onClosed={() => setSupplierPayment((current) => (current?.key === supplierPayment.key ? null : current))}
        />
      )}
      {supplierAdvance && (
        <SupplierAdvancePaymentDialog
          key={supplierAdvance.key}
          args={supplierAdvance}
          onClosed={() => setSupplierAdvance((current) => (current?.key === supplierAdvance.key ? null : current))}
        />
      )}
      {supplierPayable && (
        <SupplierPayableDialog
          key={supplierPayable.key}
          args={supplierPayable}
          onClosed={() => setSupplierPayable((current) => (current?.key === supplierPayable.key ? null : current))}
        />
      )}
      {supplierForm && (
        <SupplierFormDialog
          key={supplierForm.key}
          args={supplierForm}
          onClosed={() => setSupplierForm((current) => (current?.key === supplierForm.key ? null : current))}
        />
      )}
      {supplierServiceForm && (
        <SupplierServiceFormDialog
          key={supplierServiceForm.key}
          args={supplierServiceForm}
          onClosed={() => setSupplierServiceForm((current) => (current?.key === supplierServiceForm.key ? null : current))}
        />
      )}
      {billing && (
        <BillingDialog
          key={billing.key}
          args={billing}
          onClosed={() => setBilling((current) => (current?.key === billing.key ? null : current))}
        />
      )}
    </>
  );
}

window.mountReactAdminDialogs = (root: HTMLElement) => {
  createRoot(root).render(<AdminDialogsHost />);
};

declare global {
  interface Window {
    openReactPayment?: (item?: PaymentRecord | null, billing?: BillingRecord | null, mode?: string) => void;
    openReactBilling?: (batch?: boolean) => void;
    openReactClientForm?: (client?: Client | null) => void;
    openReactCatalogForm?: (item?: CatalogRecord | null) => void;
    openReactSupplierEntry?: (item?: SupplierEntryRecord | null) => void;
    openReactSupplierPayable?: () => void;
    openReactPaymentLink?: () => void;
    openReactPaymentDetail?: (kind: "client" | "supplier", payment: PaymentRecord | SupplierPaymentRecord) => void;
    openReactNotifications?: () => void;
    openReactContinueEntry?: (resolve: (choice: string) => void) => void;
    openReactWhatsApp?: () => void;
    openReactSupplierRequestShare?: (cards: SupplierRequestShareCard[], resolve: () => void) => void;
    openReactSupplierReport?: (payableId: string) => void;
    openReactBillingReport?: (billingId: string) => void;
    openReactReferenceHistory?: (data: ReferenceHistoryData, allowRemoveDuplicates: boolean, resolve: (action: string) => void) => void;
    openReactRequesters?: (clientId: string) => void;
    openReactSupplierServicesList?: (supplierId: string) => void;
    openReactSupplierAccess?: () => void;
    openReactTracking?: (clientId?: string) => void;
    openReactCancelService?: (entry: ServiceEntry) => void;
    openReactDeleteService?: (entry: ServiceEntry) => void;
    openReactSupplierCancel?: (entry: SupplierEntryRecord) => void;
    openReactPaymentMethod?: (item?: PaymentMethodRecord | null) => void;
    openReactPriceTable?: (originalName?: string) => void;
    openReactSupplierPayment?: (payable: SupplierPayableRecord, mode?: string) => void;
    openReactSupplierAdvancePayment?: (item?: SupplierPaymentRecord | null) => void;
    openReactSupplierForm?: (item?: SupplierFormRecord | null) => void;
    openReactSupplierServiceForm?: (item?: SupplierServiceRecord | null, presetSupplierId?: string) => void;
    mountReactAdminDialogs?: (root: HTMLElement) => void;
  }
}
