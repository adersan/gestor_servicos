import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import { formatDate, formatMoney } from "@/fornecedor/format";
import { serviceMatch, serviceOptionLabel } from "@/fornecedor/grouping";
import type {
  SupplierEntryItem,
  SupplierPeriod,
  SupplierSaveEntryPayload,
  SupplierServiceCatalogItem
} from "@/fornecedor/types";

const STEP_COUNT = 7;

function todayForPeriod(period: SupplierPeriod): string {
  const today = new Date().toISOString().slice(0, 10);
  if (today < period.startDate) return period.startDate;
  if (today > period.endDate) return period.endDate;
  return today;
}

interface EntryWizardDialogProps {
  open: boolean;
  editItem: SupplierEntryItem | null;
  services: SupplierServiceCatalogItem[];
  period: SupplierPeriod;
  canMarkDone: boolean;
  onClose: () => void;
  onSubmit: (payload: SupplierSaveEntryPayload) => Promise<void>;
}

export function EntryWizardDialog({
  open,
  editItem,
  services,
  period,
  canMarkDone,
  onClose,
  onSubmit
}: EntryWizardDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const serviceFieldRef = useRef<HTMLInputElement>(null);
  const dateFieldRef = useRef<HTMLInputElement>(null);
  const referenceFieldRef = useRef<HTMLInputElement>(null);
  const amountFieldRef = useRef<HTMLInputElement>(null);
  const statusFieldRef = useRef<HTMLSelectElement>(null);
  const notesFieldRef = useRef<HTMLInputElement>(null);
  const nextButtonRef = useRef<HTMLButtonElement>(null);

  const [step, setStep] = useState(1);
  const [serviceId, setServiceId] = useState("");
  const [serviceSearchValue, setServiceSearchValue] = useState("");
  const [date, setDate] = useState("");
  const [reference, setReference] = useState("");
  const [amount, setAmount] = useState("");
  const [status, setStatus] = useState<"A fazer" | "Feito">("A fazer");
  const [notes, setNotes] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const isEditing = Boolean(editItem);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      setMessage("");
      setStep(1);
      if (editItem) {
        const service = services.find((item) => item.id === editItem.supplier_service_id) || null;
        setServiceId(service?.id || editItem.supplier_service_id || "");
        setServiceSearchValue(serviceOptionLabel(service));
        setDate(editItem.service_date || todayForPeriod(period));
        setReference(editItem.reference || "");
        setAmount(Number(editItem.amount).toFixed(2));
        setStatus(editItem.status === "Feito" ? "Feito" : "A fazer");
        setNotes(editItem.notes || "");
      } else {
        setServiceId("");
        setServiceSearchValue("");
        setDate(todayForPeriod(period));
        setReference("");
        setAmount("");
        setStatus("A fazer");
        setNotes("");
      }
      if (!dialog.open) dialog.showModal();
      // showModal poe o foco no primeiro botao (o X) - leva para o campo do servico,
      // senao o que o fornecedor digitar se perde e o Enter fecha a janela.
      focusStep(1);
    } else if (dialog.open) {
      dialog.close();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editItem]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    function handleNativeClose() {
      onClose();
    }
    dialog.addEventListener("close", handleNativeClose);
    return () => dialog.removeEventListener("close", handleNativeClose);
  }, [onClose]);

  function shouldSkip(targetStep: number): boolean {
    return targetStep === 5 && !canMarkDone;
  }

  function focusStep(targetStep: number) {
    const refs: Record<number, { current: HTMLElement | null } | undefined> = {
      1: serviceFieldRef,
      2: dateFieldRef,
      3: referenceFieldRef,
      4: amountFieldRef,
      5: statusFieldRef,
      6: notesFieldRef
    };
    setTimeout(() => {
      const target = refs[targetStep]?.current;
      if (target) target.focus();
      else nextButtonRef.current?.focus();
    }, 0);
  }

  function goToStep(target: number) {
    const direction = target >= step ? 1 : -1;
    let next = Math.min(Math.max(target, 1), STEP_COUNT);
    while (next > 1 && next < STEP_COUNT && shouldSkip(next)) next += direction;
    next = Math.min(Math.max(next, 1), STEP_COUNT);
    setStep(next);
    focusStep(next);
  }

  function validateStep(current: number): boolean {
    setMessage("");
    if (current === 1) {
      const matched = serviceMatch(services, serviceSearchValue);
      if (!matched) {
        setMessage("Selecione um serviço válido da lista.");
        serviceFieldRef.current?.focus();
        return false;
      }
      if (matched.id !== serviceId) setAmount(Number(matched.default_cost).toFixed(2));
      setServiceId(matched.id);
      return true;
    }
    if (current === 2 && !date) {
      setMessage("Informe a data.");
      dateFieldRef.current?.focus();
      return false;
    }
    if (current === 4 && !amount) {
      setMessage("Informe o valor.");
      amountFieldRef.current?.focus();
      return false;
    }
    return true;
  }

  async function handleNext() {
    if (submitting) return;
    if (step >= STEP_COUNT) {
      await handleSubmit();
      return;
    }
    if (validateStep(step)) goToStep(step + 1);
  }

  function handleBack() {
    if (step <= 1) return;
    goToStep(step - 1);
  }

  async function handleSubmit() {
    const matched = serviceMatch(services, serviceSearchValue);
    if (!matched) {
      setMessage("Selecione um serviço válido da lista.");
      goToStep(1);
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit({
        entryId: editItem?.id,
        serviceId: matched.id,
        date,
        reference,
        amount,
        status,
        notes
      });
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }

  function handleFieldKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== "Enter" || event.shiftKey) return;
    const target = event.target as HTMLElement;
    if (target.tagName === "BUTTON") return;
    event.preventDefault();
    handleNext();
  }

  const selectedService = services.find((item) => item.id === serviceId) || null;
  const progress = (step / STEP_COUNT) * 100;

  return (
    <dialog
      ref={dialogRef}
      className="rd-root m-auto w-[min(560px,92vw)] rounded-2xl border border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-black/40"
    >
      <div className="flex max-h-[85vh] flex-col">
        <div className="flex items-center justify-between border-b border-line p-5">
          <h2 className="text-lg font-semibold text-ink">{isEditing ? "Editar serviço" : "Lançar serviço"}</h2>
          <button type="button" aria-label="Fechar" onClick={onClose} className="text-xl text-muted hover:text-ink">
            ×
          </button>
        </div>

        <div className="px-5 pt-4">
          <div className="h-1.5 rounded-full bg-surface-2">
            <div className="h-1.5 rounded-full bg-brand transition-all" style={{ width: `${progress}%` }} />
          </div>
          <span className="mt-1 block text-xs text-muted">
            Passo {step} de {STEP_COUNT}
          </span>
        </div>

        <div className="flex-1 overflow-y-auto p-5" onKeyDown={handleFieldKeyDown}>
          {step === 1 && (
            <label className="grid gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
              Qual serviço?
              <input
                ref={serviceFieldRef}
                type="search"
                list="entryServiceOptions"
                autoComplete="off"
                required
                placeholder="Digite o código ou nome"
                value={serviceSearchValue}
                onChange={(event) => {
                  setServiceSearchValue(event.target.value);
                  const matched = serviceMatch(services, event.target.value);
                  // Igual ao portal antigo: trocar de servico preenche o valor com o custo padrao.
                  if (matched && matched.id !== serviceId) setAmount(Number(matched.default_cost).toFixed(2));
                  if (matched) setServiceId(matched.id);
                }}
                className="w-full rounded-lg border border-line bg-white px-3 py-2.5 text-base normal-case text-ink focus:border-brand focus:outline-none"
              />
              <datalist id="entryServiceOptions">
                {services.map((service) => (
                  <option key={service.id} value={serviceOptionLabel(service)} />
                ))}
              </datalist>
              {selectedService && (
                <span className="text-xs text-muted">Valor sugerido: {formatMoney(selectedService.default_cost)}</span>
              )}
            </label>
          )}

          {step === 2 && (
            <label className="grid gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
              Data
              <input
                ref={dateFieldRef}
                type="date"
                required
                min={period.startDate}
                max={period.endDate}
                value={date}
                onChange={(event) => setDate(event.target.value)}
                className="w-full rounded-lg border border-line bg-white px-3 py-2.5 text-base normal-case text-ink focus:border-brand focus:outline-none"
              />
            </label>
          )}

          {step === 3 && (
            <label className="grid gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
              Placa ou referência
              <input
                ref={referenceFieldRef}
                placeholder="Ex.: ABC1D23"
                value={reference}
                onChange={(event) => setReference(event.target.value)}
                className="w-full rounded-lg border border-line bg-white px-3 py-2.5 text-base normal-case text-ink focus:border-brand focus:outline-none"
              />
            </label>
          )}

          {step === 4 && (
            <label className="grid gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
              Valor
              <input
                ref={amountFieldRef}
                type="number"
                min="0"
                step="0.01"
                required
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                className="w-full rounded-lg border border-line bg-white px-3 py-2.5 text-base normal-case text-ink focus:border-brand focus:outline-none"
              />
            </label>
          )}

          {step === 5 && (
            <label className="grid gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
              Já foi feito?
              <select
                ref={statusFieldRef}
                value={status}
                onChange={(event) => setStatus(event.target.value as "A fazer" | "Feito")}
                className="w-full rounded-lg border border-line bg-white px-3 py-2.5 text-base normal-case text-ink focus:border-brand focus:outline-none"
              >
                <option value="A fazer">A fazer</option>
                <option value="Feito">Feito</option>
              </select>
            </label>
          )}

          {step === 6 && (
            <label className="grid gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
              Observações
              <input
                ref={notesFieldRef}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                className="w-full rounded-lg border border-line bg-white px-3 py-2.5 text-base normal-case text-ink focus:border-brand focus:outline-none"
              />
            </label>
          )}

          {step === 7 && (
            <div className="grid gap-2">
              <h3 className="text-sm font-semibold text-ink">Confirmação</h3>
              {[
                ["Serviço", serviceSearchValue || "-"],
                ["Data", formatDate(date)],
                ["Placa/referência", reference || "-"],
                ["Valor", formatMoney(amount)],
                ...(canMarkDone ? [["Status", status]] : []),
                ...(notes ? [["Observações", notes]] : [])
              ].map(([label, value]) => (
                <div key={label} className="flex items-center justify-between gap-3 rounded-lg bg-surface-2 px-3 py-2 text-sm">
                  <span className="text-muted">{label}</span>
                  <strong className="text-right text-ink">{value}</strong>
                </div>
              ))}
            </div>
          )}

          {message && <p className="mt-3 text-sm text-danger">{message}</p>}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-line p-4">
          <button
            type="button"
            onClick={handleBack}
            className={step === 1 ? "invisible" : "rounded-xl border border-line bg-surface px-4 py-2 text-sm font-semibold text-ink"}
          >
            Voltar
          </button>
          <button
            ref={nextButtonRef}
            type="button"
            disabled={submitting}
            onClick={handleNext}
            className="rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            {step === STEP_COUNT ? "Salvar" : "Continuar"}
          </button>
        </div>
      </div>
    </dialog>
  );
}
