/**
 * Dialogos "Gerar cobranca" (Fechar periodo) e "Gerar cobrancas em lote" (Gerar para todos) em
 * React. Mesmos campos, mesmas classes de CSS e mesmo Enter-avanca dos #billingDialog /
 * #billingBatchDialog antigos; a gravacao e a mesma (window.generateBilling/generateBillingBatch).
 * Desktop: formulario completo. Celular/tablet (<=1024px): etapa a etapa, igual ao
 * billingWizard/billingBatchWizard (createDialogWizard) do app.js.
 */
import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import { app, adminState, findClient } from "@/adminDialogs/bridge";
import {
  WizardChoice,
  WizardNav,
  WizardProgress,
  WizardSummary,
  firstStepField,
  focusNextFormField,
  isWizardScreen,
  stepClass
} from "@/shared/wizard";

export interface BillingOpenArgs {
  key: number;
  batch: boolean;
}

type StepKey = "client" | "period" | "methods" | "history" | "confirm";

export function BillingDialog({ args, onClosed }: { args: BillingOpenArgs; onClosed: () => void }) {
  const { batch } = args;
  const steps: StepKey[] = batch ? ["period", "methods", "history", "confirm"] : ["client", "period", "methods", "history", "confirm"];
  const stepCount = steps.length;
  const stepNumber = (key: StepKey) => steps.indexOf(key) + 1;
  const idleLabel = batch ? "Gerar para todos" : "Fechar período";
  const workingLabel = batch ? "Criando cobranças..." : "Gerando acesso...";

  // Datas iniciais iguais ao antigo: lote = semana operacional atual; individual = hoje (setDefaultDates).
  const [initialPeriod] = useState(() => {
    if (batch) return app.currentOperationalWeek();
    const today = app.localDateKey(new Date());
    return { startDate: today, endDate: today };
  });
  const state = adminState();
  const activeMethods = state.paymentMethods.filter((method) => method.active);

  const [clientId, setClientId] = useState("");
  const [clientSearch, setClientSearch] = useState("");
  const [startDate, setStartDate] = useState(initialPeriod.startDate);
  const [endDate, setEndDate] = useState(initialPeriod.endDate);
  const [methodIds, setMethodIds] = useState<string[]>(() => activeMethods.map((method) => method.id));
  const [cardSurcharge, setCardSurcharge] = useState(false);
  const [historyEnabled, setHistoryEnabled] = useState(false);
  const [working, setWorking] = useState(false);
  const busy = useRef(false);
  const [wizard] = useState(isWizardScreen);
  const [step, setStep] = useState(1);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const nextButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    dialogRef.current?.showModal();
    if (!wizard) setTimeout(() => firstField()?.focus(), 0);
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

  function firstField() {
    return formRef.current ? firstStepField(formRef.current) : null;
  }

  function close() {
    if (busy.current) return;
    dialogRef.current?.close();
  }

  function syncClient(value: string) {
    const match = findClient(value);
    setClientId(match?.id || "");
    return match;
  }

  function toggleMethod(id: string, checked: boolean) {
    setMethodIds((current) => (checked ? [...new Set([...current, id])] : current.filter((item) => item !== id)));
  }

  function focusClient() {
    if (wizard && step !== 1) setStep(1);
    setTimeout(() => (formRef.current?.elements.namedItem("clientSearch") as HTMLElement | null)?.focus(), 30);
  }

  async function save() {
    if (busy.current) return;
    busy.current = true;
    const match = batch ? null : syncClient(clientSearch);
    // Mesma ordem das formas na tela (a ordem do antigo, pela lista de formas ativas).
    const orderedMethodIds = activeMethods.map((method) => method.id).filter((id) => methodIds.includes(id));
    const input = { startDate, endDate, paymentMethodIds: orderedMethodIds, cardSurcharge, historyEnabled };
    const options = { onWorking: () => setWorking(true), onCommitted: () => { busy.current = false; dialogRef.current?.close(); } };
    try {
      const result = batch
        ? await app.generateBillingBatch(input, options)
        : await app.generateBilling({ clientId: match?.id || "", ...input }, options);
      if (!result.ok && result.error) {
        app.showAppAlert(result.error, { type: "warning" });
        if (result.field === "clientSearch") focusClient();
      }
    } finally {
      busy.current = false;
      setWorking(false);
    }
  }

  // --- Etapas (mesmas validacoes do billingWizard/billingBatchWizard) ---
  function validateStep(current: number) {
    const key = steps[current - 1];
    if (key === "client") {
      const match = syncClient(clientSearch);
      if (!match) {
        app.showAppAlert("Selecione um cliente válido da lista.", { type: "warning" });
        focusClient();
        return false;
      }
      setClientSearch(app.clientOptionLabel(match));
    }
    if (key === "period") {
      if (!startDate || !endDate) {
        app.showAppAlert("Informe o período (data inicial e final).", { type: "warning" });
        return false;
      }
      if (endDate < startDate) {
        app.showAppAlert("A data final deve ser igual ou depois da data inicial.", { type: "warning" });
        return false;
      }
    }
    if (key === "methods" && !methodIds.length) {
      app.showAppAlert("Selecione pelo menos uma forma de pagamento.", { type: "warning" });
      return false;
    }
    return true;
  }

  function wizardNext() {
    if (step >= stepCount) { save(); return; }
    if (validateStep(step)) setStep(step + 1);
  }

  function wizardBack() {
    if (step <= 1) close();
    else setStep(step - 1);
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
    if (wizard) { wizardNext(); return; }
    if (formRef.current) focusNextFormField(formRef.current, target);
  }

  const client = app.clientById(clientId);
  const summaryRows: Array<[string, string] | null> = [
    batch ? null : ["Cliente", app.clientOptionLabel(client) || "-"],
    ["Período", `${app.formatDate(startDate)} a ${app.formatDate(endDate)}`],
    ["Formas de pagamento", `${methodIds.length} selecionada(s)`],
    ["Consulta anterior", historyEnabled ? "Sim" : "Não"]
  ];
  const stepProps = (key: StepKey) => stepClass(wizard, stepNumber(key), step);
  const methodsTitle = batch ? "Formas de pagamento das cobranças" : "Formas de pagamento desta cobrança";
  const historyLabel = batch ? "Permitir consulta de cobranças anteriores" : "Permitir que o cliente consulte cobranças anteriores";
  const batchHint = "Serão incluídos somente clientes com serviços ainda não cobrados no período.";

  return (
    <dialog ref={dialogRef} id={batch ? "rdBillingBatchDialog" : "rdBillingDialog"} className="rd-billing-dialog" onClose={onClosed} onCancel={(event) => { if (busy.current) event.preventDefault(); }}>
      <form
        ref={formRef}
        method="dialog"
        className={wizard ? "wizard-mode" : undefined}
        onKeyDown={onKeyDown}
        onSubmit={(event) => { event.preventDefault(); if (wizard) wizardNext(); else save(); }}
      >
        <div className="dialog-heading">
          <h2>{batch ? "Gerar cobranças em lote" : "Gerar cobrança"}</h2>
          <button className="icon-button" type="button" aria-label="Fechar" onClick={close}>×</button>
        </div>
        {wizard && <WizardProgress step={step} total={stepCount} />}

        {!batch && (
          <div {...stepProps("client")}>
            {wizard && <h3 className="wizard-step-title">Cliente</h3>}
            <label>Cliente
              <input
                name="clientSearch"
                type="search"
                list="rdBillingClientOptions"
                autoComplete="off"
                required
                placeholder="Digite parte do nome"
                value={clientSearch}
                onChange={(event) => { setClientSearch(event.target.value); syncClient(event.target.value); }}
              />
            </label>
            <datalist id="rdBillingClientOptions">
              {state.clients.map((option) => <option key={option.id} value={app.clientOptionLabel(option)} />)}
            </datalist>
          </div>
        )}

        <div {...stepProps("period")}>
          {wizard && <h3 className="wizard-step-title">Período</h3>}
          {wizard && batch && <p className="hint">{batchHint}</p>}
          <label>Data inicial<input name="startDate" type="date" required value={startDate} onChange={(event) => setStartDate(event.target.value)} /></label>
          <label>Data final<input name="endDate" type="date" required value={endDate} onChange={(event) => setEndDate(event.target.value)} /></label>
        </div>

        <div {...stepProps("methods")}>
          {wizard && <h3 className="wizard-step-title">Formas de pagamento</h3>}
          <fieldset className="method-selector">
            <legend>{methodsTitle}</legend>
            <div>
              {activeMethods.length ? activeMethods.map((method) => (
                <label key={method.id} className="checkbox-label">
                  <input
                    type="checkbox"
                    name="paymentMethodId"
                    value={method.id}
                    checked={methodIds.includes(method.id)}
                    onChange={(event) => toggleMethod(method.id, event.target.checked)}
                  />
                  {method.name} ({method.type})
                </label>
              )) : <p className="meta">Cadastre uma forma de pagamento ativa.</p>}
            </div>
            <label className="checkbox-label">
              <input name="cardSurcharge" type="checkbox" checked={cardSurcharge} onChange={(event) => setCardSurcharge(event.target.checked)} />
              Aplicar acréscimo de 8% no pagamento via Mercado Pago (cartão/outras formas)
            </label>
          </fieldset>
        </div>

        <div {...stepProps("history")}>
          {wizard ? (
            <>
              <h3 className="wizard-step-title">Consulta de cobranças anteriores</h3>
              <WizardChoice
                options={[{ value: "1", label: "Sim" }, { value: "0", label: "Não" }]}
                value={historyEnabled ? "1" : "0"}
                onChoose={(value) => { setHistoryEnabled(value === "1"); setTimeout(() => nextButtonRef.current?.focus(), 0); }}
              />
            </>
          ) : (
            <label className="checkbox-label">
              <input name="historyEnabled" type="checkbox" checked={historyEnabled} onChange={(event) => setHistoryEnabled(event.target.checked)} />
              {historyLabel}
            </label>
          )}
        </div>

        {/* No desktop fica vazio, como no antigo (mesmo espaco antes do aviso e dos botoes). */}
        <div {...stepProps("confirm")}>
          {wizard && <h3 className="wizard-step-title">Confirmação</h3>}
          {wizard && step === stepCount && <WizardSummary rows={summaryRows} />}
        </div>

        {!batch && <p className="hint">Será criada uma cobrança com identificador e senha novos. O acesso anterior será invalidado.</p>}
        {batch && !wizard && <p className="hint">{batchHint}</p>}

        {!wizard && (
          <div className="dialog-actions">
            <button className="secondary" type="button" disabled={working} onClick={close}>Cancelar</button>
            <button className="primary" type="submit" disabled={working}>{working ? workingLabel : idleLabel}</button>
          </div>
        )}
      </form>
      {wizard && (
        <WizardNav
          ref={nextButtonRef}
          step={step}
          total={stepCount}
          busy={working}
          busyLabel={workingLabel}
          lastLabel={idleLabel}
          onBack={wizardBack}
          onNext={wizardNext}
        />
      )}
    </dialog>
  );
}
