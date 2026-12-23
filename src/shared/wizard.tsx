/**
 * Pecas do etapa a etapa dos dialogos do admin em React (celular/tablet). Mesmas classes de CSS
 * do createDialogWizard do app.js (.wizard-progress, .wizard-step, .wizard-choice-btn,
 * .wizard-nav, .wizard-summary), entao o visual e o mesmo do dialogo antigo.
 */
import { forwardRef } from "react";

export const WIZARD_QUERY = "(max-width: 1024px)";

export function isWizardScreen() {
  return window.matchMedia(WIZARD_QUERY).matches;
}

// Primeiro campo digitavel da etapa (a data nunca recebe foco sozinha: abriria o seletor nativo).
export function firstStepField(container: Element): HTMLElement | null {
  const candidates = container.querySelectorAll<HTMLInputElement>("input, select, textarea");
  for (const candidate of Array.from(candidates)) {
    if (["hidden", "date", "checkbox"].includes(candidate.type) || candidate.disabled) continue;
    if (candidate.closest(".hidden")) continue;
    return candidate;
  }
  return null;
}

// Enter no desktop, igual ao Enter generico dos dialogos antigos (app.js, document keydown):
// vai para o proximo campo visivel (pulando o campo "date") e, no ultimo, envia o formulario.
export function focusNextFormField(form: HTMLFormElement, target: HTMLElement) {
  const fields = Array.from(form.querySelectorAll<HTMLInputElement>("input, select, textarea"))
    .filter((field) => !field.disabled && field.type !== "hidden" && field.offsetParent !== null);
  const index = fields.indexOf(target as HTMLInputElement);
  const next = index < 0 ? null : fields.slice(index + 1).find((field) => field.name !== "date");
  if (next) next.focus();
  else form.requestSubmit();
}

export function WizardProgress({ step, total }: { step: number; total: number }) {
  return (
    <div className="wizard-progress">
      <div className="wizard-progress-track"><div className="wizard-progress-fill" style={{ width: `${(step / total) * 100}%` }} /></div>
      <span className="wizard-progress-label">Passo {step}</span>
    </div>
  );
}

export function WizardChoice({ options, value, onChoose, columns = 2 }: {
  options: Array<{ value: string; label: string }>;
  value: string;
  onChoose: (value: string) => void;
  columns?: 2 | 3;
}) {
  return (
    <div className={`wizard-choice${columns === 3 ? " wizard-choice-3" : ""}`}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className={`wizard-choice-btn${value === option.value ? " selected" : ""}`}
          onClick={() => onChoose(option.value)}
        >{option.label}</button>
      ))}
    </div>
  );
}

export function WizardSummary({ rows }: { rows: Array<[string, string] | null | false> }) {
  return (
    <div className="wizard-summary">
      {rows.filter(Boolean).map((row) => {
        const [label, value] = row as [string, string];
        return <div key={label} className="wizard-summary-row"><span className="wizard-summary-label">{label}</span><strong>{value}</strong></div>;
      })}
    </div>
  );
}

export const WizardNav = forwardRef<HTMLButtonElement, {
  step: number;
  total: number;
  busy?: boolean;
  busyLabel?: string;
  lastLabel: string;
  onBack: () => void;
  onNext: () => void;
}>(function WizardNav({ step, total, busy, busyLabel = "Salvando...", lastLabel, onBack, onNext }, ref) {
  return (
    <div className={`wizard-nav${step === 1 ? " single-button" : ""}`}>
      {step > 1 && <button type="button" className="secondary" onClick={onBack}>Voltar</button>}
      <button ref={ref} type="button" className="primary" disabled={busy} onClick={onNext}>
        {step === total ? (busy ? busyLabel : lastLabel) : "Continuar"}
      </button>
    </div>
  );
});

export function stepClass(wizard: boolean, number: number, current: number) {
  if (!wizard) return {};
  return { className: number === current ? "wizard-step" : "wizard-step hidden", "data-step": number };
}

export interface PickerItem { id: string; label: string }
export const PICKER_PAGE_SIZE = 6;

// Botoes paginados (6 por pagina, mais usados primeiro), igual ao renderPicker do createDialogWizard:
// Voltar/Buscar/Mais embaixo; "Buscar" revela o campo de digitar.
export function WizardPicker({ items, selected, page, onPage, onPick, onSearch }: {
  items: PickerItem[];
  selected: string[];
  page: number;
  onPage: (page: number) => void;
  onPick: (item: PickerItem) => void;
  onSearch: () => void;
}) {
  const totalPages = Math.max(1, Math.ceil(items.length / PICKER_PAGE_SIZE));
  const current = Math.min(Math.max(page, 0), totalPages - 1);
  const pageItems = items.slice(current * PICKER_PAGE_SIZE, current * PICKER_PAGE_SIZE + PICKER_PAGE_SIZE);
  const selectedSet = new Set(selected.filter(Boolean));
  return (
    <div className="wizard-picker">
      <div className="wizard-picker-grid">
        {pageItems.length
          ? pageItems.map((pickerItem) => (
            <button
              key={pickerItem.id}
              type="button"
              className={`wizard-choice-btn${selectedSet.has(pickerItem.id) ? " selected" : ""}`}
              onClick={() => onPick(pickerItem)}
            >{pickerItem.label}</button>
          ))
          : <span className="field-hint">Nada cadastrado ainda.</span>}
      </div>
      <div className="wizard-picker-nav">
        <button type="button" className="secondary" disabled={current === 0} onClick={() => onPage(current - 1)}>Voltar</button>
        <button type="button" className="secondary" onClick={onSearch}>Buscar</button>
        <button type="button" className="secondary" disabled={current >= totalPages - 1} onClick={() => onPage(current + 1)}>Mais</button>
      </div>
    </div>
  );
}
