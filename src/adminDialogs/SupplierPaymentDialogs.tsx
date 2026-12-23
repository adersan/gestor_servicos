/**
 * Pagamentos ao fornecedor em React: "Dar baixa no fornecedor" (#supplierPaymentDialog, a partir de
 * uma conta a pagar) e "Registrar pagamento" (#supplierAdvancePaymentDialog, novo ou edicao). Mesmos
 * campos, classes de CSS e Enter dos dialogos antigos (supplier.js); a gravacao e a mesma
 * (supplierModule.saveSupplierPayableBaixa/saveSupplierAdvancePayment). Desktop: formulario
 * completo. Celular/tablet (<=1024px): etapa a etapa (5 e 6 passos).
 */
import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import {
  app,
  adminState,
  formatMoney,
  supplierModule,
  type SupplierPayableRecord,
  type SupplierPaymentRecord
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

const METHODS = ["PIX", "Transferência", "Dinheiro", "Cartão", "Outro"];
const METHOD_OPTIONS = METHODS.map((value) => ({ value, label: value }));

// O campo "Observacao" do dialogo antigo e um <input>, que descarta quebras de linha ao receber o valor.
const oneLine = (value: string) => value.replace(/[\r\n]/g, "");

function useShell(stepCount: number, firstDesktopField: string, pickerSteps: number[] = []) {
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
  const close = () => dialogRef.current?.close();
  return {
    wizard, step, setStep, stepCount, dialogRef, formRef, nextButtonRef, focusField, close,
    showField: (name: string, fieldStep: number) => {
      if (wizard && fieldStep !== step) setStep(fieldStep);
      setTimeout(() => focusField(name), 30);
    },
    focusNextLater: () => setTimeout(() => nextButtonRef.current?.focus(), 0),
    back: () => (step <= 1 ? close() : setStep(step - 1))
  };
}

type Shell = ReturnType<typeof useShell>;

function DateStep({ shell, number, date, setDate, today }: { shell: Shell; number: number; date: string; setDate: (value: string) => void; today: string }) {
  const [choice, setChoice] = useState(date === today ? "today" : "");
  return (
    <div {...stepClass(shell.wizard, number, shell.step)}>
      {shell.wizard && (
        <>
          <h3 className="wizard-step-title">Data</h3>
          <WizardChoice
            options={[{ value: "today", label: "Hoje" }, { value: "pick", label: "Outra data" }]}
            value={choice === "today" && date !== today ? "" : choice}
            onChoose={(value) => {
              setChoice(value);
              if (value === "today") { setDate(today); shell.focusNextLater(); }
              else setTimeout(() => shell.focusField("date"), 0);
            }}
          />
        </>
      )}
      <label>Data<input name="date" type="date" required value={date} onChange={(event) => setDate(event.target.value)} /></label>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
export interface SupplierPaymentOpenArgs { key: number; payable: SupplierPayableRecord; mode: string }

export function SupplierPaymentDialog({ args, onClosed }: { args: SupplierPaymentOpenArgs; onClosed: () => void }) {
  const { payable, mode } = args;
  const mod = supplierModule();
  const today = app.localDateKey(new Date());
  const shell = useShell(5, "amount");
  const { wizard, step, setStep } = shell;
  const prefill = mod.supplierBaixaPrefill(payable, mode);
  const [date, setDate] = useState(today);
  const [amount, setAmount] = useState(prefill.amount);
  const [method, setMethod] = useState(METHODS.includes(prefill.method) ? prefill.method : "PIX");
  const [note, setNote] = useState(oneLine(prefill.note));

  function checkAmount() {
    const value = Number(amount);
    if (!value || value <= 0) {
      app.showAppAlert("Informe o valor pago.", { type: "warning" });
      shell.showField("amount", 2);
      return false;
    }
    if (value > mod.payableOpen(payable) + 0.001) {
      app.showAppAlert(`O valor máximo é ${formatMoney(mod.payableOpen(payable))}.`, { type: "warning" });
      shell.showField("amount", 2);
      return false;
    }
    return true;
  }

  function save() {
    if (!date) {
      app.showAppAlert("Informe a data.", { type: "warning" });
      shell.showField("date", 1);
      return;
    }
    if (!checkAmount()) return;
    const result = mod.saveSupplierPayableBaixa({ payableId: payable.id, supplierId: payable.supplierId, date, amount, method, note }, { onCommitted: shell.close });
    if (!result.ok) app.showAppAlert(result.error, { type: "warning" });
  }

  function next() {
    if (step >= shell.stepCount) { save(); return; }
    if (step === 2 && !checkAmount()) return;
    setStep(step + 1);
  }

  function onKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key !== "Enter" || event.shiftKey) return;
    const target = event.target as HTMLElement;
    if (target.tagName === "BUTTON") return;
    event.preventDefault();
    event.stopPropagation();
    if (wizard) { next(); return; }
    if (shell.formRef.current) focusNextFormField(shell.formRef.current, target);
  }

  return (
    <dialog ref={shell.dialogRef} id="rdSupplierPaymentDialog" className="rd-supplier-payment-dialog" onClose={onClosed}>
      <form
        ref={shell.formRef}
        method="dialog"
        noValidate
        className={wizard ? "wizard-mode" : undefined}
        onKeyDown={onKeyDown}
        onSubmit={(event) => { event.preventDefault(); if (wizard) next(); else save(); }}
      >
        <div className="dialog-heading">
          <h2>Dar baixa no fornecedor</h2>
          <button className="icon-button" type="button" aria-label="Fechar" onClick={shell.close}>×</button>
        </div>
        {wizard && <WizardProgress step={step} total={shell.stepCount} />}

        <DateStep shell={shell} number={1} date={date} setDate={setDate} today={today} />
        <div {...stepClass(wizard, 2, step)}>
          {wizard && <h3 className="wizard-step-title">Valor pago</h3>}
          <label>Valor pago<input name="amount" type="number" min="0.01" step="0.01" required={!wizard} value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
        </div>
        <div {...stepClass(wizard, 3, step)}>
          {wizard ? (
            <>
              <h3 className="wizard-step-title">Forma</h3>
              <WizardChoice columns={3} options={METHOD_OPTIONS} value={method} onChoose={(value) => { setMethod(value); shell.focusNextLater(); }} />
            </>
          ) : (
            <label>Forma
              <select name="method" value={method} onChange={(event) => setMethod(event.target.value)}>
                {METHODS.map((value) => <option key={value}>{value}</option>)}
              </select>
            </label>
          )}
        </div>
        <div {...stepClass(wizard, 4, step)}>
          {wizard && <h3 className="wizard-step-title">Observação</h3>}
          <label>Observação<input name="note" value={note} onChange={(event) => setNote(oneLine(event.target.value))} /></label>
        </div>
        {/* No desktop fica vazio, como no antigo (mesmo espaco antes dos botoes). */}
        <div {...stepClass(wizard, 5, step)}>
          {wizard && <h3 className="wizard-step-title">Confirmação</h3>}
          {wizard && step === shell.stepCount && (
            <WizardSummary rows={[
              ["Data", app.formatDate(date)],
              ["Valor pago", formatMoney(Number(amount || 0))],
              ["Forma", method],
              note ? ["Observação", note] : null
            ]} />
          )}
        </div>
        {!wizard && (
          <div className="dialog-actions">
            <button className="secondary" type="button" onClick={shell.close}>Cancelar</button>
            <button className="primary" type="submit">Confirmar baixa</button>
          </div>
        )}
      </form>
      {wizard && <WizardNav ref={shell.nextButtonRef} step={step} total={shell.stepCount} lastLabel="Confirmar baixa" onBack={shell.back} onNext={next} />}
    </dialog>
  );
}

// ---------------------------------------------------------------------------------------------
export interface SupplierAdvancePaymentOpenArgs { key: number; item: SupplierPaymentRecord | null }

export function SupplierAdvancePaymentDialog({ args, onClosed }: { args: SupplierAdvancePaymentOpenArgs; onClosed: () => void }) {
  const { item } = args;
  const isEdit = Boolean(item);
  const mod = supplierModule();
  const state = adminState();
  const today = app.localDateKey(new Date());
  const shell = useShell(6, "supplierSearch", [1]);
  const { wizard, step, setStep } = shell;

  const [supplierId, setSupplierId] = useState(item?.supplierId || "");
  const [supplierSearch, setSupplierSearch] = useState(() => mod.supplierOptionLabel(state.suppliers.find((entry) => entry.id === item?.supplierId)));
  const [payableId, setPayableId] = useState(item?.payableId || "");
  const [hint, setHint] = useState("");
  const [date, setDate] = useState(item?.date || today);
  const [amount, setAmount] = useState(item ? Number(item.amount).toFixed(2) : "");
  const [method, setMethod] = useState(item?.method || "");
  const [note, setNote] = useState(oneLine(item?.note || ""));
  const [page, setPage] = useState(0);
  const [searchRevealed, setSearchRevealed] = useState(false);

  // Pagamento NOVO: a conta vinculada segue o fornecedor (a ultima com saldo). Editar nunca troca a conta.
  function applySupplier(nextId: string) {
    if (nextId === supplierId) return;
    setSupplierId(nextId);
    if (isEdit) return;
    const result = mod.supplierPaymentHintFor(nextId);
    setPayableId(result.payableId);
    setHint(result.text);
  }

  function syncSupplier(value: string) {
    const match = mod.findSupplierByText(value);
    applySupplier(match?.id || "");
    return match;
  }

  function showSupplier() {
    if (wizard && step !== 1) setStep(1);
    setSearchRevealed(true);
    setTimeout(() => shell.focusField("supplierSearch"), 30);
  }

  function checkAmount() {
    if (amount === "" || Number(amount) <= 0) {
      app.showAppAlert("Informe o valor pago.", { type: "warning" });
      shell.showField("amount", 3);
      return false;
    }
    return true;
  }

  function save() {
    const supplier = syncSupplier(supplierSearch);
    if (!supplier) {
      app.showAppAlert("Selecione um fornecedor válido da lista.", { type: "warning" });
      showSupplier();
      return;
    }
    if (!date) {
      app.showAppAlert("Informe a data.", { type: "warning" });
      shell.showField("date", 2);
      return;
    }
    if (!checkAmount()) return;
    const linkedPayableId = isEdit ? payableId : (supplier.id === supplierId ? payableId : mod.supplierPaymentHintFor(supplier.id).payableId);
    const result = mod.saveSupplierAdvancePayment(
      { paymentId: item?.id || "", payableId: linkedPayableId, supplierId: supplier.id, date, amount, method, note },
      { onCommitted: shell.close }
    );
    if (!result.ok) {
      app.showAppAlert(result.error, { type: "warning" });
      if (result.field === "supplierSearch") showSupplier();
    }
  }

  function next() {
    if (step >= shell.stepCount) { save(); return; }
    if (step === 1 && !syncSupplier(supplierSearch)) {
      app.showAppAlert("Selecione um fornecedor válido da lista.", { type: "warning" });
      showSupplier();
      return;
    }
    if (step === 3 && !checkAmount()) return;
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
    <dialog ref={shell.dialogRef} id="rdSupplierAdvancePaymentDialog" className="rd-supplier-advance-dialog" onClose={onClosed}>
      <form
        ref={shell.formRef}
        method="dialog"
        noValidate
        className={wizard ? "wizard-mode" : undefined}
        onKeyDown={onKeyDown}
        onSubmit={(event) => { event.preventDefault(); if (wizard) next(); else save(); }}
      >
        <div className="dialog-heading">
          <h2>{isEdit ? "Editar pagamento" : "Registrar pagamento"}</h2>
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
                onPick={(picked) => { applySupplier(picked.id); setSupplierSearch(picked.label); }}
                onSearch={() => { setSearchRevealed(true); setTimeout(() => shell.focusField("supplierSearch"), 0); }}
              />
            </>
          )}
          {(!wizard || searchRevealed) && (
            <label>Fornecedor
              <input
                name="supplierSearch"
                type="search"
                list="rdSupplierAdvanceSupplierOptions"
                autoComplete="off"
                required
                placeholder="Digite o nome do fornecedor"
                value={supplierSearch}
                onChange={(event) => { setSupplierSearch(event.target.value); syncSupplier(event.target.value); }}
              />
            </label>
          )}
          <datalist id="rdSupplierAdvanceSupplierOptions">
            {state.suppliers.map((entry) => <option key={entry.id} value={mod.supplierOptionLabel(entry)} />)}
          </datalist>
          {hint && <p className="hint">{hint}</p>}
        </div>

        <DateStep shell={shell} number={2} date={date} setDate={setDate} today={today} />
        <div {...stepClass(wizard, 3, step)}>
          {wizard && <h3 className="wizard-step-title">Valor</h3>}
          <label>Valor pago<input name="amount" type="number" min="0.01" step="0.01" required={!wizard} value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
        </div>
        <div {...stepClass(wizard, 4, step)}>
          {wizard ? (
            <>
              <h3 className="wizard-step-title">Forma</h3>
              <WizardChoice columns={3} options={METHOD_OPTIONS} value={method} onChoose={(value) => { setMethod(value); shell.focusNextLater(); }} />
            </>
          ) : (
            <label>Forma
              <select name="method" value={method} onChange={(event) => setMethod(event.target.value)}>
                {/* Pagamento novo comeca sem forma escolhida (campo em branco), como no antigo. */}
                {!METHODS.includes(method) && <option value={method} hidden />}
                {METHODS.map((value) => <option key={value}>{value}</option>)}
              </select>
            </label>
          )}
        </div>
        <div {...stepClass(wizard, 5, step)}>
          {wizard && <h3 className="wizard-step-title">Observação</h3>}
          <label>Observação<input name="note" value={note} onChange={(event) => setNote(oneLine(event.target.value))} /></label>
        </div>
        {/* No desktop fica vazio, como no antigo (mesmo espaco antes dos botoes). */}
        <div {...stepClass(wizard, 6, step)}>
          {wizard && <h3 className="wizard-step-title">Confirmação</h3>}
          {wizard && step === shell.stepCount && (
            <WizardSummary rows={[
              ["Fornecedor", supplierSearch || "-"],
              ["Data", app.formatDate(date)],
              ["Valor", formatMoney(Number(amount || 0))],
              ["Forma", method || "Não informada"],
              note ? ["Observação", note] : null
            ]} />
          )}
        </div>
        {!wizard && (
          <div className="dialog-actions">
            <button className="secondary" type="button" onClick={shell.close}>Cancelar</button>
            <button className="primary" type="submit">Registrar pagamento</button>
          </div>
        )}
      </form>
      {wizard && <WizardNav ref={shell.nextButtonRef} step={step} total={shell.stepCount} lastLabel="Registrar pagamento" onBack={shell.back} onNext={next} />}
    </dialog>
  );
}
