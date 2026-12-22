/**
 * Pacote unico dos dialogos do admin migrados para React (um React so para todos, em vez de um
 * pacote por dialogo). Cada dialogo registra um window.openReact<Nome>, chamado pelo app.js quando
 * o React esta ligado; sem o pacote, o app.js abre o dialogo antigo.
 */
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

import type { BillingRecord, PaymentRecord } from "@/adminDialogs/bridge";
import { PaymentDialog, type PaymentOpenArgs } from "@/adminDialogs/PaymentDialog";
import "@/index.css";

function AdminDialogsHost() {
  const [payment, setPayment] = useState<PaymentOpenArgs | null>(null);
  useEffect(() => {
    // Chamado por openPaymentForm (app.js).
    window.openReactPayment = (item = null, billing = null, mode = "partial") => {
      setPayment({ key: Date.now(), item: item || null, billing: billing || null, mode: mode || "partial" });
    };
    return () => { delete window.openReactPayment; };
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
    </>
  );
}

window.mountReactAdminDialogs = (root: HTMLElement) => {
  createRoot(root).render(<AdminDialogsHost />);
};

declare global {
  interface Window {
    openReactPayment?: (item?: PaymentRecord | null, billing?: BillingRecord | null, mode?: string) => void;
    mountReactAdminDialogs?: (root: HTMLElement) => void;
  }
}
