/**
 * "Central de alertas" (#notificationDialog) em React. Mesmas classes de CSS e mesmos dados do
 * dialogo antigo (window.notificationPanelData); marcar como lida, excluir e "Ver" usam as mesmas
 * funcoes do app.js. Igual em qualquer tela.
 */
import { useEffect, useRef, useState } from "react";

import { app, formatMoney } from "@/adminDialogs/bridge";

export interface NotificationsOpenArgs { key: number }

export function NotificationsDialog({ onClosed }: { args: NotificationsOpenArgs; onClosed: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [, setRevision] = useState(0);

  useEffect(() => { dialogRef.current?.showModal(); }, []);

  const close = () => dialogRef.current?.close();
  const data = app.notificationPanelData();

  return (
    <dialog ref={dialogRef} id="rdNotificationDialog" className="notification-dialog" onClose={onClosed}>
      <div className="notification-content">
        <div className="dialog-heading">
          <div><span className="eyebrow">Acompanhamento diário</span><h2>Central de alertas</h2></div>
          <button className="icon-button" type="button" aria-label="Fechar" onClick={close}>×</button>
        </div>
        <div className="notification-daily-summary">
          <article><span>Recebido hoje</span><strong>{formatMoney(data.receivedToday)}</strong></article>
          <article><span>Total em aberto</span><strong>{formatMoney(data.openTotal)}</strong></article>
        </div>
        <div className="notification-list">
          {data.alerts.length ? data.alerts.map((item) => (
            <article key={item.key} className={`notification-item notification-${item.type}`}>
              <i />
              <span><strong>{item.title}</strong><small>{item.detail}</small></span>
              <div className="notification-actions">
                <button className="table-action" type="button" onClick={() => { close(); app.openAlertTarget(item.type); }}>Ver</button>
                <button className="table-action" type="button" onClick={() => { app.markAlertRead(item.key); setRevision((n) => n + 1); }}>Marcar como lida</button>
              </div>
            </article>
          )) : (
            <div className="notification-empty">
              <strong>Tudo em dia.</strong>
              <span>Não há alertas pendentes.</span>
            </div>
          )}
        </div>
        <div className="notification-archive-heading">
          <span className="eyebrow">Mensagens</span>
          <h3>Arquivadas / lidas</h3>
        </div>
        <div className="notification-archive-list">
          {data.archived.length ? data.archived.map((item) => (
            <article key={item.key} className="notification-archive-item">
              <span><strong>{item.title}</strong><small>{item.detail} - {new Date(item.archivedAt).toLocaleString("pt-BR")}</small></span>
              <button className="table-action danger" type="button" onClick={() => { app.deleteAlertMessage(item.key); setRevision((n) => n + 1); }}>Excluir</button>
            </article>
          )) : <div className="notification-empty"><strong>Sem mensagens arquivadas.</strong></div>}
        </div>
        <button className="secondary full" type="button" onClick={close}>Cancelar</button>
      </div>
    </dialog>
  );
}
