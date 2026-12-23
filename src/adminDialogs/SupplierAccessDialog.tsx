/**
 * Dialogo "Link do fornecedor" (#supplierAccessDialog) em React. Mesmos campos, classes de CSS e
 * Enter do dialogo antigo; a geracao e a mesma (supplierModule.generateSupplierAccess). O resultado
 * (link, identificador, senha, copiar, WhatsApp) aparece dentro do dialogo. Desktop: formulario
 * completo. Celular/tablet (<=1024px): 9 passos (supplierAccessWizard).
 */
import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import { app, adminState, supplierModule } from "@/adminDialogs/bridge";
import {
  WizardChoice,
  WizardNav,
  WizardPicker,
  WizardProgress,
  WizardSummary,
  firstStepField,
  focusNextFormField,
  isWizardScreen,
  stepClass
} from "@/shared/wizard";

export interface SupplierAccessOpenArgs { key: number }

const STEP_COUNT = 9;
const YES_NO = [{ value: "1", label: "Sim" }, { value: "0", label: "Não" }];

interface AccessResult { url: string; text: string; identifier: string; password: string; supplierName: string }

export function SupplierAccessDialog({ onClosed }: { args: SupplierAccessOpenArgs; onClosed: () => void }) {
  const mod = supplierModule();
  const state = adminState();
  const week = app.currentOperationalWeek();
  const defaultId = mod.defaultSupplier()?.id || "";

  const [supplierId, setSupplierId] = useState(defaultId);
  const [supplierSearch, setSupplierSearch] = useState(() => mod.supplierOptionLabel(state.suppliers.find((entry) => entry.id === defaultId)));
  const [startDate, setStartDate] = useState(week.startDate);
  const [endDate, setEndDate] = useState(week.endDate);
  const [validDays, setValidDays] = useState("30");
  const [canEdit, setCanEdit] = useState(false);
  const [canMarkDone, setCanMarkDone] = useState(false);
  const [canCancel, setCanCancel] = useState(false);
  const [showLinkedNotes, setShowLinkedNotes] = useState(false);
  const [showEntries, setShowEntries] = useState(true);
  const [result, setResult] = useState<AccessResult | null>(null);
  const [failure, setFailure] = useState("");
  const [buttonLabel, setButtonLabel] = useState("Gerar link");
  const [working, setWorking] = useState(false);
  const busy = useRef(false);
  const [wizard] = useState(isWizardScreen);
  const [step, setStep] = useState(1);
  const [page, setPage] = useState(0);
  const [searchRevealed, setSearchRevealed] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const nextButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    dialogRef.current?.showModal();
    if (!wizard) setTimeout(() => focusField("supplierSearch"), 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!wizard) return;
    const timer = setTimeout(() => {
      const container = formRef.current?.querySelector(`.wizard-step[data-step="${step}"]`);
      const target = container && step !== 1 ? firstStepField(container) : null;
      (target || nextButtonRef.current)?.focus({ preventScroll: true });
    }, 0);
    return () => clearTimeout(timer);
  }, [step, wizard]);

  const focusField = (name: string) => (formRef.current?.elements.namedItem(name) as HTMLElement | null)?.focus();
  const focusNextLater = () => setTimeout(() => nextButtonRef.current?.focus(), 0);
  function close() {
    if (busy.current) return;
    dialogRef.current?.close();
  }

  function syncSupplier(value: string) {
    const match = mod.findSupplierByText(value);
    setSupplierId(match?.id || "");
    return match;
  }

  function showSupplierField() {
    if (wizard && step !== 1) setStep(1);
    setSearchRevealed(true);
    setTimeout(() => focusField("supplierSearch"), 30);
  }

  async function generate() {
    if (busy.current) return;
    const supplier = syncSupplier(supplierSearch);
    if (!supplier) {
      app.showAppAlert("Selecione um fornecedor válido da lista.", { type: "warning" });
      showSupplierField();
      return;
    }
    busy.current = true;
    setWorking(true);
    setFailure("");
    setResult(null);
    try {
      const outcome = await mod.generateSupplierAccess({
        supplierId: supplier.id, startDate, endDate, validDays, canEdit, canMarkDone, canCancel, showLinkedNotes, showEntries
      });
      if (outcome.ok) {
        setResult(outcome);
        setButtonLabel("Gerar novo link");
      } else {
        setFailure(outcome.error);
        setButtonLabel("Tentar novamente");
      }
    } finally {
      busy.current = false;
      setWorking(false);
    }
  }

  function validateStep(current: number) {
    if (current === 1 && !syncSupplier(supplierSearch)) {
      app.showAppAlert("Selecione um fornecedor válido da lista.", { type: "warning" });
      showSupplierField();
      return false;
    }
    if (current === 2) {
      if (!startDate || !endDate) {
        app.showAppAlert("Informe o período (data inicial e final).", { type: "warning" });
        return false;
      }
      if (endDate < startDate) {
        app.showAppAlert("A data final deve ser igual ou depois da data inicial.", { type: "warning" });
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
    if (target.name === "supplierSearch") {
      const match = syncSupplier(supplierSearch);
      if (match) setSupplierSearch(mod.supplierOptionLabel(match));
    }
    if (wizard) { wizardNext(); return; }
    if (formRef.current) focusNextFormField(formRef.current, target);
  }

  const yesNo = (value: boolean) => (value ? "Sim" : "Não");
  const choiceStep = (number: number, title: string, label: string, value: boolean, set: (next: boolean) => void, name: string) => (
    <div {...stepClass(wizard, number, step)}>
      {wizard ? (
        <>
          <h3 className="wizard-step-title">{title}</h3>
          <WizardChoice options={YES_NO} value={value ? "1" : "0"} onChoose={(choice) => { set(choice === "1"); focusNextLater(); }} />
        </>
      ) : (
        <label className="checkbox-label"><input name={name} type="checkbox" checked={value} onChange={(event) => set(event.target.checked)} /> {label}</label>
      )}
    </div>
  );

  return (
    <dialog ref={dialogRef} id="rdSupplierAccessDialog" className="rd-supplier-access-dialog" onClose={onClosed} onCancel={(event) => { if (busy.current) event.preventDefault(); }}>
      <form
        ref={formRef}
        method="dialog"
        noValidate
        className={wizard ? "wizard-mode" : undefined}
        onKeyDown={onKeyDown}
        onSubmit={(event) => { event.preventDefault(); if (wizard) wizardNext(); else generate(); }}
      >
        <div className="dialog-heading">
          <h2>Link do fornecedor</h2>
          <button className="icon-button" type="button" aria-label="Fechar" onClick={close}>×</button>
        </div>
        {!wizard && (
          <p className="meta">Cria um link do fornecedor. Quem abrir escolhe entrar sem senha (só os serviços, sem valores) ou com senha (acesso completo, incluindo contas a pagar e pagamentos). O identificador/senha ficam guardados para reenviar depois.</p>
        )}
        {wizard && <WizardProgress step={step} total={STEP_COUNT} />}

        <div {...stepClass(wizard, 1, step)}>
          {wizard && (
            <>
              <h3 className="wizard-step-title">Fornecedor</h3>
              <WizardPicker
                items={mod.pickerSuppliers()}
                selected={[supplierId]}
                page={page}
                onPage={setPage}
                onPick={(picked) => { setSupplierId(picked.id); setSupplierSearch(picked.label); }}
                onSearch={() => { setSearchRevealed(true); setTimeout(() => focusField("supplierSearch"), 0); }}
              />
            </>
          )}
          {(!wizard || searchRevealed) && (
            <label>Fornecedor
              <input
                name="supplierSearch"
                type="search"
                list="rdSupplierAccessSupplierOptions"
                autoComplete="off"
                required
                placeholder="Digite o nome do fornecedor"
                value={supplierSearch}
                onChange={(event) => { setSupplierSearch(event.target.value); syncSupplier(event.target.value); }}
              />
            </label>
          )}
          <datalist id="rdSupplierAccessSupplierOptions">
            {state.suppliers.map((entry) => <option key={entry.id} value={mod.supplierOptionLabel(entry)} />)}
          </datalist>
        </div>

        <div {...stepClass(wizard, 2, step)}>
          {wizard && <h3 className="wizard-step-title">Período</h3>}
          <div className="date-pair">
            <label>De<input name="startDate" type="date" required value={startDate} onChange={(event) => setStartDate(event.target.value)} /></label>
            <label>Até<input name="endDate" type="date" required value={endDate} onChange={(event) => setEndDate(event.target.value)} /></label>
          </div>
        </div>

        <div {...stepClass(wizard, 3, step)}>
          {wizard && <h3 className="wizard-step-title">Validade</h3>}
          <label>Validade
            <select name="validDays" value={validDays} onChange={(event) => setValidDays(event.target.value)}>
              <option value="30">30 dias</option>
              <option value="60">60 dias</option>
              <option value="90">90 dias</option>
              <option value="120">120 dias</option>
              <option value="180">180 dias</option>
              <option value="indeterminate">Indeterminado (até ser removido)</option>
            </select>
          </label>
        </div>

        {choiceStep(4, "Permitir lançar e alterar serviços?", "Permitir lançar e alterar serviços neste período", canEdit, setCanEdit, "canEdit")}
        {choiceStep(5, "Permitir marcar como feitos?", "Permitir marcar serviços como feitos", canMarkDone, setCanMarkDone, "canMarkDone")}
        {choiceStep(6, "Permitir cancelar serviços?", "Permitir cancelar serviços e informar o motivo", canCancel, setCanCancel, "canCancel")}
        {choiceStep(7, "Mostrar observações de vínculo?", "Mostrar observações de vínculo, como “Vinculado a CRV cadastrado”", showLinkedNotes, setShowLinkedNotes, "showLinkedNotes")}
        {choiceStep(8, "Mostrar lista detalhada?", "Mostrar a lista detalhada de serviços", showEntries, setShowEntries, "showEntries")}

        <div {...stepClass(wizard, 9, step)}>
          {wizard && <h3 className="wizard-step-title">Confirmação</h3>}
          {wizard && step === STEP_COUNT && (
            <WizardSummary rows={[
              ["Fornecedor", supplierSearch || "-"],
              ["Período", `${app.formatDate(startDate)} a ${app.formatDate(endDate)}`],
              ["Validade", validDays === "indeterminate" ? "Indeterminado (até ser removido)" : `${validDays} dias`],
              ["Lançar e alterar", yesNo(canEdit)],
              ["Marcar como feito", yesNo(canMarkDone)],
              ["Cancelar serviços", yesNo(canCancel)],
              ["Observações de vínculo", yesNo(showLinkedNotes)],
              ["Lista detalhada", yesNo(showEntries)]
            ]} />
          )}
          {result && (
            <div className="tracking-access-result" aria-live="polite">
              <strong>{`Link de ${result.supplierName} gerado com sucesso`}</strong>
              <div className="tracking-access-credentials">
                <span><small>Link (sem senha)</small><strong>{result.url}</strong></span>
                <span><small>Identificador</small><strong>{result.identifier}</strong></span>
                <span><small>Senha</small><strong>{result.password}</strong></span>
              </div>
              <div className="tracking-access-actions">
                <button className="secondary" type="button" onClick={() => app.copyText(result.url, "Link")}>Copiar link</button>
                <button className="secondary" type="button" onClick={() => app.copyText(result.identifier, "Identificador")}>Copiar identificador</button>
                <button className="secondary" type="button" onClick={() => app.copyText(result.password, "Senha")}>Copiar senha</button>
                <button className="secondary whatsapp-action" type="button" onClick={() => mod.shareSupplierAccessViaWhatsApp(result.text)}>WhatsApp</button>
              </div>
              <button className="primary full" type="button" onClick={close}>Fechar</button>
            </div>
          )}
          {failure && <p className="form-error" aria-live="assertive">{failure}</p>}
        </div>

        {!wizard && (
          <div className="dialog-actions">
            <button className="secondary" type="button" disabled={working} onClick={close}>Cancelar</button>
            <button className="primary" type="submit" disabled={working}>{working ? "Gerando..." : buttonLabel}</button>
          </div>
        )}
      </form>
      {wizard && (
        <WizardNav ref={nextButtonRef} step={step} total={STEP_COUNT} busy={working} busyLabel="Gerando..." lastLabel={buttonLabel} onBack={() => (step <= 1 ? close() : setStep(step - 1))} onNext={wizardNext} />
      )}
    </dialog>
  );
}
