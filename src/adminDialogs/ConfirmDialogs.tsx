/**
 * "Cancelar servico" (#cancelServiceDialog), "Excluir lancamento" (#deleteServiceDialog) e "Cancelar
 * servico do fornecedor" (#supplierCancelDialog) em React. Mesmos campos, classes de CSS e Enter dos
 * dialogos antigos; a gravacao e a mesma (window.cancelServiceEntry/deleteServiceEntry e
 * supplierModule.cancelSupplierEntry). Sao dialogos curtos, iguais em qualquer tela.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import { app, supplierModule, type SupplierEntryRecord } from "@/adminDialogs/bridge";
import { focusNextFormField } from "@/shared/wizard";
import type { ServiceEntry } from "@/types/global";

// Casca comum: <dialog> + <form>, Enter (proximo campo; textarea quebra linha; ultimo envia).
function ConfirmShell({ id, title, onClosed, dialogRef, formRef, onSubmit, children }: {
  id: string;
  title: string;
  onClosed: () => void;
  dialogRef: React.RefObject<HTMLDialogElement>;
  formRef: React.RefObject<HTMLFormElement>;
  onSubmit: () => void;
  children: ReactNode;
}) {
  return (
    <dialog ref={dialogRef} id={id} className="rd-confirm-dialog" onClose={onClosed}>
      <form
        ref={formRef}
        method="dialog"
        noValidate
        onKeyDown={(event: KeyboardEvent<HTMLFormElement>) => {
          if (event.key !== "Enter" || event.shiftKey) return;
          const target = event.target as HTMLElement;
          if (target.tagName === "BUTTON" || target.tagName === "TEXTAREA") { event.stopPropagation(); return; }
          event.preventDefault();
          event.stopPropagation();
          if (formRef.current) focusNextFormField(formRef.current, target);
        }}
        onSubmit={(event) => { event.preventDefault(); onSubmit(); }}
      >
        <div className="dialog-heading">
          <h2>{title}</h2>
          <button className="icon-button" type="button" aria-label="Fechar" onClick={() => dialogRef.current?.close()}>×</button>
        </div>
        {children}
      </form>
    </dialog>
  );
}

function useDialog() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => { dialogRef.current?.showModal(); }, []);
  return { dialogRef, formRef, close: () => dialogRef.current?.close() };
}

// ---------------------------------------------------------------------------------------------
export interface CancelServiceOpenArgs { key: number; entry: ServiceEntry }

export function CancelServiceDialog({ args, onClosed }: { args: CancelServiceOpenArgs; onClosed: () => void }) {
  const { entry } = args;
  const options = useMemo(() => app.cancelServiceOptions(entry), [entry]);
  const { dialogRef, formRef, close } = useDialog();
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const [reason, setReason] = useState("");
  const [cancelComplementary, setCancelComplementary] = useState(false);
  const [cancelSupplier, setCancelSupplier] = useState(false);

  useEffect(() => { setTimeout(() => reasonRef.current?.focus(), 0); }, []);

  function save() {
    const result = app.cancelServiceEntry({ entryId: entry.id, reason, cancelComplementary, cancelSupplier }, { onCommitted: close });
    if (!result.ok) {
      app.showAppAlert(result.error, { type: "warning" });
      reasonRef.current?.focus();
    }
  }

  return (
    <ConfirmShell id="rdCancelServiceDialog" title="Cancelar serviço" onClosed={onClosed} dialogRef={dialogRef} formRef={formRef} onSubmit={save}>
      <p className="meta">{options.description}</p>
      <label>Motivo do cancelamento
        <textarea ref={reasonRef} name="reason" rows={4} required placeholder="Ex.: CRV não pode ser digitado porque..." value={reason} onChange={(event) => setReason(event.target.value)} />
      </label>
      {options.hasComplementary && (
        <label className="checkbox-label">
          <input name="cancelComplementary" type="checkbox" checked={cancelComplementary} onChange={(event) => setCancelComplementary(event.target.checked)} />
          Cancelar e zerar também os serviços complementares desta referência
        </label>
      )}
      {options.hasSupplier && (
        <label className="checkbox-label">
          <input name="cancelSupplier" type="checkbox" checked={cancelSupplier} onChange={(event) => setCancelSupplier(event.target.checked)} />
          Cancelar e zerar também o serviço do fornecedor
        </label>
      )}
      <p className="hint">O registro permanecerá no histórico com valor zero e o motivo informado.</p>
      <div className="dialog-actions">
        <button className="secondary" type="button" onClick={close}>Cancelar</button>
        <button className="primary" type="submit">Confirmar cancelamento</button>
      </div>
    </ConfirmShell>
  );
}

// ---------------------------------------------------------------------------------------------
export interface DeleteServiceOpenArgs { key: number; entry: ServiceEntry }

export function DeleteServiceDialog({ args, onClosed }: { args: DeleteServiceOpenArgs; onClosed: () => void }) {
  const { entry } = args;
  const options = useMemo(() => app.deleteServiceOptions(entry), [entry]);
  const { dialogRef, formRef, close } = useDialog();
  const backRef = useRef<HTMLButtonElement>(null);
  const [deleteComplementary, setDeleteComplementary] = useState(false);
  const [deleteSupplier, setDeleteSupplier] = useState(false);

  // Exclusao e definitiva: o foco comeca em "Voltar", nunca no botao que exclui.
  useEffect(() => { setTimeout(() => backRef.current?.focus(), 0); }, []);

  function save() {
    const result = app.deleteServiceEntry({ entryId: entry.id, deleteComplementary, deleteSupplier }, { onCommitted: close });
    if (!result.ok) app.showAppAlert(result.error, { type: "warning" });
  }

  return (
    <ConfirmShell id="rdDeleteServiceDialog" title="Excluir lançamento" onClosed={onClosed} dialogRef={dialogRef} formRef={formRef} onSubmit={save}>
      <p className="meta">{options.description}</p>
      <p className="cancellation-reason"><strong>Atenção:</strong> a exclusão remove o registro definitivamente.</p>
      {options.hasComplementary && (
        <label className="checkbox-label">
          <input name="deleteComplementary" type="checkbox" checked={deleteComplementary} onChange={(event) => setDeleteComplementary(event.target.checked)} />
          Excluir também os serviços complementares desta referência
        </label>
      )}
      {options.hasRemovableSupplier && (
        <label className="checkbox-label">
          <input name="deleteSupplier" type="checkbox" checked={deleteSupplier} onChange={(event) => setDeleteSupplier(event.target.checked)} />
          Excluir também os lançamentos correspondentes do fornecedor
        </label>
      )}
      {options.hasLockedSupplier && <p className="hint">Algum lançamento do fornecedor já está em uma conta a pagar e será preservado.</p>}
      <div className="dialog-actions">
        <button ref={backRef} className="secondary" type="button" onClick={close}>Voltar</button>
        <button className="danger-button" type="submit">Confirmar exclusão</button>
      </div>
    </ConfirmShell>
  );
}

// ---------------------------------------------------------------------------------------------
export interface SupplierCancelOpenArgs { key: number; entry: SupplierEntryRecord }

export function SupplierCancelDialog({ args, onClosed }: { args: SupplierCancelOpenArgs; onClosed: () => void }) {
  const { entry } = args;
  const mod = supplierModule();
  const { dialogRef, formRef, close } = useDialog();
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const [reason, setReason] = useState("");

  useEffect(() => { setTimeout(() => reasonRef.current?.focus(), 0); }, []);

  function save() {
    const result = mod.cancelSupplierEntry({ entryId: entry.id, reason }, { onCommitted: close });
    if (!result.ok) {
      app.showAppAlert(result.error, { type: "warning" });
      reasonRef.current?.focus();
    }
  }

  return (
    <ConfirmShell id="rdSupplierCancelDialog" title="Cancelar serviço do fornecedor" onClosed={onClosed} dialogRef={dialogRef} formRef={formRef} onSubmit={save}>
      <p className="meta">{mod.supplierCancelDescription(entry)}</p>
      <label>Motivo do cancelamento<textarea ref={reasonRef} name="reason" rows={4} required value={reason} onChange={(event) => setReason(event.target.value)} /></label>
      <p className="hint">O lançamento continuará visível, mas seu custo será zerado.</p>
      <div className="dialog-actions">
        <button className="secondary" type="button" onClick={close}>Cancelar</button>
        <button className="primary" type="submit">Confirmar</button>
      </div>
    </ConfirmShell>
  );
}
