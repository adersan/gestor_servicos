/**
 * "Relatório de cobrança" (#reportDialog) em React. Mesmo conteúdo, mesmas classes de CSS e os
 * mesmos botões da janela antiga; os dados vêm de billingReportData (app.js), os mesmos que a
 * janela antiga desenha. Imprimir, WhatsApp e Compartilhar relatório continuam sendo tratados
 * pelos ouvintes delegados do app.js (atributos data-print-report / data-share-whatsapp /
 * data-share-report), então nenhuma regra de envio foi duplicada.
 */
import { useEffect, useRef } from "react";

import { formatMoney } from "@/adminDialogs/bridge";

export interface BillingReportOpenArgs { key: number; billingId: string }

interface ReportData {
  id: string;
  numberLabel: string;
  clientName: string;
  period: string;
  status: string;
  openAmount: number;
  previousBalance: number;
  serviceTotal: number;
  paymentTotal: number;
  laterTotal: number;
  canPay: boolean;
  canSharePaymentLink: boolean;
  canCancel: boolean;
  payments: Array<{ id: string; date: string; amount: number; method: string }>;
  barWidths: { previous: number; service: number; payment: number };
  requesterGroups: Array<{ requester: string; count: number; total: number; services: Array<{ name: string; count: number; total: number }> }>;
  services: Array<{ id: string; date: string; description: string; reference: string; amount: number }>;
  methods: Array<{ id: string; name: string; type: string; details: string; link: string }>;
}

export function BillingReportDialog({ args, onClosed }: { args: BillingReportOpenArgs; onClosed: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const data = (window as unknown as { billingReportData: (id: string) => ReportData | null }).billingReportData(args.billingId);

  useEffect(() => {
    if (!data) { onClosed(); return; }
    dialogRef.current?.showModal();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!data) return null;
  const close = () => dialogRef.current?.close();

  return (
    <dialog ref={dialogRef} id="rdReportDialog" className="report-dialog" onClose={onClosed}>
      <div>
        <section className="report">
          <div className="report-actions">
            <button className="primary" type="button" data-print-report>Imprimir / Salvar PDF</button>
            <button className="secondary whatsapp-action" type="button" data-share-whatsapp={data.id}>WhatsApp</button>
            <button className="secondary" type="button" data-share-report={data.id}>Compartilhar relatório</button>
            <button className="secondary" type="button" onClick={close}>Cancelar</button>
            <button className="icon-button" type="button" aria-label="Fechar" onClick={close}>×</button>
          </div>
          {(data.canPay || data.canSharePaymentLink || data.canCancel) && (
            <div
              className="report-actions"
              onClick={(event) => {
                // Qualquer acao abre outro dialogo ou muda a cobranca: fecha o
                // relatorio (os dados dele ficariam desatualizados).
                if ((event.target as HTMLElement).closest("button")) close();
              }}
            >
              {data.canPay && <button className="secondary" type="button" data-pay-billing={data.id} data-payment-mode="partial">Pagar parcialmente</button>}
              {data.canPay && <button className="primary" type="button" data-pay-billing={data.id} data-payment-mode="full">Quitar</button>}
              {data.canSharePaymentLink && <button className="secondary" type="button" data-share-payment-link={data.id}>Compartilhar link de pagamento</button>}
              {data.canCancel && <button className="secondary danger-button" type="button" data-cancel-billing={data.id}>Cancelar cobrança</button>}
              <button className="secondary danger-button" type="button" data-delete-billing={data.id}>Excluir</button>
            </div>
          )}
          <header className="report-header">
            <div>
              <span className="eyebrow">Relatório de cobrança{data.numberLabel}</span>
              <h2>{data.clientName}</h2>
              <p className="meta">{data.period}</p>
            </div>
            <div>
              <span className="meta">{data.status}</span>
              <strong className="hero-value" style={{ fontSize: 36 }}>{formatMoney(data.openAmount)}</strong>
            </div>
          </header>
          <div className="report-summary">
            <article><span className="meta">Saldo anterior</span><strong>{formatMoney(data.previousBalance)}</strong></article>
            <article><span className="meta">Serviços</span><strong>{formatMoney(data.serviceTotal)}</strong></article>
            <article><span className="meta">Pagamentos</span><strong>{formatMoney(data.paymentTotal)}</strong></article>
            <article><span className="meta">Baixas após cobrança</span><strong>{formatMoney(data.laterTotal)}</strong></article>
          </div>
          <h3>Pagamentos da cobrança</h3>
          <div className="report-service-grid">
            {data.payments.length ? (
              <table className="report-service-table">
                <thead><tr><th>Data</th><th>Forma</th><th>Valor</th></tr></thead>
                <tbody>
                  {data.payments.map((item) => (
                    <tr key={item.id}><td>{item.date}</td><td>{item.method || "-"}</td><td>{formatMoney(item.amount)}</td></tr>
                  ))}
                </tbody>
              </table>
            ) : <p className="meta">Nenhum pagamento vinculado.</p>}
          </div>
          <h3>Resumo gráfico</h3>
          <div className="chart">
            <div className="chart-row"><span>Saldo anterior</span><div className="chart-track"><div className="chart-bar" style={{ width: `${data.barWidths.previous}%` }} /></div><strong>{formatMoney(data.previousBalance)}</strong></div>
            <div className="chart-row"><span>Serviços</span><div className="chart-track"><div className="chart-bar" style={{ width: `${data.barWidths.service}%` }} /></div><strong>{formatMoney(data.serviceTotal)}</strong></div>
            <div className="chart-row"><span>Pagamentos</span><div className="chart-track"><div className="chart-bar credit" style={{ width: `${data.barWidths.payment}%` }} /></div><strong>{formatMoney(data.paymentTotal)}</strong></div>
          </div>
          <h3>Resumo por solicitante</h3>
          <div className="requester-summary-list">
            {data.requesterGroups.length ? data.requesterGroups.map((group) => (
              <article className="requester-summary-card" key={group.requester}>
                <div><strong>{group.requester}</strong><span>{group.count} serviço(s) - {formatMoney(group.total)}</span></div>
                <ul>{group.services.map((service) => <li key={service.name}>{service.name}: {service.count} - {formatMoney(service.total)}</li>)}</ul>
              </article>
            )) : <p className="meta">Nenhum solicitante informado neste período.</p>}
          </div>
          <h3>Serviços do período</h3>
          <div className="report-service-grid">
            {data.services.length ? (
              <table className="report-service-table">
                <thead><tr><th>Data</th><th>Serviço</th><th>Ref</th><th>Valor</th></tr></thead>
                <tbody>
                  {data.services.map((item) => (
                    <tr key={item.id}>
                      <td>{item.date}</td>
                      <td title={item.description}>{item.description}</td>
                      <td title={item.reference}>{item.reference}</td>
                      <td>{formatMoney(item.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <p className="meta">Nenhum serviço neste período.</p>}
          </div>
          <h3>Formas de pagamento</h3>
          <div className="payment-options">
            {data.methods.length ? data.methods.map((method) => (
              <div className="payment-option" key={method.id}>
                <strong>{method.name} ({method.type})</strong>
                <span>{method.details}</span>
                {method.link && <><br /><a href={method.link} target="_blank" rel="noreferrer">Abrir link de pagamento</a></>}
              </div>
            )) : <p className="meta">Nenhuma forma de pagamento ativa.</p>}
          </div>
        </section>
      </div>
    </dialog>
  );
}
