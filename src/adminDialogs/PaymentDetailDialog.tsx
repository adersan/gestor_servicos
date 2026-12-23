/**
 * "Detalhes do pagamento" do cliente (#paymentDetailDialog) e do fornecedor
 * (#supplierPaymentDetailDialog) em React. Mesmas classes de CSS, mesmos dados (paymentDetailData /
 * supplierPaymentDetailData) e mesmas acoes (excluir, editar) do dialogo antigo.
 */
import { useEffect, useRef } from "react";

import { app, supplierModule, type PaymentRecord, type SupplierPaymentRecord } from "@/adminDialogs/bridge";

export type PaymentDetailOpenArgs =
  | { key: number; kind: "client"; payment: PaymentRecord }
  | { key: number; kind: "supplier"; payment: SupplierPaymentRecord };

export function PaymentDetailDialog({ args, onClosed }: { args: PaymentDetailOpenArgs; onClosed: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialogRef.current?.showModal(); }, []);

  const close = () => dialogRef.current?.close();
  const supplier = args.kind === "supplier";
  const data = supplier ? supplierModule().supplierPaymentDetailData(args.payment as SupplierPaymentRecord) : app.paymentDetailData(args.payment as PaymentRecord);

  async function remove() {
    if (supplier) await supplierModule().deleteSupplierPaymentRecord(args.payment.id, { onCommitted: close });
    else await app.deletePaymentRecord(args.payment as PaymentRecord, { onCommitted: close });
  }

  function edit() {
    close();
    if (supplier) supplierModule().openSupplierAdvancePaymentForm(args.payment as SupplierPaymentRecord);
    else app.openPaymentForm(args.payment as PaymentRecord);
  }

  return (
    <dialog ref={dialogRef} id={supplier ? "rdSupplierPaymentDetailDialog" : "rdPaymentDetailDialog"} onClose={onClosed}>
      <div className="payment-detail-content">
        <div className="dialog-heading">
          <h2>Detalhes do pagamento</h2>
          <button className="icon-button" type="button" aria-label="Fechar" onClick={close}>×</button>
        </div>
        <div className="payment-detail-scroll">
          <div>
            <div className="payment-detail-header">
              <div><span className="eyebrow">{data.eyebrow}</span><h3>{data.name}</h3></div>
              <strong className={`payment-detail-amount payment-detail-amount-${data.allocationState}`}>{data.amount}</strong>
            </div>
            <div className="payment-detail-summary">
              {data.rows.map((row) => (
                <div key={row.label} className="payment-detail-summary-row">
                  <span className="payment-detail-summary-row-label">{row.label}</span>
                  <strong>{row.pill ? <span className={`payment-status-pill payment-status-${data.allocationState}`}>{row.value}</span> : row.value}</strong>
                </div>
              ))}
            </div>
          </div>
          {!data.editable && (
            <p className="meta">{supplier ? "Pagamento vinculado a uma conta não pode ser editado." : "Pagamento vinculado a uma cobrança não pode ser editado."}</p>
          )}
        </div>
        <div className="dialog-actions">
          <button className="secondary" type="button" onClick={close}>Fechar</button>
          <button className="danger-button" type="button" onClick={remove}>Excluir</button>
          {data.editable && <button className="primary" type="button" onClick={edit}>Editar</button>}
        </div>
      </div>
    </dialog>
  );
}
