/**
 * "Lancamento salvo - Deseja fazer outro lancamento?" (#continueEntryDialog) em React. Mesmos
 * botoes e classes de CSS do dialogo antigo; devolve a escolha ("same" | "other" | "close") pela
 * funcao recebida, que e a mesma que o app.js usa para continuar o fluxo. Esc = "close".
 */
import { useEffect, useRef } from "react";

export interface ContinueEntryOpenArgs { key: number; resolve: (choice: string) => void }

export function ContinueEntryDialog({ args, onClosed }: { args: ContinueEntryOpenArgs; onClosed: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const settled = useRef(false);

  useEffect(() => { dialogRef.current?.showModal(); }, []);

  function choose(choice: string) {
    if (settled.current) return;
    settled.current = true;
    args.resolve(choice);
    dialogRef.current?.close();
  }

  return (
    <dialog
      ref={dialogRef}
      id="rdContinueEntryDialog"
      onCancel={(event) => { event.preventDefault(); choose("close"); }}
      onClose={() => { choose("close"); onClosed(); }}
    >
      <div className="continue-entry-dialog">
        <div className="dialog-heading"><h2>Lançamento salvo</h2></div>
        <p>Deseja fazer outro lançamento?</p>
        <div className="continue-entry-actions">
          <button className="primary" type="button" autoFocus onClick={() => choose("same")}>Sim, mesmo cliente</button>
          <button className="secondary" type="button" onClick={() => choose("close")}>Cancelar</button>
          <button className="secondary" type="button" onClick={() => choose("other")}>Outro cliente</button>
        </div>
      </div>
    </dialog>
  );
}
