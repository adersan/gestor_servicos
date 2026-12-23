/**
 * "Forma de pagamento" (#paymentMethodDialog) e "Tabela de precos" (#priceTableDialog) em React.
 * Mesmos campos, classes de CSS e Enter dos dialogos antigos; a gravacao e a mesma
 * (window.savePaymentMethod/savePriceTable). A forma de pagamento e etapa a etapa no celular/tablet
 * (6 passos, igual ao paymentMethodWizard); a tabela de precos e um campo so, igual em todas as telas.
 */
import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import { app, type PaymentMethodRecord } from "@/adminDialogs/bridge";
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

const METHOD_TYPES = ["PIX", "Dinheiro", "Cartão de crédito", "Outro"];
const STEP_COUNT = 6;

export interface PaymentMethodOpenArgs { key: number; item: PaymentMethodRecord | null }

export function PaymentMethodDialog({ args, onClosed }: { args: PaymentMethodOpenArgs; onClosed: () => void }) {
  const { item } = args;
  const [type, setType] = useState(item?.type || "PIX");
  const [name, setName] = useState(item?.name || "");
  const [details, setDetails] = useState(item?.details || "");
  const [link, setLink] = useState(item?.link || "");
  const [active, setActive] = useState(item?.active ?? true);
  const [wizard] = useState(isWizardScreen);
  const [step, setStep] = useState(1);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const nextButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    dialogRef.current?.showModal();
    if (!wizard) setTimeout(() => focusField("name"), 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!wizard) return;
    const timer = setTimeout(() => {
      const container = formRef.current?.querySelector(`.wizard-step[data-step="${step}"]`);
      const target = container && step !== 1 && step !== 5 ? firstStepField(container) : null;
      (target || nextButtonRef.current)?.focus({ preventScroll: true });
    }, 0);
    return () => clearTimeout(timer);
  }, [step, wizard]);

  const focusField = (fieldName: string) => (formRef.current?.elements.namedItem(fieldName) as HTMLElement | null)?.focus();
  const focusNextLater = () => setTimeout(() => nextButtonRef.current?.focus(), 0);
  const close = () => dialogRef.current?.close();
  const showField = (fieldName: string, fieldStep: number) => {
    if (wizard && fieldStep !== step) setStep(fieldStep);
    setTimeout(() => focusField(fieldName), 30);
  };

  function linkIsValid() {
    const field = formRef.current?.elements.namedItem("link") as HTMLInputElement | null;
    return !link.trim() || !field || field.checkValidity();
  }

  function checkLink() {
    if (linkIsValid()) return true;
    app.showAppAlert("Informe um link válido, começando com https://", { type: "warning" });
    showField("link", 4);
    return false;
  }

  function save() {
    if (!name.trim()) {
      app.showAppAlert("Informe o nome para exibição.", { type: "warning" });
      showField("name", 2);
      return;
    }
    if (!checkLink()) return;
    const result = app.savePaymentMethod({ methodId: item?.id || "", type, name, details, link, active }, { onCommitted: close });
    if (!result.ok) {
      app.showAppAlert(result.error, { type: "warning" });
      showField("name", 2);
    }
  }

  function next() {
    if (step >= STEP_COUNT) { save(); return; }
    if (step === 2 && !name.trim()) {
      app.showAppAlert("Informe o nome para exibição.", { type: "warning" });
      showField("name", 2);
      return;
    }
    if (step === 4 && !checkLink()) return;
    setStep(step + 1);
  }

  // Enter: proximo campo; Chave/instrucoes (textarea) quebra linha. No etapa a etapa avanca a etapa.
  function onKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key !== "Enter" || event.shiftKey) return;
    const target = event.target as HTMLElement;
    if (target.tagName === "BUTTON" || target.tagName === "TEXTAREA") { event.stopPropagation(); return; }
    event.preventDefault();
    event.stopPropagation();
    if (wizard) { next(); return; }
    if (formRef.current) focusNextFormField(formRef.current, target);
  }

  return (
    <dialog ref={dialogRef} id="rdPaymentMethodDialog" className="rd-payment-method-dialog" onClose={onClosed}>
      <form
        ref={formRef}
        method="dialog"
        noValidate
        className={wizard ? "wizard-mode" : undefined}
        onKeyDown={onKeyDown}
        onSubmit={(event) => { event.preventDefault(); if (wizard) next(); else save(); }}
      >
        <div className="dialog-heading">
          <h2>{item ? "Editar forma de pagamento" : "Nova forma de pagamento"}</h2>
          <button className="icon-button" type="button" aria-label="Fechar" onClick={close}>×</button>
        </div>
        {wizard && <WizardProgress step={step} total={STEP_COUNT} />}

        <div {...stepClass(wizard, 1, step)}>
          {wizard ? (
            <>
              <h3 className="wizard-step-title">Tipo</h3>
              <WizardChoice options={METHOD_TYPES.map((value) => ({ value, label: value }))} value={type} onChoose={(value) => { setType(value); focusNextLater(); }} />
            </>
          ) : (
            <label>Tipo
              <select name="type" required value={type} onChange={(event) => setType(event.target.value)}>
                {METHOD_TYPES.map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
          )}
        </div>
        <div {...stepClass(wizard, 2, step)}>
          {wizard && <h3 className="wizard-step-title">Nome para exibição</h3>}
          <label>Nome para exibição<input name="name" required placeholder="Ex.: PIX Nubank" value={name} onChange={(event) => setName(event.target.value)} /></label>
        </div>
        <div {...stepClass(wizard, 3, step)}>
          {wizard && <h3 className="wizard-step-title">Chave ou instruções</h3>}
          <label>Chave ou instruções
            <textarea name="details" rows={3} placeholder="CPF, telefone, e-mail, chave aleatória ou instruções" value={details} onChange={(event) => setDetails(event.target.value)} />
          </label>
        </div>
        <div {...stepClass(wizard, 4, step)}>
          {wizard && <h3 className="wizard-step-title">Link de pagamento</h3>}
          <label>Link de pagamento<input name="link" type="url" placeholder="Futuro link do Nubank" value={link} onChange={(event) => setLink(event.target.value)} /></label>
        </div>
        <div {...stepClass(wizard, 5, step)}>
          {wizard ? (
            <>
              <h3 className="wizard-step-title">Disponível nas cobranças</h3>
              <WizardChoice options={[{ value: "1", label: "Sim" }, { value: "0", label: "Não" }]} value={active ? "1" : "0"} onChoose={(value) => { setActive(value === "1"); focusNextLater(); }} />
            </>
          ) : (
            <label className="checkbox-label"><input name="active" type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} /> Disponível nas cobranças</label>
          )}
        </div>
        {/* No desktop fica vazio, como no antigo (mesmo espaco antes dos botoes). */}
        <div {...stepClass(wizard, 6, step)}>
          {wizard && <h3 className="wizard-step-title">Confirmação</h3>}
          {wizard && step === STEP_COUNT && (
            <WizardSummary rows={[
              ["Tipo", type],
              ["Nome para exibição", name || "-"],
              details ? ["Chave ou instruções", details] : null,
              link ? ["Link de pagamento", link] : null,
              ["Disponível nas cobranças", active ? "Sim" : "Não"]
            ]} />
          )}
        </div>
        {!wizard && (
          <div className="dialog-actions">
            <button className="secondary" type="button" onClick={close}>Cancelar</button>
            <button className="primary" type="submit">Salvar forma de pagamento</button>
          </div>
        )}
      </form>
      {wizard && <WizardNav ref={nextButtonRef} step={step} total={STEP_COUNT} lastLabel="Salvar forma de pagamento" onBack={() => (step <= 1 ? close() : setStep(step - 1))} onNext={next} />}
    </dialog>
  );
}

// ---------------------------------------------------------------------------------------------
export interface PriceTableOpenArgs { key: number; originalName: string }

export function PriceTableDialog({ args, onClosed }: { args: PriceTableOpenArgs; onClosed: () => void }) {
  const { originalName } = args;
  const [name, setName] = useState(originalName);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    dialogRef.current?.showModal();
    setTimeout(() => inputRef.current?.focus(), 0);
  }, []);

  const close = () => dialogRef.current?.close();

  function save() {
    const result = app.savePriceTable({ originalName, name }, { onCommitted: close });
    if (!result.ok) {
      app.showAppAlert(result.error, { type: "warning" });
      inputRef.current?.focus();
    }
  }

  return (
    <dialog ref={dialogRef} id="rdPriceTableDialog" className="rd-price-table-dialog" onClose={onClosed}>
      <form
        method="dialog"
        noValidate
        onKeyDown={(event: KeyboardEvent<HTMLFormElement>) => {
          if (event.key !== "Enter" || event.shiftKey || (event.target as HTMLElement).tagName === "BUTTON") return;
          event.preventDefault();
          event.stopPropagation();
          save();
        }}
        onSubmit={(event) => { event.preventDefault(); save(); }}
      >
        <div className="dialog-heading">
          <h2>{originalName ? "Editar tabela" : "Nova tabela"}</h2>
          <button className="icon-button" type="button" aria-label="Fechar" onClick={close}>×</button>
        </div>
        <label>Nome da tabela<input ref={inputRef} name="name" required placeholder="Ex.: Tabela 04" value={name} onChange={(event) => setName(event.target.value)} /></label>
        <div className="dialog-actions">
          <button className="secondary" type="button" onClick={close}>Cancelar</button>
          <button className="primary" type="submit">Salvar tabela</button>
        </div>
      </form>
    </dialog>
  );
}
