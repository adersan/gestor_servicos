/**
 * Pacote unico dos dialogos do admin migrados para React (um React so para todos, em vez de um
 * pacote por dialogo). Cada dialogo registra um window.openReact<Nome>, chamado pelo app.js quando
 * o React esta ligado; sem o pacote, o app.js abre o dialogo antigo.
 */
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

import type { BillingRecord, PaymentRecord } from "@/adminDialogs/bridge";
import type { Client } from "@/types/global";
import { BillingDialog, type BillingOpenArgs } from "@/adminDialogs/BillingDialog";
import { ClientDialog, type ClientOpenArgs } from "@/adminDialogs/ClientDialog";
import { PaymentDialog, type PaymentOpenArgs } from "@/adminDialogs/PaymentDialog";
import "@/index.css";

function AdminDialogsHost() {
  const [payment, setPayment] = useState<PaymentOpenArgs | null>(null);
  const [billing, setBilling] = useState<BillingOpenArgs | null>(null);
  const [client, setClient] = useState<ClientOpenArgs | null>(null);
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
    return () => { delete window.openReactPayment; delete window.openReactBilling; delete window.openReactClientForm; };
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
    mountReactAdminDialogs?: (root: HTMLElement) => void;
  }
}
