/**
 * Cadastro de fornecedor (#supplierDialog) e servico do fornecedor (#supplierServiceDialog) em
 * React. Mesmos campos, classes de CSS e Enter dos dialogos antigos (supplier.js); a gravacao e a
 * mesma (supplierModule.saveSupplier/saveSupplierService). Desktop: formulario completo.
 * Celular/tablet (<=1024px): etapa a etapa, igual ao supplierWizard (8 passos) e ao
 * supplierServiceWizard (5 passos, com botoes dos fornecedores mais usados).
 */
import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import {
  app,
  adminState,
  formatMoney,
  supplierModule,
  type SupplierFormRecord,
  type SupplierServiceRecord
} from "@/adminDialogs/bridge";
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

// Comportamento comum: abrir, foco por etapa, Enter, voltar/avancar.
function useDialogShell(stepCount: number, firstDesktopField: string, pickerSteps: number[] = []) {
  const [wizard] = useState(isWizardScreen);
  const [step, setStep] = useState(1);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const nextButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    dialogRef.current?.showModal();
    if (!wizard) setTimeout(() => (formRef.current?.elements.namedItem(firstDesktopField) as HTMLElement | null)?.focus(), 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!wizard) return;
    const timer = setTimeout(() => {
      const container = formRef.current?.querySelector(`.wizard-step[data-step="${step}"]`);
      const target = container && !pickerSteps.includes(step) ? firstStepField(container) : null;
      (target || nextButtonRef.current)?.focus({ preventScroll: true });
    }, 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, wizard]);

  const focusField = (name: string) => (formRef.current?.elements.namedItem(name) as HTMLElement | null)?.focus();
  const showField = (name: string, fieldStep: number) => {
    if (wizard && fieldStep !== step) setStep(fieldStep);
    setTimeout(() => focusField(name), 30);
  };
  const close = () => dialogRef.current?.close();
  const back = () => (step <= 1 ? close() : setStep(step - 1));
  const focusNextLater = () => setTimeout(() => nextButtonRef.current?.focus(), 0);
  return { wizard, step, setStep, stepCount, dialogRef, formRef, nextButtonRef, focusField, showField, close, back, focusNextLater };
}

// ---------------------------------------------------------------------------------------------
export interface SupplierFormOpenArgs { key: number; item: SupplierFormRecord | null }

const SUPPLIER_FIELD_STEP: Record<string, number> = { name: 1, phone: 2, whatsappDestination: 3, whatsappGroupName: 4, document: 5, notes: 6, isDefault: 7 };

export function SupplierFormDialog({ args, onClosed }: { args: SupplierFormOpenArgs; onClosed: () => void }) {
  const { item } = args;
  const shell = useDialogShell(8, "name");
  const { wizard, step, setStep } = shell;
  const [values, setValues] = useState({
    name: item?.name || "",
    phone: item?.phone || "",
    whatsappDestination: item?.whatsappDestination || "individual",
    whatsappGroupName: item?.whatsappGroupName || "",
    document: item?.document || "",
    notes: item?.notes || "",
    isDefault: Boolean(item?.isDefault)
  });
  const set = (name: keyof typeof values, value: string | boolean) => setValues((current) => ({ ...current, [name]: value }));

  function save() {
    const result = supplierModule().saveSupplier({ id: item?.id || "", ...values }, { onCommitted: shell.close });
    if (!result.ok) {
      app.showAppAlert(result.error, { type: "warning" });
      if (result.field) shell.showField(result.field, SUPPLIER_FIELD_STEP[result.field] || 1);
    }
  }

  function next() {
    if (step >= shell.stepCount) { save(); return; }
    if (step === 1 && !values.name.trim()) {
      app.showAppAlert("Informe o nome do fornecedor.", { type: "warning" });
      shell.showField("name", 1);
      return;
    }
    setStep(step + 1);
  }

  // Enter igual ao antigo: proximo campo (Observacoes quebra linha); no etapa a etapa avanca.
  function onKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key !== "Enter" || event.shiftKey) return;
    const target = event.target as HTMLElement;
    if (target.tagName === "BUTTON" || target.tagName === "TEXTAREA") { event.stopPropagation(); return; }
    event.preventDefault();
    event.stopPropagation();
    if (wizard) { next(); return; }
    if (shell.formRef.current) focusNextFormField(shell.formRef.current, target);
  }

  const destinationLabel = (value: string) => (value === "group" ? "Grupo do WhatsApp" : "Número individual");

  return (
    <dialog ref={shell.dialogRef} id="rdSupplierDialog" className="rd-supplier-dialog" onClose={onClosed}>
      <form
        ref={shell.formRef}
        method="dialog"
        noValidate
        className={wizard ? "wizard-mode" : undefined}
        onKeyDown={onKeyDown}
        onSubmit={(event) => { event.preventDefault(); if (wizard) next(); else save(); }}
      >
        <div className="dialog-heading">
          <h2>{item ? "Editar fornecedor" : "Novo fornecedor"}</h2>
          <button className="icon-button" type="button" aria-label="Fechar" onClick={shell.close}>×</button>
        </div>
        {wizard && <WizardProgress step={step} total={shell.stepCount} />}

        <div {...stepClass(wizard, 1, step)}>
          {wizard && <h3 className="wizard-step-title">Nome</h3>}
          <label>Nome<input name="name" required value={values.name} onChange={(event) => set("name", event.target.value)} /></label>
        </div>
        <div {...stepClass(wizard, 2, step)}>
          {wizard && <h3 className="wizard-step-title">WhatsApp</h3>}
          <label>WhatsApp<input name="phone" value={values.phone} onChange={(event) => set("phone", event.target.value)} /></label>
        </div>
        <div {...stepClass(wizard, 3, step)}>
          {wizard ? (
            <>
              <h3 className="wizard-step-title">Destino das solicitações</h3>
              <WizardChoice
                options={[{ value: "individual", label: "Número individual" }, { value: "group", label: "Grupo do WhatsApp" }]}
                value={values.whatsappDestination}
                onChoose={(value) => { set("whatsappDestination", value); shell.focusNextLater(); }}
              />
            </>
          ) : (
            <label>Destino das solicitações
              <select name="whatsappDestination" value={values.whatsappDestination} onChange={(event) => set("whatsappDestination", event.target.value)}>
                <option value="individual">Número individual</option>
                <option value="group">Grupo do WhatsApp</option>
              </select>
            </label>
          )}
        </div>
        <div {...stepClass(wizard, 4, step)}>
          {wizard && <h3 className="wizard-step-title">Nome do grupo</h3>}
          <label>Nome do grupo<input name="whatsappGroupName" placeholder="Ex.: Serviços Lorena" value={values.whatsappGroupName} onChange={(event) => set("whatsappGroupName", event.target.value)} /></label>
        </div>
        <div {...stepClass(wizard, 5, step)}>
          {wizard && <h3 className="wizard-step-title">CPF ou CNPJ</h3>}
          <label>CPF ou CNPJ<input name="document" value={values.document} onChange={(event) => set("document", app.formatCpfCnpjInput(event.target.value))} /></label>
        </div>
        <div {...stepClass(wizard, 6, step)}>
          {wizard && <h3 className="wizard-step-title">Observações</h3>}
          <label>Observações<textarea name="notes" rows={3} value={values.notes} onChange={(event) => set("notes", event.target.value)} /></label>
        </div>
        <div {...stepClass(wizard, 7, step)}>
          {wizard ? (
            <>
              <h3 className="wizard-step-title">Fornecedor padrão</h3>
              <WizardChoice
                options={[{ value: "1", label: "Sim" }, { value: "0", label: "Não" }]}
                value={values.isDefault ? "1" : "0"}
                onChoose={(value) => { set("isDefault", value === "1"); shell.focusNextLater(); }}
              />
            </>
          ) : (
            <label className="checkbox-label"><input name="isDefault" type="checkbox" checked={values.isDefault} onChange={(event) => set("isDefault", event.target.checked)} /> Fornecedor padrão dos novos lançamentos</label>
          )}
        </div>
        {/* No desktop fica vazio, como no antigo (mesmo espaco antes dos botoes). */}
        <div {...stepClass(wizard, 8, step)}>
          {wizard && <h3 className="wizard-step-title">Confirmação</h3>}
          {wizard && step === shell.stepCount && (
            <WizardSummary rows={[
              ["Nome", values.name || "-"],
              values.phone ? ["WhatsApp", values.phone] : null,
              ["Destino das solicitações", destinationLabel(values.whatsappDestination)],
              values.whatsappGroupName ? ["Nome do grupo", values.whatsappGroupName] : null,
              values.document ? ["CPF ou CNPJ", values.document] : null,
              values.notes ? ["Observações", values.notes] : null,
              ["Fornecedor padrão", values.isDefault ? "Sim" : "Não"]
            ]} />
          )}
        </div>
        {!wizard && (
          <div className="dialog-actions">
            <button className="secondary" type="button" onClick={shell.close}>Cancelar</button>
            <button className="primary" type="submit">Salvar</button>
          </div>
        )}
      </form>
      {wizard && <WizardNav ref={shell.nextButtonRef} step={step} total={shell.stepCount} lastLabel="Salvar" onBack={shell.back} onNext={next} />}
    </dialog>
  );
}

// ---------------------------------------------------------------------------------------------
export interface SupplierServiceFormOpenArgs { key: number; item: SupplierServiceRecord | null; presetSupplierId: string }

const SERVICE_FIELD_STEP: Record<string, number> = { supplierSearch: 1, code: 2, name: 3, cost: 4 };

export function SupplierServiceFormDialog({ args, onClosed }: { args: SupplierServiceFormOpenArgs; onClosed: () => void }) {
  const { item, presetSupplierId } = args;
  const mod = supplierModule();
  const state = adminState();
  const shell = useDialogShell(5, "supplierSearch", [1]);
  const { wizard, step, setStep } = shell;
  const initialSupplierId = item?.supplierId || presetSupplierId || mod.defaultSupplier()?.id || "";
  const [supplierId, setSupplierId] = useState(initialSupplierId);
  const [supplierSearch, setSupplierSearch] = useState(() => mod.supplierOptionLabel(state.suppliers.find((entry) => entry.id === initialSupplierId)));
  const [code, setCode] = useState(item?.code || "");
  const [name, setName] = useState(item?.name || "");
  const [cost, setCost] = useState(item ? Number(item.cost).toFixed(2) : "");
  const [page, setPage] = useState(0);
  const [searchRevealed, setSearchRevealed] = useState(false);

  function syncSupplier(value: string) {
    const match = mod.findSupplierByText(value);
    setSupplierId(match?.id || "");
    return match;
  }

  function showField(fieldName: string) {
    if (fieldName === "supplierSearch") setSearchRevealed(true);
    shell.showField(fieldName, SERVICE_FIELD_STEP[fieldName] || 1);
  }

  function save() {
    const supplier = syncSupplier(supplierSearch);
    const result = mod.saveSupplierService({ id: item?.id || "", supplierId: supplier?.id || "", code, name, cost }, { onCommitted: shell.close });
    if (!result.ok) {
      app.showAppAlert(result.error, { type: "warning" });
      if (result.field) showField(result.field);
    }
  }

  function next() {
    if (step >= shell.stepCount) { save(); return; }
    if (step === 1 && !syncSupplier(supplierSearch)) {
      app.showAppAlert("Selecione um fornecedor válido da lista.", { type: "warning" });
      showField("supplierSearch");
      return;
    }
    if (step === 3 && !name.trim()) {
      app.showAppAlert("Informe o nome do serviço.", { type: "warning" });
      showField("name");
      return;
    }
    if (step === 4 && (cost === "" || Number(cost) < 0)) {
      app.showAppAlert("Informe o valor cobrado pelo fornecedor.", { type: "warning" });
      showField("cost");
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
    if (target.name === "supplierSearch") {
      const match = syncSupplier(supplierSearch);
      if (match) setSupplierSearch(mod.supplierOptionLabel(match));
    }
    if (wizard) { next(); return; }
    if (shell.formRef.current) focusNextFormField(shell.formRef.current, target);
  }

  return (
    <dialog ref={shell.dialogRef} id="rdSupplierServiceDialog" className="rd-supplier-service-dialog" onClose={onClosed}>
      <form
        ref={shell.formRef}
        method="dialog"
        noValidate
        className={wizard ? "wizard-mode" : undefined}
        onKeyDown={onKeyDown}
        onSubmit={(event) => { event.preventDefault(); if (wizard) next(); else save(); }}
      >
        <div className="dialog-heading">
          <h2>{item ? "Editar serviço do fornecedor" : "Novo serviço do fornecedor"}</h2>
          <button className="icon-button" type="button" aria-label="Fechar" onClick={shell.close}>×</button>
        </div>
        {wizard && <WizardProgress step={step} total={shell.stepCount} />}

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
                onSearch={() => { setSearchRevealed(true); setTimeout(() => shell.focusField("supplierSearch"), 0); }}
              />
            </>
          )}
          {(!wizard || searchRevealed) && (
            <label>Fornecedor
              <input
                name="supplierSearch"
                type="search"
                list="rdSupplierServiceSupplierOptions"
                autoComplete="off"
                required
                placeholder="Digite o nome do fornecedor"
                value={supplierSearch}
                onChange={(event) => { setSupplierSearch(event.target.value); syncSupplier(event.target.value); }}
              />
            </label>
          )}
          <datalist id="rdSupplierServiceSupplierOptions">
            {state.suppliers.map((entry) => <option key={entry.id} value={mod.supplierOptionLabel(entry)} />)}
          </datalist>
        </div>
        <div {...stepClass(wizard, 2, step)}>
          {wizard && <h3 className="wizard-step-title">Código</h3>}
          <label>Código (automático)<input name="code" inputMode="numeric" readOnly placeholder="Automático" value={code} onChange={(event) => setCode(event.target.value)} /></label>
        </div>
        <div {...stepClass(wizard, 3, step)}>
          {wizard && <h3 className="wizard-step-title">Nome do serviço</h3>}
          <label>Nome do serviço<input name="name" required value={name} onChange={(event) => setName(event.target.value)} /></label>
        </div>
        <div {...stepClass(wizard, 4, step)}>
          {wizard && <h3 className="wizard-step-title">Valor cobrado</h3>}
          <label>Valor cobrado pelo fornecedor<input name="cost" type="number" min="0" step="0.01" required value={cost} onChange={(event) => setCost(event.target.value)} /></label>
        </div>
        {/* No desktop fica vazio, como no antigo (mesmo espaco antes dos botoes). */}
        <div {...stepClass(wizard, 5, step)}>
          {wizard && <h3 className="wizard-step-title">Confirmação</h3>}
          {wizard && step === shell.stepCount && (
            <WizardSummary rows={[
              ["Fornecedor", supplierSearch || "-"],
              code ? ["Código", code] : null,
              ["Nome do serviço", name || "-"],
              ["Valor cobrado", formatMoney(Number(cost || 0))]
            ]} />
          )}
        </div>
        {!wizard && (
          <div className="dialog-actions">
            <button className="secondary" type="button" onClick={shell.close}>Cancelar</button>
            <button className="primary" type="submit">Salvar</button>
          </div>
        )}
      </form>
      {wizard && <WizardNav ref={shell.nextButtonRef} step={step} total={shell.stepCount} lastLabel="Salvar" onBack={shell.back} onNext={next} />}
    </dialog>
  );
}
