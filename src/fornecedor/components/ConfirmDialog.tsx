import { useEffect, useRef } from "react";

interface ConfirmDialogProps {
  open: boolean;
  message: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({ open, message, onConfirm, onCancel }: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    function handleNativeClose() {
      onCancel();
    }
    dialog.addEventListener("close", handleNativeClose);
    return () => dialog.removeEventListener("close", handleNativeClose);
  }, [onCancel]);

  return (
    <dialog
      ref={dialogRef}
      className="rd-root m-auto w-[min(420px,90vw)] rounded-2xl border border-line bg-surface p-5 text-ink shadow-xl backdrop:bg-black/40"
    >
      <p className="text-sm text-ink">{message}</p>
      <div className="mt-5 flex items-center justify-end gap-3">
        <button type="button" onClick={onCancel} className="rounded-xl border border-line bg-surface px-4 py-2 text-sm font-semibold text-ink">
          Cancelar
        </button>
        <button type="button" onClick={onConfirm} className="rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white">
          Confirmar
        </button>
      </div>
    </dialog>
  );
}
