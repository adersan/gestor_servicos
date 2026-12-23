/**
 * "Conta do fornecedor" / demonstrativo (#supplierReportDialog) em React. Mesmo conteúdo, mesmas
 * classes de CSS e mesmos botões da janela antiga; os dados vêm de supplierReportViewData
 * (supplier.js), os mesmos que a janela antiga desenha. Fechar, Salvar PDF, Compartilhar e os
 * botões de copiar continuam nos ouvintes delegados do supplier.js (atributos data-*), então
 * nenhuma regra foi duplicada.
 */
import { useEffect, useRef } from "react";

import { formatMoney, supplierModule } from "@/adminDialogs/bridge";

export interface SupplierReportOpenArgs { key: number; payableId: string }

export function SupplierReportDialog({ args, onClosed }: { args: SupplierReportOpenArgs; onClosed: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const data = supplierModule().supplierReportViewData(args.payableId);

  useEffect(() => {
    if (!data) { onClosed(); return; }
    dialogRef.current?.showModal();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!data) return null;
  const { preferences, portal } = data;

  return (
    <dialog ref={dialogRef} id="rdSupplierReportDialog" className="wide-dialog" onClose={onClosed}>
      <div className="supplier-report-dialog">
        <div className="dialog-heading">
          <h2>Conta do fornecedor</h2>
          <button className="icon-button" type="button" data-close-supplier-dialog>×</button>
        </div>
        <div>
          <header className="supplier-report-header">
            <div>
              <span className="eyebrow">Gestor de Serviços</span>
              <h2>Demonstrativo do fornecedor</h2>
              <p>{data.supplierName || "Fornecedor"}</p>
            </div>
            <div><strong>{data.status}</strong><span>{data.period}</span></div>
          </header>
          <section className="supplier-report-identification">
            <span><small>Fornecedor</small><strong>{data.supplierName || "-"}</strong></span>
            <span><small>Documento</small><strong>{data.document || "Não informado"}</strong></span>
            <span><small>Contato</small><strong>{data.phone || "Não informado"}</strong></span>
          </section>
          <section className="supplier-report-summary">
            <article><span>Total da conta</span><strong>{formatMoney(data.amount)}</strong></article>
            <article><span>Total pago</span><strong>{formatMoney(data.paid)}</strong></article>
            <article><span>Saldo</span><strong>{formatMoney(data.open)}</strong></article>
            <article><span>Lançamentos</span><strong>{data.entryCount}</strong></article>
          </section>
          {preferences.length ? preferences.map((preference, index) => (
            <section className="supplier-payment-request" key={index}>
              <div>
                <span className="eyebrow">Informado pelo fornecedor</span>
                <h3>Solicitação de recebimento{preferences.length > 1 ? ` (${index + 1}/${preferences.length})` : ""}</h3>
                <p>{preference.updatedLabel ? `Atualizado em ${preference.updatedLabel}` : ""}</p>
              </div>
              <span><small>Forma</small><strong>{preference.method}</strong></span>
              <span><small>Titular</small><strong>{preference.holder || "Não informado"}</strong></span>
              <span><small>Valor solicitado</small><strong>{formatMoney(preference.amount)}</strong></span>
              {preference.pixKey && (
                <span className="supplier-pix-data">
                  <small>Chave PIX</small><strong>{preference.pixKey}</strong>
                  <button className="table-action" type="button" data-copy-supplier-pix={preference.pixKey}>Copiar PIX</button>
                </span>
              )}
              {preference.note && <p>{preference.note}</p>}
            </section>
          )) : (
            <section className="supplier-payment-request empty-request"><strong>O fornecedor ainda não informou como deseja receber.</strong></section>
          )}
          <section className="supplier-report-section">
            <div className="subsection-heading"><div><span className="eyebrow">Composição</span><h3>Lançamentos incluídos</h3></div></div>
            <div className="catalog-table-wrap">
              <table className="catalog-table supplier-report-table">
                <thead><tr><th>Data</th><th>Serviço</th><th>Referência</th><th>Status</th><th>Valor</th><th>Observação</th></tr></thead>
                <tbody>
                  {data.entries.length ? data.entries.map((item) => (
                    <tr key={item.id} className={item.cancelled ? "supplier-report-cancelled" : ""}>
                      <td>{item.date}</td><td>{item.description}</td><td><strong>{item.reference}</strong></td>
                      <td>{item.status}</td><td>{formatMoney(item.amount)}</td><td>{item.note}</td>
                    </tr>
                  )) : <tr><td colSpan={6}>Nenhum lançamento.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>
          {portal && (
            <section className="supplier-report-portal">
              <div>
                <span className="eyebrow">Acesso semanal</span><h3>Link do fornecedor</h3>
                <p>{portal.summaryOnly ? "Somente resumo, cards e gráficos" : "Resumo completo com lista de serviços"}</p>
              </div>
              <div className="tracking-access-credentials">
                <span><small>Link</small><strong>{portal.url}</strong></span>
                {portal.identifier && <span><small>Identificador</small><strong>{portal.identifier}</strong></span>}
                {portal.password && <span><small>Senha</small><strong>{portal.password}</strong></span>}
              </div>
              <div className="tracking-access-actions">
                <button className="secondary" type="button" data-copy-supplier-link={portal.url}>Copiar link</button>
                {portal.identifier && <button className="secondary" type="button" data-copy-supplier-link-identifier={portal.identifier}>Copiar identificador</button>}
                {portal.password && <button className="secondary" type="button" data-copy-supplier-link-password={portal.password}>Copiar senha</button>}
                <a href={portal.url} target="_blank" rel="noopener">Abrir portal</a>
              </div>
            </section>
          )}
          <section className="supplier-report-section">
            <div className="subsection-heading"><div><span className="eyebrow">Financeiro</span><h3>Pagamentos realizados</h3></div></div>
            <div className="catalog-table-wrap">
              <table className="catalog-table supplier-report-table">
                <thead><tr><th>Data</th><th>Forma</th><th>Observação</th><th>Valor pago</th></tr></thead>
                <tbody>
                  {data.payments.length ? data.payments.map((item) => (
                    <tr key={item.id}><td>{item.date}</td><td>{item.method}</td><td>{item.note}</td><td>{formatMoney(item.amount)}</td></tr>
                  )) : <tr><td colSpan={4}>Nenhum pagamento registrado.</td></tr>}
                </tbody>
                <tfoot><tr><th colSpan={3}>Total pago</th><th>{formatMoney(data.paid)}</th></tr></tfoot>
              </table>
            </div>
          </section>
        </div>
        <div className="dialog-actions supplier-report-actions">
          <button className="secondary" type="button" data-close-supplier-dialog>Fechar</button>
          <button className="secondary" type="button" data-download-supplier-report>Salvar PDF</button>
          <button className="primary" type="button" data-share-open-supplier-report>Compartilhar</button>
        </div>
      </div>
    </dialog>
  );
}
