/**
 * Dialogo "Registrar pagamento" em React. Mesmos campos, mesmas classes de CSS e mesmo
 * Enter-avanca do #paymentDialog antigo; a gravacao e a mesma (window.savePayment).
 * Desktop: formulario completo. Celular/tablet (<=1024px): etapa a etapa em 6 passos,
 * igual ao paymentWizard (createDialogWizard) do app.js.
 */
import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import {
  app,
  adminState,
  findClient,
  formatMoney,
  type BillingRecord,
  type PaymentRecord
} from "@/adminDialogs/bridge";
import {
  WizardChoice,
  WizardNav,
  WizardProgress,
  WizardSummary,
  firstStepField,
  isWizardScreen,
  stepClass
} from "@/shared/wizard";

export interface PaymentOpenArgs {
  key: number;
  item: PaymentRecord | null;
  billing: BillingRecord | null;
  mode: string;
}

const STEP_COUNT = 6;
type FieldName = "clientSearch" | "date" | "amount" | "method" | "note";
const FIELD_STEP: Record<FieldName, number> = { clientSearch: 1, date: 2, amount: 3, method: 4, note: 5 };
const DESKTOP_ORDER: FieldName[] = ["clientSearch", "amount", "method", "note"];

export function PaymentDialog({ args, onClosed }: { args: PaymentOpenArgs; onClosed: () => void }) {
  const { item, billing, mode } = args;
  const isEdit = Boolean(item);
  const initialClientId = item?.clientId || billing?.clientId || "";
  const today = app.localDateKey(new Date());

  const [clientId, setClientId] = useState(initialClientId);
  const [clientSearch, setClientSearch] = useState(app.clientOptionLabel(app.clientById(initialClientId)));
  const [billingId, setBillingId] = useState(item ? item.billingId || "" : billing?.id || "");
  const [hint, setHint] = useState(() => (billing && !item ? app.paymentPresetBillingHint(billing) : ""));
  const [date, setDate] = useState(item?.date || today);
  const [dateChoice, setDateChoice] = useState((item?.date || today) === today ? "today" : "");
  const [amount, setAmount] = useState(
    item ? Number(item.amount).toFixed(2) : billing && mode === "full" ? app.billingOpenAmount(billing).toFixed(2) : ""
  );
  const [method, setMethod] = useState(item?.method || "");
  const [note, setNote] = useState(item?.note || "");
  const [wizard] = useState(isWizardScreen);
  const [step, setStep] = useState(1);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const nextButtonRef = useRef<HTMLButtonElement>(null);

  const state = adminState();
  const methods = state.paymentMethods.filter((entry) => entry.active);
  // Forma gravada que nao esta mais ativa continua aparecendo para nao se perder na edicao.
  const methodNames = [...new Set([...methods.map((entry) => entry.name), ...(method ? [method] : [])])];

  useEffect(() => {
    dialogRef.current?.showModal();
    if (!wizard) setTimeout(() => focusField("clientSearch"), 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!wizard) return;
    const timer = setTimeout(() => {
      const container = formRef.current?.querySelector(`.wizard-step[data-step="${step}"]`);
      const target = container ? firstStepField(container) : null;
      (target || nextButtonRef.current)?.focus({ preventScroll: true });
    }, 0);
    return () => clearTimeout(timer);
  }, [step, wizard]);

  function field(name: FieldName) {
    return (formRef.current?.elements.namedItem(name) as HTMLElement | null) || null;
  }

  function focusField(name: FieldName) {
    const element = field(name);
    if (!element) return;
    element.focus();
    element.scrollIntoView({ block: "nearest" });
  }

  function close() {
    dialogRef.current?.close();
  }

  // Pagamento NOVO: a cobranca vinculada segue o cliente (a ultima com saldo). Quando o pagamento
  // parte de uma cobranca especifica (Baixa parcial/Quitar), ela fica enquanto o cliente for o dela.
  // Editar nunca troca a cobranca.
  function billingFor(nextClientId: string): { billingId: string; text: string } {
    if (isEdit) return { billingId: item?.billingId || "", text: "" };
    if (billing && nextClientId === billing.clientId) return { billingId: billing.id, text: app.paymentPresetBillingHint(billing) };
    return app.paymentBillingHintFor(nextClientId);
  }

  function applyClient(nextId: string) {
    if (nextId === clientId) return;
    setClientId(nextId);
    const result = billingFor(nextId);
    setBillingId(result.billingId);
    setHint(result.text);
  }

  function syncClient(value: string) {
    const match = findClient(value);
    applyClient(match?.id || "");
    return match;
  }

  function resolveClientOnEnter() {
    const match = syncClient(clientSearch);
    if (match) setClientSearch(app.clientOptionLabel(match));
    return match;
  }

  function showField(name: FieldName) {
    if (wizard && FIELD_STEP[name] !== step) setStep(FIELD_STEP[name]);
    setTimeout(() => focusField(name), 30);
  }

  function save() {
    const match = syncClient(clientSearch);
    const result = app.savePayment({
      paymentId: item?.id || "",
      billingId: match ? billingFor(match.id).billingId : billingId,
      clientId: match?.id || "",
      date,
      amount,
      method,
      note
    }, { onCommitted: close });
    if (!result.ok) {
      app.showAppAlert(result.error, { type: "warning" });
      if (result.field) showField(result.field as FieldName);
    }
  }

  // --- Etapas (mesmas validacoes do paymentWizard) ---
  function validateStep(current: number) {
    if (current === 1) {
      const match = syncClient(clientSearch);
      if (!match) {
        app.showAppAlert("Selecione um cliente válido da lista.", { type: "warning" });
        showField("clientSearch");
        return false;
      }
      setClientSearch(app.clientOptionLabel(match));
    }
    if (current === 3 && (amount === "" || Number(amount) <= 0)) {
      app.showAppAlert("Informe o valor recebido.", { type: "warning" });
      showField("amount");
      return false;
    }
    return true;
  }

  function wizardNext() {
    if (step >= STEP_COUNT) { save(); return; }
    if (validateStep(step)) setStep(step + 1);
  }

  function wizardBack() {
    if (step <= 1) close();
    else setStep(step - 1);
  }

  function focusNextLater() {
    setTimeout(() => nextButtonRef.current?.focus(), 0);
  }

  // Enter: no desktop avanca campo a campo (pulando a data) e salva no ultimo; no etapa a etapa
  // avanca a etapa. O Enter generico do app.js (document keydown) nao age aqui.
  function onKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key !== "Enter" || event.shiftKey) return;
    const target = event.target as HTMLInputElement;
    if (target.tagName === "BUTTON") return;
    event.preventDefault();
    event.stopPropagation();
    const name = target.name as FieldName;
    if (name === "clientSearch") resolveClientOnEnter();
    if (wizard) { wizardNext(); return; }
    const next = DESKTOP_ORDER[DESKTOP_ORDER.indexOf(name) + 1];
    if (next) focusField(next);
    else formRef.current?.requestSubmit();
  }

  const client = app.clientById(clientId);

  return (
    <dialog ref={dialogRef} id="rdPaymentDialog" className="rd-payment-dialog" onClose={onClosed}>
      <form
        ref={formRef}
        method="dialog"
        className={wizard ? "wizard-mode" : undefined}
        onKeyDown={onKeyDown}
        onSubmit={(event) => { event.preventDefault(); if (wizard) wizardNext(); else save(); }}
      >
        <div className="dialog-heading">
          <h2>{isEdit ? "Editar pagamento" : "Registrar pagamento"}</h2>
          <button className="icon-button" type="button" aria-label="Fechar" onClick={close}>×</button>
        </div>
        {wizard && <WizardProgress step={step} total={STEP_COUNT} />}

        <div {...stepClass(wizard, 1, step)}>
          {wizard && <h3 className="wizard-step-title">Cliente</h3>}
          <label>Cliente
            <input
              name="clientSearch"
              type="search"
              list="rdPaymentClientOptions"
              autoComplete="off"
              required
              placeholder="Digite parte do nome"
              value={clientSearch}
              onChange={(event) => { setClientSearch(event.target.value); syncClient(event.target.value); }}
            />
          </label>
          <datalist id="rdPaymentClientOptions">
            {state.clients.map((option) => <option key={option.id} value={app.clientOptionLabel(option)} />)}
          </datalist>
        </div>

        <div {...stepClass(wizard, 2, step)}>
          {wizard && (
            <>
              <h3 className="wizard-step-title">Data</h3>
              <WizardChoice
                options={[{ value: "today", label: "Hoje" }, { value: "pick", label: "Outra data" }]}
                value={dateChoice === "today" && date !== today ? "" : dateChoice}
                onChoose={(value) => {
                  setDateChoice(value);
                  if (value === "today") { setDate(today); focusNextLater(); }
                  else setTimeout(() => focusField("date"), 0);
                }}
              />
            </>
          )}
          <label>Data<input name="date" type="date" required value={date} onChange={(event) => setDate(event.target.value)} /></label>
        </div>

        <div {...stepClass(wizard, 3, step)}>
          {wizard && <h3 className="wizard-step-title">Valor</h3>}
          <label>Valor recebido
            <input name="amount" type="number" min="0.01" step="0.01" required={!wizard} value={amount} onChange={(event) => setAmount(event.target.value)} />
          </label>
          {hint && <p className="hint">{hint}</p>}
        </div>

        <div {...stepClass(wizard, 4, step)}>
          {wizard ? (
            <>
              <h3 className="wizard-step-title">Forma de pagamento</h3>
              {methodNames.length
                ? <WizardChoice options={methodNames.map((name) => ({ value: name, label: name }))} value={method} onChoose={(value) => { setMethod(value); focusNextLater(); }} />
                : <span className="field-hint">Nenhuma forma de pagamento cadastrada.</span>}
            </>
          ) : (
            <label>Forma de pagamento
              <select name="method" value={method} onChange={(event) => setMethod(event.target.value)}>
                <option value="">Não informada</option>
                {methodNames.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            </label>
          )}
        </div>

        <div {...stepClass(wizard, 5, step)}>
          {wizard && <h3 className="wizard-step-title">Observação</h3>}
          <label>Observação<input name="note" placeholder="Ex.: PIX parcial" value={note} onChange={(event) => setNote(event.target.value)} /></label>
        </div>

        {/* No desktop fica vazio, como no antigo (mantem o mesmo espaco antes dos botoes). */}
        <div {...stepClass(wizard, 6, step)}>
          {wizard && <h3 className="wizard-step-title">Confirmação</h3>}
          {wizard && step === STEP_COUNT && (
              <WizardSummary rows={[
                ["Cliente", app.clientOptionLabel(client) || "-"],
                ["Data", app.formatDate(date)],
                ["Valor", formatMoney(Number(amount || 0))],
                ["Forma", method || "Não informada"],
                note ? ["Observação", note] : null
              ]} />
          )}
        </div>

        {!wizard && (
          <div className="dialog-actions">
            <button className="secondary" type="button" onClick={close}>Cancelar</button>
            <button className="primary" type="submit">Dar baixa</button>
          </div>
        )}
      </form>
      {wizard && <WizardNav ref={nextButtonRef} step={step} total={STEP_COUNT} lastLabel="Dar baixa" onBack={wizardBack} onNext={wizardNext} />}
    </dialog>
  );
}
