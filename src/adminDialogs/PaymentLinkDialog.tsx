/**
 * "Gerar link de pagamento" (Mercado Pago, #paymentLinkDialog) em React. Mesmos campos, classes de
 * CSS e Enter do dialogo antigo; a geracao e a mesma (window.generatePaymentLink). Desktop:
 * formulario completo. Celular/tablet (<=1024px): etapa a etapa em 3 passos (paymentLinkWizard).
 */
import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import { app, formatMoney, findClient } from "@/adminDialogs/bridge";
import {
  WizardNav,
  WizardProgress,
  WizardSummary,
  firstStepField,
  focusNextFormField,
  isWizardScreen,
  stepClass
} from "@/shared/wizard";

export interface PaymentLinkOpenArgs { key: number }

const STEP_COUNT = 3;

export function PaymentLinkDialog({ onClosed }: { args: PaymentLinkOpenArgs; onClosed: () => void }) {
  const [clientId, setClientId] = useState("");
  const [clientSearch, setClientSearch] = useState("");
  const [amount, setAmount] = useState("");
  const [resultUrl, setResultUrl] = useState("");
  const [working, setWorking] = useState(false);
  const busy = useRef(false);
  const [wizard] = useState(isWizardScreen);
  const [step, setStep] = useState(1);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const nextButtonRef = useRef<HTMLButtonElement>(null);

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

  const focusField = (name: string) => (formRef.current?.elements.namedItem(name) as HTMLElement | null)?.focus();
  const close = () => dialogRef.current?.close();
  const fieldStep = (name: string) => (name === "clientSearch" ? 1 : 2);
  const showField = (name: string) => {
    if (wizard && fieldStep(name) !== step) setStep(fieldStep(name));
    setTimeout(() => focusField(name), 30);
  };

  function syncClient(value: string) {
    const match = findClient(value);
    setClientId(match?.id || "");
    return match;
  }

  async function generate() {
    if (busy.current) return;
    const match = syncClient(clientSearch);
    busy.current = true;
    if (match && amount !== "" && Number(amount) > 0) setWorking(true);
    try {
      const result = await app.generatePaymentLink({ clientId: match?.id || "", amount });
      if (result.ok) setResultUrl(result.url);
      else {
        app.showAppAlert(result.error, { type: result.kind });
        if (result.field) showField(result.field);
      }
    } finally {
      busy.current = false;
      setWorking(false);
    }
  }

  function next() {
    if (step >= STEP_COUNT) { generate(); return; }
    if (step === 1) {
      const match = syncClient(clientSearch);
      if (!match) {
        app.showAppAlert("Selecione um cliente válido da lista.", { type: "warning" });
        showField("clientSearch");
        return;
      }
      setClientSearch(app.clientOptionLabel(match));
    }
    if (step === 2 && (amount === "" || Number(amount) <= 0)) {
      app.showAppAlert("Informe um valor válido.", { type: "warning" });
      showField("amount");
      return;
    }
    setStep(step + 1);
  }

  function onKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key !== "Enter" || event.shiftKey) return;
    const target = event.target as HTMLInputElement;
    if (target.tagName === "BUTTON") return;
    event.preventDefault();
    event.stopPropagation();
    if (target.name === "clientSearch") {
      const match = syncClient(clientSearch);
      if (match) setClientSearch(app.clientOptionLabel(match));
    }
    if (wizard) { next(); return; }
    if (formRef.current) focusNextFormField(formRef.current, target);
  }

  const client = app.clientById(clientId);

  return (
    <dialog ref={dialogRef} id="rdPaymentLinkDialog" className="rd-payment-link-dialog" onClose={onClosed}>
      <form
        ref={formRef}
        method="dialog"
        noValidate
        className={wizard ? "wizard-mode" : undefined}
        onKeyDown={onKeyDown}
        onSubmit={(event) => { event.preventDefault(); if (wizard) next(); else generate(); }}
      >
        <div className="dialog-heading">
          <h2>Gerar link de pagamento</h2>
          <button className="icon-button" type="button" aria-label="Fechar" onClick={close}>×</button>
        </div>
        {!wizard && (
          <p className="meta">Gera um link de pagamento do Mercado Pago para o cliente pagar antes mesmo de existir cobrança. O valor pago fica registrado em Pagamentos como crédito, a ser abatido na próxima cobrança.</p>
        )}
        {wizard && <WizardProgress step={step} total={STEP_COUNT} />}

        <div {...stepClass(wizard, 1, step)}>
          {wizard && <h3 className="wizard-step-title">Cliente</h3>}
          <label>Cliente
            <input
              name="clientSearch"
              type="search"
              list="rdPaymentLinkClientOptions"
              autoComplete="off"
              required
              placeholder="Digite parte do nome"
              value={clientSearch}
              onChange={(event) => { setClientSearch(event.target.value); syncClient(event.target.value); }}
            />
          </label>
          <datalist id="rdPaymentLinkClientOptions">
            {(app.getAppState() as { clients: Array<import("@/types/global").Client> }).clients.map((option) => <option key={option.id} value={app.clientOptionLabel(option)} />)}
          </datalist>
        </div>

        <div {...stepClass(wizard, 2, step)}>
          {wizard && <h3 className="wizard-step-title">Valor</h3>}
          <label>Valor a cobrar<input name="amount" type="number" min="0.01" step="0.01" required={!wizard} value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
        </div>

        <div {...stepClass(wizard, 3, step)}>
          {wizard && <h3 className="wizard-step-title">Confirmação</h3>}
          {wizard && step === STEP_COUNT && (
            <WizardSummary rows={[["Cliente", app.clientOptionLabel(client) || "-"], ["Valor", formatMoney(Number(amount || 0))]]} />
          )}
          {resultUrl && (
            <div className="tracking-access-result" aria-live="polite">
              <strong>Link gerado</strong>
              <div className="tracking-access-credentials">
                <span><small>Link</small><strong>{resultUrl}</strong></span>
              </div>
              <div className="tracking-access-actions">
                <button className="secondary" type="button" onClick={() => app.copyText(resultUrl, "Link de pagamento")}>Copiar link</button>
                <button className="secondary" type="button" onClick={() => app.sharePaymentLinkViaWhatsApp(clientId, resultUrl)}>Enviar por WhatsApp</button>
              </div>
              <button className="primary full" type="button" onClick={close}>Fechar</button>
            </div>
          )}
        </div>

        {!wizard && (
          <div className="dialog-actions">
            <button className="secondary" type="button" onClick={close}>Cancelar</button>
            <button className="primary" type="submit" disabled={working}>{working ? "Gerando link..." : "Gerar link"}</button>
          </div>
        )}
      </form>
      {wizard && <WizardNav ref={nextButtonRef} step={step} total={STEP_COUNT} busy={working} busyLabel="Gerando link..." lastLabel="Gerar link" onBack={() => (step <= 1 ? close() : setStep(step - 1))} onNext={next} />}
    </dialog>
  );
}
