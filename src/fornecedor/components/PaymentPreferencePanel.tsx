import { useEffect, useState, type FormEvent, type KeyboardEvent } from "react";

import { formatMoney } from "@/fornecedor/format";
import { openForPayable, supplierPreferencesOf } from "@/fornecedor/grouping";
import type { SupplierPayableItem, SupplierPaymentItem, SupplierPaymentPreferencePayload } from "@/fornecedor/types";

const METHODS = ["PIX", "Transferência", "Dinheiro", "Outro"];

interface PaymentPreferencePanelProps {
  payables: SupplierPayableItem[];
  payments: SupplierPaymentItem[];
  onAdd: (payload: SupplierPaymentPreferencePayload) => Promise<void>;
  onRemove: (payableId: string, preferenceId: string) => void;
}

export function PaymentPreferencePanel({ payables, payments, onAdd, onRemove }: PaymentPreferencePanelProps) {
  const payable = payables.find((item) => openForPayable(item, payments) > 0.001) || payables[0] || null;

  const [method, setMethod] = useState("PIX");
  const [pixKey, setPixKey] = useState("");
  const [holder, setHolder] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const preferences = payable ? supplierPreferencesOf(payable) : [];
  const openAmount = payable ? openForPayable(payable, payments) : 0;
  const requestedTotal = preferences.reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const remaining = Math.max(0, openAmount - requestedTotal);

  useEffect(() => {
    setMethod("PIX");
    setPixKey("");
    setHolder("");
    setAmount(remaining > 0.001 ? remaining.toFixed(2) : "");
    setNote("");
    setMessage(
      remaining > 0.001
        ? `Saldo ainda disponível para solicitação: ${formatMoney(remaining)}.`
        : preferences.length
          ? "Todo o saldo já foi distribuído entre as formas informadas."
          : "Esta conta já está quitada."
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payable?.id, remaining]);

  if (!payable) return null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setMessage("Salvando...");
    try {
      await onAdd({ payableId: payable!.id, method, pixKey, holder, amount, note });
      setMessage("Forma de recebimento adicionada com segurança.");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
      setSubmitting(false);
    }
  }

  // Regra do sistema: Enter passa para o proximo campo e so envia no ultimo
  // (mesmo comportamento do portal antigo).
  function handleFormKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    const target = event.target as HTMLElement;
    if (event.key !== "Enter" || event.shiftKey || target.tagName === "BUTTON") return;
    event.preventDefault();
    const form = event.currentTarget;
    const fields = Array.from(form.querySelectorAll<HTMLElement>("input, select, textarea")).filter(
      (field) => !(field as HTMLInputElement).disabled && field.offsetParent !== null
    );
    const index = fields.indexOf(target);
    if (index < 0) return;
    const next = fields[index + 1];
    if (next) next.focus();
    else form.requestSubmit();
  }

  return (
    <section className="rounded-2xl border border-line bg-surface p-5">
      <span className="text-[11px] font-bold uppercase tracking-wide text-muted">Recebimento seguro</span>
      <h3 className="mt-1 text-sm font-semibold text-ink">Como deseja receber?</h3>
      <p className="mt-1 text-xs text-muted">
        Informe os dados para o administrador realizar o pagamento. Nenhuma baixa é feita automaticamente. Você pode
        adicionar mais de uma forma, dividindo o valor entre elas.
      </p>

      {preferences.length > 0 && (
        <div className="mt-4 grid gap-2">
          {preferences.map((preference) => {
            const details = [
              preference.holder && `Titular: ${preference.holder}`,
              preference.pixKey && `PIX: ${preference.pixKey}`,
              preference.note
            ]
              .filter(Boolean)
              .join(" · ");
            return (
              <div
                key={preference.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-2 px-4 py-2.5"
              >
                <div>
                  <strong className="text-sm text-ink">
                    {preference.method} · {formatMoney(preference.amount)}
                  </strong>
                  {details && <span className="block text-xs text-muted">{details}</span>}
                </div>
                <span className="text-xs text-muted">
                  {preference.updatedAt ? new Date(preference.updatedAt).toLocaleDateString("pt-BR") : ""}
                </span>
                <button
                  type="button"
                  onClick={() => onRemove(payable.id, preference.id)}
                  className="rounded-lg border border-[var(--red)] px-3 py-1.5 text-xs font-semibold text-[var(--red)] hover:bg-[#fdecea]"
                >
                  Remover
                </button>
              </div>
            );
          })}
        </div>
      )}

      <form className="mt-4 grid gap-3" onSubmit={handleSubmit} onKeyDown={handleFormKeyDown}>
        <label className="grid gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
          Forma de recebimento
          <select
            value={method}
            onChange={(event) => setMethod(event.target.value)}
            className="w-full rounded-lg border border-line bg-white px-3 py-2.5 text-base normal-case text-ink focus:border-brand focus:outline-none"
          >
            {METHODS.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
        {method === "PIX" && (
          <label className="grid gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
            Chave PIX
            <input
              value={pixKey}
              onChange={(event) => setPixKey(event.target.value)}
              placeholder="CPF, CNPJ, e-mail, telefone ou chave aleatória"
              required
              className="w-full rounded-lg border border-line bg-white px-3 py-2.5 text-base normal-case text-ink focus:border-brand focus:outline-none"
            />
          </label>
        )}
        <label className="grid gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
          Nome do titular
          <input
            value={holder}
            onChange={(event) => setHolder(event.target.value)}
            placeholder="Titular da conta ou chave"
            className="w-full rounded-lg border border-line bg-white px-3 py-2.5 text-base normal-case text-ink focus:border-brand focus:outline-none"
          />
        </label>
        <label className="grid gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
          Valor solicitado
          <input
            type="number"
            min="0.01"
            step="0.01"
            max={remaining.toFixed(2)}
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            required
            className="w-full rounded-lg border border-line bg-white px-3 py-2.5 text-base normal-case text-ink focus:border-brand focus:outline-none"
          />
        </label>
        <label className="grid gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
          Observação
          <input
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Informação adicional para o pagamento"
            className="w-full rounded-lg border border-line bg-white px-3 py-2.5 text-base normal-case text-ink focus:border-brand focus:outline-none"
          />
        </label>
        <p className="text-xs text-muted">Seus dados serão usados somente para esta solicitação de pagamento.</p>
        <button
          type="submit"
          disabled={submitting || remaining <= 0.001}
          className="rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
        >
          {submitting ? "Salvando..." : "Adicionar forma de recebimento"}
        </button>
        {message && <p aria-live="polite" className="text-xs text-muted">{message}</p>}
      </form>
    </section>
  );
}
