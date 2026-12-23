/**
 * "Conectar WhatsApp" (#whatsappDialog, Configuracoes) em React. Mesmas classes de CSS e mesmo
 * fluxo da janela antiga; a conexao (iniciar sessao + acompanhar ate o QR Code/estado final) e
 * connectApiBrasilWhatsApp (app.js), a mesma funcao usada pela janela antiga. O Enter segue o
 * ouvinte generico de formularios do app.js (numero -> caixa -> iniciar sessao).
 */
import { useEffect, useRef, useState } from "react";

import { app } from "@/adminDialogs/bridge";

export interface WhatsAppOpenArgs { key: number }

interface Update { status: string; message: string; qrSource: string }

export function WhatsAppDialog({ onClosed }: { args: WhatsAppOpenArgs; onClosed: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const mounted = useRef(true);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ status: string; message: string; qr: string } | null>(null);

  useEffect(() => {
    mounted.current = true;
    dialogRef.current?.showModal();
    return () => { mounted.current = false; };
  }, []);

  const close = () => dialogRef.current?.close();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const safe = (fn: () => void) => { if (mounted.current) fn(); };
    setBusy(true);
    setResult({ status: "Iniciando sessão", message: "Aguarde a resposta da APIBrasil.", qr: "" });
    try {
      await (app as unknown as {
        connectApiBrasilWhatsApp: (input: { number: unknown; forceClearCache: boolean }, onUpdate: (u: Update) => void) => Promise<unknown>;
      }).connectApiBrasilWhatsApp(
        { number: data.get("number"), forceClearCache: data.get("forceClearCache") === "on" },
        (update) => safe(() => setResult((current) => ({ status: update.status, message: update.message, qr: update.qrSource || current?.qr || "" }))),
      );
    } catch (error) {
      console.error(error);
      safe(() => setResult({ status: "Falha ao conectar", message: (error as Error).message, qr: "" }));
    } finally {
      safe(() => setBusy(false));
    }
  }

  return (
    <dialog ref={dialogRef} id="rdWhatsappDialog" onClose={onClosed}>
      <form onSubmit={(event) => void onSubmit(event)}>
        <div className="dialog-heading">
          <div><span className="eyebrow">APIBrasil</span><h2>Conectar WhatsApp</h2></div>
          <button className="icon-button" type="button" onClick={close}>×</button>
        </div>
        <p className="meta">Inicie a sessão e, se necessário, leia o QR Code com o WhatsApp do celular.</p>
        <label>Número com DDI e DDD (opcional)
          <input name="number" inputMode="numeric" placeholder="5511999999999" />
        </label>
        <label className="checkbox-label">
          <input name="forceClearCache" type="checkbox" />
          Limpar sessão anterior antes de conectar
        </label>
        <div className="dialog-actions">
          <button className="secondary" type="button" onClick={close}>Cancelar</button>
          <button className="primary" type="submit" disabled={busy}>{busy ? "Conectando..." : "Iniciar sessão"}</button>
        </div>
        <div className={`whatsapp-connection-result${result ? "" : " hidden"}`} aria-live="polite">
          {result?.qr && <img src={result.qr} alt="QR Code para conectar o WhatsApp" />}
          <strong>{result?.status}</strong>
          <p className="meta">{result?.message}</p>
        </div>
      </form>
    </dialog>
  );
}
