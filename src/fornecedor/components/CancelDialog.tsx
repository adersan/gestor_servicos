import { useEffect, useRef, useState, type FormEvent } from "react";

import type { SupplierEntryItem } from "@/fornecedor/types";

interface CancelDialogProps {
  item: SupplierEntryItem | null;
  onClose: () => void;
  onSubmit: (reason: string) => Promise<void>;
}

export function CancelDialog({ item, onClose, onSubmit }: CancelDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (item) {
      setReason("");
      setMessage("");
      if (!dialog.open) dialog.showModal();
      // Foco no motivo (showModal poria no X).
      setTimeout(() => reasonRef.current?.focus(), 0);
    } else if (dialog.open) {
      dialog.close();
    }
  }, [item]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    function handleNativeClose() {
      onClose();
    }
    dialog.addEventListener("close", handleNativeClose);
    return () => dialog.removeEventListener("close", handleNativeClose);
  }, [onClose]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reason.trim()) {
      setMessage("Informe o motivo do cancelamento.");
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit(reason.trim());
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="rd-root m-auto w-[min(480px,92vw)] rounded-2xl border border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-black/40"
    >
      <form onSubmit={handleSubmit}>
        <div className="flex items-center justify-between border-b border-line p-5">
          <h2 className="text-lg font-semibold text-ink">Cancelar serviço</h2>
          <button type="button" aria-label="Fechar" onClick={onClose} className="text-xl text-muted hover:text-ink">
            ×
          </button>
        </div>
        <div className="p-5">
          {item && (
            <p className="mb-3 text-sm text-muted">
              {item.service_name} · {item.reference || "Sem referência"}
            </p>
          )}
          <label className="grid gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
            Motivo do cancelamento
            <textarea
              ref={reasonRef}
              rows={4}
              required
              placeholder="Explique por que o serviço foi cancelado"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              className="w-full rounded-lg border border-line bg-white px-3 py-2.5 text-base normal-case text-ink focus:border-brand focus:outline-none"
            />
          </label>
          {message && <p className="mt-2 text-sm text-danger">{message}</p>}
        </div>
        <div className="flex items-center justify-end gap-3 border-t border-line p-4">
          <button type="button" onClick={onClose} className="rounded-xl border border-line bg-surface px-4 py-2 text-sm font-semibold text-ink">
            Voltar
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-xl bg-[var(--red)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            Confirmar cancelamento
          </button>
        </div>
      </form>
    </dialog>
  );
}
