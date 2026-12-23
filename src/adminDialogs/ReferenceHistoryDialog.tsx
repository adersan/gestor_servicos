/**
 * "Referência já utilizada - Confira antes de continuar" (#referenceHistoryDialog) em React.
 * Mesmas classes de CSS (.reference-history-*) e mesmos botões da janela antiga; devolve a
 * escolha ("cancel" | "keep" | "remove") pela função recebida, a mesma que o app.js usa para
 * continuar a gravação do lançamento. Esc e X = "cancel". Dados vindos de
 * historicalReferenceDialogData (app.js), os mesmos que a janela antiga desenha.
 */
import { useEffect, useRef } from "react";

export interface ReferenceHistoryData {
  referenceCount: number;
  entryCount: number;
  items: Array<{ id: string; reference: string; status: string; description: string; date: string; client: string }>;
}

export interface ReferenceHistoryOpenArgs {
  key: number;
  data: ReferenceHistoryData;
  allowRemoveDuplicates: boolean;
  resolve: (action: string) => void;
}

export function ReferenceHistoryDialog({ args, onClosed }: { args: ReferenceHistoryOpenArgs; onClosed: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const settled = useRef(false);
  const { data, allowRemoveDuplicates } = args;

  const backRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    dialogRef.current?.showModal();
    backRef.current?.focus();
  }, []);

  function choose(action: string) {
    if (settled.current) return;
    settled.current = true;
    args.resolve(action);
    dialogRef.current?.close();
  }

  return (
    <dialog
      ref={dialogRef}
      id="rdReferenceHistoryDialog"
      className="reference-history-dialog"
      onCancel={(event) => { event.preventDefault(); choose("cancel"); }}
      onClose={() => { choose("cancel"); onClosed(); }}
    >
      <form method="dialog" onSubmit={(event) => event.preventDefault()}>
        <div className="dialog-heading">
          <div><span className="eyebrow">Referência já utilizada</span><h2>Confira antes de continuar</h2></div>
          <button className="icon-button" type="button" aria-label="Voltar e conferir" onClick={() => choose("cancel")}>×</button>
        </div>
        <p className="reference-history-intro">Encontramos lançamentos anteriores para uma ou mais referências informadas.</p>
        <div className="reference-history-summary">
          <strong>{data.referenceCount} referência(s) encontrada(s)</strong>
          <span>{data.entryCount} lançamento(s) no histórico</span>
        </div>
        <div className="reference-history-list">
          {data.items.map((item) => (
            <article className="reference-history-item" key={item.id}>
              <div className="reference-history-item-heading">
                <strong>{item.reference}</strong>
                <span>{item.status}</span>
              </div>
              <h3>{item.description}</h3>
              <dl>
                <div><dt>Data</dt><dd>{item.date}</dd></div>
                <div><dt>Cliente</dt><dd>{item.client}</dd></div>
              </dl>
            </article>
          ))}
        </div>
        <p className="reference-history-note">Revise os dados. Continue somente se este for realmente um novo serviço.</p>
        <div className={`dialog-actions${allowRemoveDuplicates ? " reference-history-actions-triple" : ""}`}>
          <button className="secondary" type="button" ref={backRef} onClick={() => choose("cancel")}>Voltar e conferir</button>
          {allowRemoveDuplicates && (
            <button className="secondary" type="button" onClick={() => choose("remove")}>Lançar só as novas</button>
          )}
          <button className="primary" type="button" onClick={() => choose("keep")}>Lançar mesmo assim</button>
        </div>
      </form>
    </dialog>
  );
}
