/**
 * Dialogo "Acompanhamento do cliente" (#trackingDialog) em React. Mesmos campos, classes de CSS e
 * Enter do dialogo antigo; a geracao e a mesma (window.generateTrackingLink: gera o link, abre o
 * WhatsApp). O resultado (link, identificador, senha, copiar) aparece dentro do dialogo.
 * Desktop: formulario completo. Celular/tablet (<=1024px): 6 passos (trackingWizard).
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

export interface TrackingOpenArgs { key: number; clientId: string }

const STEP_COUNT = 6;
const FIELD_STEP: Record<string, number> = { clientSearch: 1, startDate: 2, endDate: 2 };

interface TrackingResult { url: string; identifier: string; password: string }

export function TrackingDialog({ args, onClosed }: { args: TrackingOpenArgs; onClosed: () => void }) {
  const state = adminState();
  const services = [...state.catalog].sort(
    (a, b) => (Number(a.code) || 999999) - (Number(b.code) || 999999) || a.name.localeCompare(b.name, "pt-BR")
  );
  const [initialWeek] = useState(() => app.currentOperationalWeek());
  const preferred = args.clientId ? app.clientById(args.clientId) : undefined;

  const [clientId, setClientId] = useState(preferred?.id || "");
  const [clientSearch, setClientSearch] = useState(preferred ? app.clientOptionLabel(preferred) : "");
  const [startDate, setStartDate] = useState(initialWeek.startDate);
  const [endDate, setEndDate] = useState(initialWeek.endDate);
  const [validDays, setValidDays] = useState("30");
  const [allowRequests, setAllowRequests] = useState(false);
  const [visibleIds, setVisibleIds] = useState<string[]>(() => services.map((item) => item.id));
  const [result, setResult] = useState<TrackingResult | null>(null);
  const [working, setWorking] = useState(false);
  const busy = useRef(false);
  const [wizard] = useState(isWizardScreen);
  const [step, setStep] = useState(1);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const nextButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    dialogRef.current?.showModal();
    if (!wizard) setTimeout(() => focusField(preferred ? "startDate" : "clientSearch"), 0);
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
  const showField = (name: string) => {
    const target = FIELD_STEP[name] || 1;
    if (wizard && target !== step) setStep(target);
    setTimeout(() => focusField(name), 30);
  };

  function syncClient(value: string) {
    const match = findClient(value);
    setClientId(match?.id || "");
    return match;
  }

  async function generate() {
    if (busy.current) return;
    busy.current = true;
    const match = syncClient(clientSearch);
    if (match && endDate >= startDate) setWorking(true);
    try {
      const outcome = await app.generateTrackingLink({
        clientId: match?.id || "",
        startDate,
        endDate,
        validDays,
        allowRequests,
        visibleServiceIds: services.filter((item) => visibleIds.includes(item.id)).map((item) => item.id)
      });
      if (outcome.ok) setResult({ url: outcome.url, identifier: outcome.identifier, password: outcome.password });
      else {
        app.showAppAlert(outcome.error, { type: outcome.kind });
        if (outcome.field) showField(outcome.field);
      }
    } finally {
      busy.current = false;
      setWorking(false);
    }
  }

  // --- Etapas (mesmas validacoes do trackingWizard) ---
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
    if (current === 2) {
      if (!startDate || !endDate) {
        app.showAppAlert("Informe o período (data inicial e final).", { type: "warning" });
        return false;
      }
      if (endDate < startDate) {
        app.showAppAlert("A data final deve ser igual ou posterior à data inicial.", { type: "warning" });
        return false;
      }
    }
    return true;
  }

  function wizardNext() {
    if (step >= STEP_COUNT) { generate(); return; }
    if (validateStep(step)) setStep(step + 1);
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

  function toggleService(id: string, checked: boolean) {
    setVisibleIds((current) => (checked ? [...new Set([...current, id])] : current.filter((item) => item !== id)));
  }

  const client = app.clientById(clientId);
  const visibleCount = services.filter((item) => visibleIds.includes(item.id)).length;

  return (
    <dialog ref={dialogRef} id="rdTrackingDialog" className="rd-tracking-dialog" onClose={onClosed} onCancel={(event) => { if (busy.current) event.preventDefault(); }}>
      <form
        ref={formRef}
        method="dialog"
        noValidate
        className={wizard ? "wizard-mode" : undefined}
        onKeyDown={onKeyDown}
        onSubmit={(event) => { event.preventDefault(); if (wizard) wizardNext(); else generate(); }}
      >
        <div className="dialog-heading">
          <h2>Acompanhamento do cliente</h2>
          <button className="icon-button" type="button" aria-label="Fechar" onClick={close}>×</button>
        </div>
        {!wizard && (
          <p className="meta">Cria um link de acompanhamento. Quem abrir escolhe entrar sem senha (só Serviços, sem valores) ou com senha (acesso irrestrito, incluindo Financeiro). O identificador/senha ficam guardados para reenviar depois.</p>
        )}
        {wizard && <WizardProgress step={step} total={STEP_COUNT} />}

        <div {...stepClass(wizard, 1, step)}>
          {wizard && <h3 className="wizard-step-title">Cliente</h3>}
          <label>Cliente
            <input
              name="clientSearch"
              type="search"
              list="rdTrackingClientOptions"
              autoComplete="off"
              required
              placeholder="Digite parte do nome"
              value={clientSearch}
              onChange={(event) => { setClientSearch(event.target.value); syncClient(event.target.value); }}
            />
          </label>
          <datalist id="rdTrackingClientOptions">
            {state.clients.map((option) => <option key={option.id} value={app.clientOptionLabel(option)} />)}
          </datalist>
        </div>

        <div {...stepClass(wizard, 2, step)}>
          {wizard && <h3 className="wizard-step-title">Período</h3>}
          <div className="date-pair">
            <label>Data inicial<input name="startDate" type="date" required value={startDate} onChange={(event) => setStartDate(event.target.value)} /></label>
            <label>Data final<input name="endDate" type="date" required value={endDate} onChange={(event) => setEndDate(event.target.value)} /></label>
          </div>
        </div>

        <div {...stepClass(wizard, 3, step)}>
          {wizard && <h3 className="wizard-step-title">Validade do link</h3>}
          <label>Validade do link
            <select name="validDays" value={validDays} onChange={(event) => setValidDays(event.target.value)}>
              <option value="7">7 dias</option>
              <option value="30">30 dias</option>
              <option value="90">90 dias</option>
            </select>
          </label>
        </div>

        <div {...stepClass(wizard, 4, step)}>
          {wizard ? (
            <>
              <h3 className="wizard-step-title">Permitir pedidos on-line?</h3>
              <WizardChoice
                options={[{ value: "1", label: "Sim" }, { value: "0", label: "Não" }]}
                value={allowRequests ? "1" : "0"}
                onChoose={(value) => { setAllowRequests(value === "1"); setTimeout(() => nextButtonRef.current?.focus(), 0); }}
              />
            </>
          ) : (
            <label className="checkbox-label">
              <input name="allowRequests" type="checkbox" checked={allowRequests} onChange={(event) => setAllowRequests(event.target.checked)} />
              Permitir que o cliente envie novos pedidos por este link
            </label>
          )}
        </div>

        <div {...stepClass(wizard, 5, step)}>
          {wizard && <h3 className="wizard-step-title">Serviços visíveis para o cliente</h3>}
          <fieldset className="tracking-access-fieldset">
            <legend>Serviços visíveis para o cliente</legend>
            <div className="tracking-service-toggle-actions">
              <button className="secondary" type="button" onClick={() => setVisibleIds(services.map((item) => item.id))}>Marcar todos</button>
              <button className="secondary" type="button" onClick={() => setVisibleIds([])}>Desmarcar todos</button>
            </div>
            <div className="tracking-service-checklist">
              {services.length ? services.map((item) => (
                <label key={item.id} className="checkbox-label">
                  <input
                    type="checkbox"
                    name="visibleServiceId"
                    value={item.id}
                    checked={visibleIds.includes(item.id)}
                    onChange={(event) => toggleService(item.id, event.target.checked)}
                  />
                  {item.code ? `${item.code} - ${item.name}` : item.name}
                </label>
              )) : <p className="meta">Cadastre serviços no catálogo.</p>}
            </div>
          </fieldset>
        </div>

        <div {...stepClass(wizard, 6, step)}>
          {wizard && <h3 className="wizard-step-title">Confirmação</h3>}
          {wizard && step === STEP_COUNT && (
            <WizardSummary rows={[
              ["Cliente", app.clientOptionLabel(client) || "-"],
              ["Período", `${app.formatDate(startDate)} a ${app.formatDate(endDate)}`],
              ["Validade", `${validDays} dias`],
              ["Pedidos on-line", allowRequests ? "Sim" : "Não"],
              ["Serviços visíveis", `${visibleCount} de ${services.length}`]
            ]} />
          )}
          {result && (
            <div className="tracking-access-result" aria-live="polite">
              <strong>Link gerado</strong>
              <div className="tracking-access-credentials">
                <span><small>Link</small><strong>{result.url}</strong></span>
                <span><small>Identificador</small><strong>{result.identifier}</strong></span>
                <span><small>Senha</small><strong>{result.password}</strong></span>
              </div>
              <div className="tracking-access-actions">
                <button className="secondary" type="button" onClick={() => app.copyText(result.url, "Link")}>Copiar link</button>
                <button className="secondary" type="button" onClick={() => app.copyText(result.identifier, "Identificador")}>Copiar identificador</button>
                <button className="secondary" type="button" onClick={() => app.copyText(result.password, "Senha")}>Copiar senha</button>
              </div>
              <button className="primary full" type="button" onClick={close}>Fechar</button>
            </div>
          )}
          <p className="hint">Um novo link para o mesmo cliente invalidará o anterior (link, identificador e senha). Este link também fica salvo na aba "Links gerados" em Pedido on-line.</p>
        </div>

        {!wizard && (
          <div className="dialog-form-actions">
            <button className="secondary" type="button" disabled={working} onClick={close}>Cancelar</button>
            <button className="primary" type="submit" disabled={working}>{working ? "Gerando link..." : "Gerar e compartilhar"}</button>
          </div>
        )}
      </form>
      {wizard && (
        <WizardNav
          ref={nextButtonRef}
          step={step}
          total={STEP_COUNT}
          busy={working}
          busyLabel="Gerando link..."
          lastLabel="Gerar e compartilhar"
          onBack={() => (step <= 1 ? close() : setStep(step - 1))}
          onNext={wizardNext}
        />
      )}
    </dialog>
  );
}
