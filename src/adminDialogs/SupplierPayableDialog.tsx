/**
 * "Gerar conta a pagar" do fornecedor em React. Mesmos campos, classes de CSS e Enter do
 * #supplierPayableDialog antigo (supplier.js); a gravacao e a mesma
 * (supplierModule.generateSupplierPayable). Desktop: formulario completo. Celular/tablet:
 * etapa a etapa em 5 passos, igual ao supplierPayableWizard.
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

export interface SupplierPayableOpenArgs { key: number }

const STEP_COUNT = 5;

export function SupplierPayableDialog({ onClosed }: { args: SupplierPayableOpenArgs; onClosed: () => void }) {
  const mod = supplierModule();
  const state = adminState();
  const week = app.currentOperationalWeek();
  const defaultId = mod.defaultSupplier()?.id || "";

  const [supplierId, setSupplierId] = useState(defaultId);
  const [supplierSearch, setSupplierSearch] = useState(() => mod.supplierOptionLabel(state.suppliers.find((entry) => entry.id === defaultId)));
  const [startDate, setStartDate] = useState(week.startDate);
  const [endDate, setEndDate] = useState(week.endDate);
  const [generatePortalLink, setGeneratePortalLink] = useState(true);
  const [showEntries, setShowEntries] = useState(true);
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

  // Mesmo filtro da gravacao: lancamentos livres (sem conta, nao cancelados) do periodo.
  function freeEntriesCount(forSupplierId: string) {
    return state.supplierEntries.filter((item) =>
      item.supplierId === forSupplierId && !item.payableId && item.status !== "Cancelado"
      && item.date >= startDate && item.date <= endDate).length;
  }

  async function save() {
    if (busy.current) return;
    const supplier = syncSupplier(supplierSearch);
    if (!supplier) {
      app.showAppAlert("Selecione um fornecedor válido da lista.", { type: "warning" });
      showSupplierField();
      return;
    }
    if (!startDate || !endDate || endDate < startDate) {
      app.showAppAlert("Informe o período (data inicial e final).", { type: "warning" });
      if (wizard) setStep(2);
      return;
    }
    busy.current = true;
    setWorking(true);
    try {
      const result = await mod.generateSupplierPayable(
        { supplierId: supplier.id, startDate, endDate, generatePortalLink, showEntries },
        { onCommitted: () => { dialogRef.current?.close(); } }
      );
      if (!result.ok) {
        app.showAppAlert(result.error, { type: "warning" });
        if (result.field === "supplierSearch") showSupplierField();
        else if (wizard) setStep(2);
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
      if (!freeEntriesCount(supplierId)) {
        app.showAppAlert("Não há lançamentos livres neste período.", { type: "warning" });
        return false;
      }
    }
    return true;
  }

  function wizardNext() {
    if (step >= STEP_COUNT) { save(); return; }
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

  return (
    <dialog ref={dialogRef} id="rdSupplierPayableDialog" className="rd-supplier-payable-dialog" onClose={onClosed} onCancel={(event) => { if (busy.current) event.preventDefault(); }}>
      <form
        ref={formRef}
        method="dialog"
        noValidate
        className={wizard ? "wizard-mode" : undefined}
        onKeyDown={onKeyDown}
        onSubmit={(event) => { event.preventDefault(); if (wizard) wizardNext(); else save(); }}
      >
        <div className="dialog-heading">
          <h2>Gerar conta a pagar</h2>
          <button className="icon-button" type="button" aria-label="Fechar" onClick={close}>×</button>
        </div>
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
                list="rdSupplierPayableSupplierOptions"
                autoComplete="off"
                required
                placeholder="Digite o nome do fornecedor"
                value={supplierSearch}
                onChange={(event) => { setSupplierSearch(event.target.value); syncSupplier(event.target.value); }}
              />
            </label>
          )}
          <datalist id="rdSupplierPayableSupplierOptions">
            {state.suppliers.map((entry) => <option key={entry.id} value={mod.supplierOptionLabel(entry)} />)}
          </datalist>
        </div>

        <div {...stepClass(wizard, 2, step)}>
          {wizard && <h3 className="wizard-step-title">Período</h3>}
          <div className="date-pair">
            <label>De<input name="startDate" type="date" required value={startDate} onChange={(event) => setStartDate(event.target.value)} /></label>
            <label>Até<input name="endDate" type="date" required value={endDate} onChange={(event) => setEndDate(event.target.value)} /></label>
          </div>
          <p className="hint">Serão incluídos somente lançamentos ainda não fechados.</p>
        </div>

        <div {...stepClass(wizard, 3, step)}>
          {wizard ? (
            <>
              <h3 className="wizard-step-title">Link semanal</h3>
              <WizardChoice options={[{ value: "1", label: "Sim" }, { value: "0", label: "Não" }]} value={generatePortalLink ? "1" : "0"} onChoose={(value) => { setGeneratePortalLink(value === "1"); focusNextLater(); }} />
            </>
          ) : (
            <label className="checkbox-label"><input name="generatePortalLink" type="checkbox" checked={generatePortalLink} onChange={(event) => setGeneratePortalLink(event.target.checked)} /> Gerar link semanal para o fornecedor</label>
          )}
        </div>

        <div {...stepClass(wizard, 4, step)}>
          {wizard ? (
            <>
              <h3 className="wizard-step-title">Lista detalhada</h3>
              <WizardChoice options={[{ value: "1", label: "Sim" }, { value: "0", label: "Não" }]} value={showEntries ? "1" : "0"} onChoose={(value) => { setShowEntries(value === "1"); focusNextLater(); }} />
            </>
          ) : (
            <label className="checkbox-label"><input name="showEntries" type="checkbox" checked={showEntries} onChange={(event) => setShowEntries(event.target.checked)} /> Mostrar a lista detalhada de serviços no link</label>
          )}
        </div>

        {/* No desktop fica vazio, como no antigo (mesmo espaco antes dos botoes). */}
        <div {...stepClass(wizard, 5, step)}>
          {wizard && <h3 className="wizard-step-title">Confirmação</h3>}
          {wizard && step === STEP_COUNT && (
            <WizardSummary rows={[
              ["Fornecedor", supplierSearch || "-"],
              ["Período", `${app.formatDate(startDate)} a ${app.formatDate(endDate)}`],
              ["Link semanal", generatePortalLink ? "Sim" : "Não"],
              ["Lista detalhada", showEntries ? "Sim" : "Não"]
            ]} />
          )}
        </div>

        {!wizard && (
          <div className="dialog-actions">
            <button className="secondary" type="button" disabled={working} onClick={close}>Cancelar</button>
            <button className="primary" type="submit" disabled={working}>{working ? "Gerando..." : "Gerar pagamento"}</button>
          </div>
        )}
      </form>
      {wizard && (
        <WizardNav ref={nextButtonRef} step={step} total={STEP_COUNT} busy={working} busyLabel="Gerando..." lastLabel="Gerar pagamento" onBack={() => (step <= 1 ? close() : setStep(step - 1))} onNext={wizardNext} />
      )}
    </dialog>
  );
}
