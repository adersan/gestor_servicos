/**
 * "Lancamento do fornecedor" (Lancamento direto / Editar lancamento do fornecedor) em React.
 * Mesmos campos, classes de CSS e Enter do #supplierEntryDialog antigo (supplier.js); a gravacao e
 * a mesma (supplierModule.saveSupplierEntry, que tambem leva a troca de referencia ao cliente).
 * Desktop: formulario completo. Celular/tablet (<=1024px): etapa a etapa em 8 passos, igual ao
 * supplierEntryWizard, com botoes dos fornecedores/servicos mais usados.
 */
import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import { app, adminState, formatMoney, supplierModule, type SupplierEntryRecord } from "@/adminDialogs/bridge";
import {
  WizardChoice,
  WizardNav,
  WizardPicker,
  WizardProgress,
  WizardSummary,
  firstStepField,
  isWizardScreen,
  stepClass
} from "@/shared/wizard";

export interface SupplierEntryOpenArgs {
  key: number;
  item: SupplierEntryRecord | null;
}

const STEP_COUNT = 8;
const STATUS_OPTIONS = ["A fazer", "Feito", "Entregue"];
type FieldName = "supplierSearch" | "supplierServiceSearch" | "date" | "reference" | "amount" | "status" | "notes";
const FIELD_STEP: Record<FieldName, number> = { supplierSearch: 1, supplierServiceSearch: 2, date: 3, reference: 4, amount: 5, status: 6, notes: 7 };
const DESKTOP_ORDER: FieldName[] = ["supplierSearch", "supplierServiceSearch", "reference", "amount", "status", "notes"];

export function SupplierEntryDialog({ args, onClosed }: { args: SupplierEntryOpenArgs; onClosed: () => void }) {
  const { item } = args;
  const mod = supplierModule();
  const state = adminState();
  const today = app.localDateKey(new Date());

  const [supplierId, setSupplierId] = useState(() => item?.supplierId || mod.defaultSupplier()?.id || "");
  const [supplierSearch, setSupplierSearch] = useState(() => mod.supplierOptionLabel(state.suppliers.find((entry) => entry.id === (item?.supplierId || mod.defaultSupplier()?.id))));
  const [serviceId, setServiceId] = useState(() => {
    const service = item?.supplierServiceId ? mod.supplierServiceById(item.supplierServiceId) : undefined;
    return service && service.supplierId === item?.supplierId ? service.id : "";
  });
  const [serviceSearch, setServiceSearch] = useState(() => {
    const service = item?.supplierServiceId ? mod.supplierServiceById(item.supplierServiceId) : undefined;
    return service && service.supplierId === item?.supplierId ? mod.supplierServiceOptionLabel(service) : "";
  });
  const [date, setDate] = useState(item?.date || today);
  const [dateChoice, setDateChoice] = useState((item?.date || today) === today ? "today" : "");
  const [reference, setReference] = useState(item?.reference || "");
  const [amount, setAmount] = useState(item ? Number(item.amount).toFixed(2) : "");
  const [status, setStatus] = useState(item?.status || "A fazer");
  const [notes, setNotes] = useState(item?.notes || "");
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const [wizard] = useState(isWizardScreen);
  const [step, setStep] = useState(1);
  const [pages, setPages] = useState({ supplier: 0, service: 0 });
  const [revealed, setRevealed] = useState({ supplier: false, service: false });
  const dialogRef = useRef<HTMLDialogElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const nextButtonRef = useRef<HTMLButtonElement>(null);

  const services = state.supplierServices.filter((entry) => entry.supplierId === supplierId);

  useEffect(() => {
    dialogRef.current?.showModal();
    if (!wizard) setTimeout(() => focusField("supplierSearch"), 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Etapa com botoes (fornecedor/servico) ou de escolha: foco no Continuar; senao no primeiro campo.
  useEffect(() => {
    if (!wizard) return;
    const timer = setTimeout(() => {
      const container = formRef.current?.querySelector(`.wizard-step[data-step="${step}"]`);
      const pickerStep = step === 1 || step === 2;
      const target = container && !pickerStep ? firstStepField(container) : null;
      (target || nextButtonRef.current)?.focus({ preventScroll: true });
    }, 0);
    return () => clearTimeout(timer);
  }, [step, wizard]);

  function focusField(name: FieldName) {
    (formRef.current?.elements.namedItem(name) as HTMLElement | null)?.focus();
  }

  function showField(name: FieldName) {
    if (wizard) {
      if (FIELD_STEP[name] !== step) setStep(FIELD_STEP[name]);
      if (name === "supplierSearch") setRevealed((current) => ({ ...current, supplier: true }));
      if (name === "supplierServiceSearch") setRevealed((current) => ({ ...current, service: true }));
    }
    setTimeout(() => focusField(name), 30);
  }

  function close() {
    if (busy.current) return;
    dialogRef.current?.close();
  }

  // Trocar de fornecedor limpa o servico escolhido (como o syncEntryServices do antigo).
  function applySupplier(nextId: string) {
    if (nextId === supplierId) return;
    setSupplierId(nextId);
    setServiceId("");
    setServiceSearch("");
    setPages((current) => ({ ...current, service: 0 }));
  }

  function syncSupplier(value: string) {
    const match = mod.findSupplierByText(value);
    applySupplier(match?.id || "");
    return match;
  }

  // Escolher o servico preenche o valor com o custo padrao (syncSupplierEntryServiceSelection).
  function syncService(value: string, forSupplierId = supplierId) {
    const match = mod.findSupplierServiceByText(forSupplierId, value);
    setServiceId(match?.id || "");
    if (match) setAmount(Number(match.cost).toFixed(2));
    return match;
  }

  async function save() {
    if (busy.current) return;
    const supplier = syncSupplier(supplierSearch);
    if (!supplier) {
      app.showAppAlert("Selecione um fornecedor válido da lista.", { type: "warning" });
      showField("supplierSearch");
      return;
    }
    const service = supplier.id === supplierId && serviceId ? mod.supplierServiceById(serviceId) : syncService(serviceSearch, supplier.id);
    if (!service) {
      app.showAppAlert("Selecione um serviço válido da lista.", { type: "warning" });
      showField("supplierServiceSearch");
      return;
    }
    if (!date) {
      app.showAppAlert("Informe a data.", { type: "warning" });
      showField("date");
      return;
    }
    if (amount === "" || Number(amount) < 0) {
      app.showAppAlert("Informe o valor do fornecedor.", { type: "warning" });
      showField("amount");
      return;
    }
    busy.current = true;
    setSaving(true);
    try {
      const result = await mod.saveSupplierEntry({
        id: item?.id || "",
        supplierId: supplier.id,
        supplierServiceId: service.id,
        clientId: item?.clientId || "",
        clientServiceEntryId: item?.clientServiceEntryId || "",
        date,
        reference,
        amount,
        status,
        notes
      }, { onCommitted: () => { busy.current = false; dialogRef.current?.close(); } });
      if (!result.ok) {
        app.showAppAlert(result.error, { type: "warning" });
        if (result.field) showField(result.field as FieldName);
      }
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  // --- Etapas (mesmas validacoes do supplierEntryWizard) ---
  function validateStep(current: number) {
    if (current === 1 && !syncSupplier(supplierSearch)) {
      app.showAppAlert("Selecione um fornecedor válido da lista.", { type: "warning" });
      showField("supplierSearch");
      return false;
    }
    if (current === 2 && !(serviceId || syncService(serviceSearch))) {
      app.showAppAlert("Selecione um serviço válido da lista.", { type: "warning" });
      showField("supplierServiceSearch");
      return false;
    }
    if (current === 5 && (amount === "" || Number(amount) < 0)) {
      app.showAppAlert("Informe o valor do fornecedor.", { type: "warning" });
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

  // Enter: fornecedor/servico completam o nome; no desktop avanca campo a campo (pulando a data) e
  // Observacoes quebra linha (salvar e pelo botao, como no antigo); no etapa a etapa avanca a etapa.
  function onKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key !== "Enter" || event.shiftKey) return;
    const target = event.target as HTMLInputElement;
    if (target.tagName === "BUTTON" || target.tagName === "TEXTAREA") {
      event.stopPropagation();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const name = target.name as FieldName;
    if (name === "supplierSearch") {
      const match = syncSupplier(supplierSearch);
      if (match) setSupplierSearch(mod.supplierOptionLabel(match));
    }
    if (name === "supplierServiceSearch") {
      const match = syncService(serviceSearch);
      if (match) setServiceSearch(mod.supplierServiceOptionLabel(match));
    }
    if (wizard) { wizardNext(); return; }
    const next = DESKTOP_ORDER[DESKTOP_ORDER.indexOf(name) + 1];
    if (next) focusField(next);
  }

  const supplier = state.suppliers.find((entry) => entry.id === supplierId);
  const service = serviceId ? mod.supplierServiceById(serviceId) : undefined;
  const title = item ? "Editar lançamento do fornecedor" : "Lançamento direto";

  return (
    <dialog ref={dialogRef} id="rdSupplierEntryDialog" className="rd-supplier-entry-dialog" onClose={onClosed} onCancel={(event) => { if (busy.current) event.preventDefault(); }}>
      <form
        ref={formRef}
        method="dialog"
        noValidate
        className={wizard ? "wizard-mode" : undefined}
        onKeyDown={onKeyDown}
        onSubmit={(event) => { event.preventDefault(); if (wizard) wizardNext(); else save(); }}
      >
        <div className="dialog-heading">
          <h2>{title}</h2>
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
                page={pages.supplier}
                onPage={(page) => setPages((current) => ({ ...current, supplier: page }))}
                onPick={(picked) => { applySupplier(picked.id); setSupplierSearch(picked.label); }}
                onSearch={() => { setRevealed((current) => ({ ...current, supplier: true })); setTimeout(() => focusField("supplierSearch"), 0); }}
              />
            </>
          )}
          {(!wizard || revealed.supplier) && (
            <label>Fornecedor
              <input
                name="supplierSearch"
                type="search"
                list="rdSupplierEntrySupplierOptions"
                autoComplete="off"
                required
                placeholder="Digite o nome do fornecedor"
                value={supplierSearch}
                onChange={(event) => { setSupplierSearch(event.target.value); syncSupplier(event.target.value); }}
              />
            </label>
          )}
          <datalist id="rdSupplierEntrySupplierOptions">
            {state.suppliers.map((entry) => <option key={entry.id} value={mod.supplierOptionLabel(entry)} />)}
          </datalist>
        </div>

        <div {...stepClass(wizard, 2, step)}>
          {wizard && (
            <>
              <h3 className="wizard-step-title">Serviço</h3>
              <WizardPicker
                items={supplierId ? mod.pickerServicesForSupplier(supplierId) : []}
                selected={[serviceId]}
                page={pages.service}
                onPage={(page) => setPages((current) => ({ ...current, service: page }))}
                onPick={(picked) => {
                  const match = mod.supplierServiceById(picked.id);
                  setServiceId(picked.id);
                  setServiceSearch(picked.label);
                  if (match) setAmount(Number(match.cost).toFixed(2));
                }}
                onSearch={() => { setRevealed((current) => ({ ...current, service: true })); setTimeout(() => focusField("supplierServiceSearch"), 0); }}
              />
            </>
          )}
          {(!wizard || revealed.service) && (
            <label>Serviço
              <input
                name="supplierServiceSearch"
                type="search"
                list="rdSupplierEntryServiceOptions"
                autoComplete="off"
                required
                placeholder="Digite o código ou nome"
                value={serviceSearch}
                onChange={(event) => { setServiceSearch(event.target.value); syncService(event.target.value); }}
              />
            </label>
          )}
          <datalist id="rdSupplierEntryServiceOptions">
            {services.map((entry) => <option key={entry.id} value={mod.supplierServiceOptionLabel(entry)} />)}
          </datalist>
        </div>

        <div {...stepClass(wizard, 3, step)}>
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

        <div {...stepClass(wizard, 4, step)}>
          {wizard && <h3 className="wizard-step-title">Referência</h3>}
          <label>Referência<input name="reference" value={reference} onChange={(event) => setReference(event.target.value)} /></label>
        </div>

        <div {...stepClass(wizard, 5, step)}>
          {wizard && <h3 className="wizard-step-title">Valor do fornecedor</h3>}
          <label>Valor do fornecedor<input name="amount" type="number" min="0" step="0.01" required={!wizard} value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
        </div>

        <div {...stepClass(wizard, 6, step)}>
          {wizard ? (
            <>
              <h3 className="wizard-step-title">Status</h3>
              <WizardChoice
                columns={3}
                options={STATUS_OPTIONS.map((value) => ({ value, label: value }))}
                value={status}
                onChoose={(value) => { setStatus(value); focusNextLater(); }}
              />
            </>
          ) : (
            <label>Status
              <select name="status" value={status} onChange={(event) => setStatus(event.target.value)}>
                {STATUS_OPTIONS.map((value) => <option key={value}>{value}</option>)}
              </select>
            </label>
          )}
        </div>

        <div {...stepClass(wizard, 7, step)}>
          {wizard && <h3 className="wizard-step-title">Observações</h3>}
          <label>Observações<textarea name="notes" rows={2} value={notes} onChange={(event) => setNotes(event.target.value)} /></label>
        </div>

        {/* No desktop fica vazio, como no antigo (mesmo espaco antes dos botoes). */}
        <div {...stepClass(wizard, 8, step)}>
          {wizard && <h3 className="wizard-step-title">Confirmação</h3>}
          {wizard && step === STEP_COUNT && (
            <WizardSummary rows={[
              ["Fornecedor", supplierSearch || mod.supplierOptionLabel(supplier) || "-"],
              ["Serviço", service ? mod.supplierServiceOptionLabel(service) : serviceSearch || "-"],
              ["Data", app.formatDate(date)],
              reference ? ["Referência", reference] : null,
              ["Valor do fornecedor", formatMoney(Number(amount || 0))],
              ["Status", status],
              notes ? ["Observações", notes] : null
            ]} />
          )}
        </div>

        {!wizard && (
          <div className="dialog-actions">
            <button className="secondary" type="button" disabled={saving} onClick={close}>Cancelar</button>
            <button className="primary" type="submit" disabled={saving}>{saving ? "Salvando..." : "Salvar"}</button>
          </div>
        )}
      </form>
      {wizard && <WizardNav ref={nextButtonRef} step={step} total={STEP_COUNT} busy={saving} lastLabel="Salvar" onBack={wizardBack} onNext={wizardNext} />}
    </dialog>
  );
}
