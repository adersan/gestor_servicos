/**
 * Cadastro de servico ("Novo servico"/"Editar servico") em React. Mesmos campos, classes de CSS e
 * Enter do #catalogDialog antigo; a gravacao e a mesma (window.saveCatalogItem). Desktop: formulario
 * completo. Celular/tablet (<=1024px): etapa a etapa em 5 passos, igual ao catalogWizard do app.js.
 */
import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import {
  app,
  adminState,
  formatMoney,
  type CatalogRecord,
  type SupplierRecord,
  type SupplierServiceRecord
} from "@/adminDialogs/bridge";
import {
  WizardNav,
  WizardProgress,
  WizardSummary,
  firstStepField,
  focusNextFormField,
  isWizardScreen,
  stepClass
} from "@/shared/wizard";

export interface CatalogOpenArgs {
  key: number;
  item: CatalogRecord | null;
}

const STEP_COUNT = 5;

// Mesmos rotulos e buscas do antigo (catalogLinkSupplierLabel/catalogLinkServiceLabel,
// catalogLinkSupplier/catalogLinkService).
const supplierLabel = (supplier?: SupplierRecord | null) => (supplier ? `${supplier.name}${supplier.isDefault ? " (padrão)" : ""}` : "");
function serviceLabel(service?: SupplierServiceRecord | null) {
  if (!service) return "";
  const name = service.code ? `${service.code} - ${service.name}` : service.name;
  return `${name} · ${formatMoney(Number(service.cost || 0))}`;
}

function findLinkSupplier(value: string): SupplierRecord | null {
  const search = app.searchableText(value);
  if (!search) return null;
  const suppliers = adminState().suppliers || [];
  const exact = suppliers.find((item) => app.searchableText(supplierLabel(item)) === search || app.searchableText(item.name) === search);
  if (exact) return exact;
  const partial = suppliers.filter((item) => app.searchableText(item.name).includes(search));
  return partial.length === 1 ? partial[0] : null;
}

function supplierServicesOf(supplier: SupplierRecord | null) {
  return (adminState().supplierServices || []).filter((item) => supplier && item.supplierId === supplier.id && item.active !== false);
}

function findLinkService(supplier: SupplierRecord | null, value: string): SupplierServiceRecord | null {
  const search = app.searchableText(value);
  if (!supplier || !search) return null;
  const services = supplierServicesOf(supplier);
  const exact = services.find((item) =>
    app.searchableText(serviceLabel(item)) === search
    || app.searchableText(item.name) === search
    || (item.code && app.searchableText(item.code) === search));
  if (exact) return exact;
  const partial = services.filter((item) => app.searchableText(serviceLabel(item)).includes(search));
  return partial.length === 1 ? partial[0] : null;
}

export function CatalogDialog({ args, onClosed }: { args: CatalogOpenArgs; onClosed: () => void }) {
  const { item } = args;
  const state = adminState();
  const priceTables = state.priceTables || [];
  const [code, setCode] = useState(() => (item ? item.code || "" : app.nextCatalogCode()));
  const [name, setName] = useState(item?.name || "");
  const [prices, setPrices] = useState<Record<string, string>>(() =>
    Object.fromEntries(priceTables.map((table) => [table, item ? Number(item.prices?.[table] || 0).toFixed(2) : ""])));
  const [links, setLinks] = useState<string[]>(() => [...(item?.supplierServiceIds || [])]);
  const [linkSupplierSearch, setLinkSupplierSearch] = useState("");
  const [linkServiceSearch, setLinkServiceSearch] = useState("");
  const [wizard] = useState(isWizardScreen);
  const [step, setStep] = useState(1);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const nextButtonRef = useRef<HTMLButtonElement>(null);

  const linkSupplier = findLinkSupplier(linkSupplierSearch);
  const linkServiceOptions = supplierServicesOf(linkSupplier)
    .sort((a, b) => (Number(a.code) || Infinity) - (Number(b.code) || Infinity) || a.name.localeCompare(b.name, "pt-BR"));

  useEffect(() => {
    dialogRef.current?.showModal();
    if (!wizard) {
      setTimeout(() => {
        const field = formRef.current?.elements.namedItem("code") as HTMLInputElement | null;
        field?.focus();
        field?.select();
      }, 0);
    }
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

  function element(fieldName: string) {
    return (formRef.current?.elements.namedItem(fieldName) as HTMLElement | null) || null;
  }

  function focusLater(fieldName: string, targetStep?: number) {
    if (wizard && targetStep && targetStep !== step) setStep(targetStep);
    setTimeout(() => element(fieldName)?.focus(), 30);
  }

  function close() {
    dialogRef.current?.close();
  }

  function codeTaken(value: string) {
    const trimmed = value.trim();
    return Boolean(trimmed) && state.catalog.some((catalogItem) => catalogItem.code === trimmed && catalogItem.id !== item?.id);
  }

  // Igual a addCatalogSupplierLink: devolve a lista nova se vinculou (ou a atual se nao havia nada
  // digitado e silentWhenEmpty); null se o que foi digitado nao e valido.
  function addLink({ silentWhenEmpty = false } = {}): string[] | null {
    if (!linkServiceSearch.trim()) {
      if (!silentWhenEmpty) {
        app.showAppAlert("Escolha o serviço do fornecedor para vincular.", { type: "warning" });
        focusLater("linkSupplierServiceSearch");
      }
      return silentWhenEmpty ? links : null;
    }
    if (!linkSupplier) {
      app.showAppAlert("Selecione um fornecedor válido da lista.", { type: "warning" });
      focusLater("linkSupplierSearch", 4);
      return null;
    }
    const service = findLinkService(linkSupplier, linkServiceSearch);
    if (!service) {
      app.showAppAlert("Nenhum serviço deste fornecedor encontrado com esse código ou nome.", { type: "warning" });
      focusLater("linkSupplierServiceSearch", 4);
      return null;
    }
    setLinkServiceSearch("");
    if (links.includes(service.id)) {
      // Ja esta na lista: so limpa o campo (nao bloqueia Continuar/Salvar por causa de um repetido).
      if (!silentWhenEmpty) app.showAppAlert("Este serviço do fornecedor já está vinculado.", { type: "warning" });
      return links;
    }
    const next = [...links, service.id];
    setLinks(next);
    focusLater("linkSupplierServiceSearch");
    return next;
  }

  function save() {
    if (codeTaken(code)) {
      app.showAppAlert("Este código já está sendo usado por outro serviço.", { type: "warning" });
      focusLater("code", 1);
      return;
    }
    // Servico do fornecedor digitado sem apertar "+" entra no vinculo ao salvar; se for invalido, nao salva.
    const finalLinks = addLink({ silentWhenEmpty: true });
    if (!finalLinks) return;
    const result = app.saveCatalogItem({ catalogId: item?.id || "", code, name, prices, supplierServiceIds: finalLinks }, { onCommitted: close });
    if (!result.ok) {
      app.showAppAlert(result.error, { type: "warning" });
      if (result.field === "code") focusLater("code", 1);
      else if (result.field === "name") focusLater("name", 2);
      else if (result.field?.startsWith("price:")) focusLater(result.field, 3);
    }
  }

  // --- Etapas (mesmas validacoes do catalogWizard) ---
  function validateStep(current: number) {
    if (current === 1 && codeTaken(code)) {
      app.showAppAlert("Este código já está sendo usado por outro serviço.", { type: "warning" });
      focusLater("code");
      return false;
    }
    if (current === 2 && !name.trim()) {
      app.showAppAlert("Informe o nome do serviço.", { type: "warning" });
      focusLater("name");
      return false;
    }
    if (current === 3) {
      const invalid = priceTables.find((table) => prices[table] === "" || Number(prices[table]) < 0);
      if (invalid) {
        app.showAppAlert("Informe o preço para todas as tabelas.", { type: "warning" });
        focusLater(`price:${invalid}`);
        return false;
      }
    }
    if (current === 4 && !addLink({ silentWhenEmpty: true })) return false;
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

  function onKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key !== "Enter" || event.shiftKey) return;
    const target = event.target as HTMLInputElement;
    if (target.tagName === "BUTTON") return;
    event.preventDefault();
    event.stopPropagation();
    // Fornecedor + Enter -> vai pro servico. Servico com texto + Enter -> vincula e limpa pro proximo.
    // Campo vazio + Enter -> segue o fluxo normal (proximo campo / etapa / salvar).
    if (target.name === "linkSupplierSearch" && target.value.trim()) {
      if (!linkSupplier) {
        app.showAppAlert("Nenhum fornecedor encontrado com esse nome.", { type: "warning" });
        return;
      }
      setLinkSupplierSearch(supplierLabel(linkSupplier));
      element("linkSupplierServiceSearch")?.focus();
      return;
    }
    if (target.name === "linkSupplierServiceSearch" && target.value.trim()) {
      addLink();
      return;
    }
    if (wizard) { wizardNext(); return; }
    if (formRef.current) focusNextFormField(formRef.current, target);
  }

  const linkedRows = links.map((id) => {
    const service = state.supplierServices.find((entry) => entry.id === id);
    const supplier = service ? state.suppliers.find((entry) => entry.id === service.supplierId) : null;
    return { id, service, supplier };
  });

  return (
    <dialog ref={dialogRef} id="rdCatalogDialog" className="rd-catalog-dialog" onClose={onClosed}>
      <form
        ref={formRef}
        method="dialog"
        className={wizard ? "wizard-mode" : undefined}
        onKeyDown={onKeyDown}
        onSubmit={(event) => { event.preventDefault(); if (wizard) wizardNext(); else save(); }}
      >
        <div className="dialog-heading">
          <h2>{item ? "Editar serviço" : "Novo serviço"}</h2>
          <button className="icon-button" type="button" aria-label="Fechar" onClick={close}>×</button>
        </div>
        {wizard && <WizardProgress step={step} total={STEP_COUNT} />}

        <div {...stepClass(wizard, 1, step)}>
          {wizard && <h3 className="wizard-step-title">Código numérico</h3>}
          <label>Código numérico<input name="code" inputMode="numeric" pattern="[0-9]*" placeholder="Ex.: 10" value={code} onChange={(event) => setCode(event.target.value)} /></label>
        </div>

        <div {...stepClass(wizard, 2, step)}>
          {wizard && <h3 className="wizard-step-title">Nome do serviço</h3>}
          <label>Nome do serviço<input name="name" required placeholder="Ex.: Vistoria" value={name} onChange={(event) => setName(event.target.value)} /></label>
        </div>

        <div {...stepClass(wizard, 3, step)}>
          {wizard && <h3 className="wizard-step-title">Preços</h3>}
          <div className="price-fields">
            {priceTables.map((table) => (
              <label key={table}>{table}
                <input
                  name={`price:${table}`}
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={prices[table] ?? ""}
                  onChange={(event) => setPrices((current) => ({ ...current, [table]: event.target.value }))}
                />
              </label>
            ))}
          </div>
        </div>

        <div {...stepClass(wizard, 4, step)}>
          {wizard && <h3 className="wizard-step-title">Serviços de fornecedor vinculados</h3>}
          <section className="supplier-service-section catalog-supplier-links">
            {!wizard && <strong className="catalog-supplier-links-title">Serviços de fornecedor vinculados</strong>}
            <span className="field-hint">Opcional. Ao lançar este serviço, os itens abaixo já entram na parte de fornecedor do lançamento.</span>
            <label>Fornecedor
              <input
                name="linkSupplierSearch"
                type="search"
                list="rdCatalogSupplierOptions"
                autoComplete="off"
                placeholder="Digite o nome do fornecedor"
                value={linkSupplierSearch}
                onChange={(event) => setLinkSupplierSearch(event.target.value)}
              />
            </label>
            <datalist id="rdCatalogSupplierOptions">
              {state.suppliers.map((supplier) => <option key={supplier.id} value={supplierLabel(supplier)} />)}
            </datalist>
            <label>Serviço do fornecedor
              <span className="supplier-service-entry-row">
                <input
                  name="linkSupplierServiceSearch"
                  type="search"
                  list="rdCatalogSupplierServiceOptions"
                  autoComplete="off"
                  placeholder="Digite o código ou nome"
                  value={linkServiceSearch}
                  onChange={(event) => setLinkServiceSearch(event.target.value)}
                />
                <button className="secondary" type="button" aria-label="Vincular serviço do fornecedor" onClick={() => addLink()}>+</button>
              </span>
            </label>
            <datalist id="rdCatalogSupplierServiceOptions">
              {linkServiceOptions.map((service) => <option key={service.id} value={serviceLabel(service)} />)}
            </datalist>
            <div className="client-supplier-service-list">
              {linkedRows.map(({ id, service, supplier }, index) => {
                const label = service ? (service.code ? `${service.code} - ${service.name}` : service.name) : "Serviço removido do fornecedor";
                return (
                  <div key={id} className="client-supplier-service-item">
                    <span>{label}<small>{supplier?.name || "Fornecedor"}</small></span>
                    <strong>{service ? formatMoney(Number(service.cost || 0)) : "-"}</strong>
                    <button type="button" aria-label={`Remover ${label}`} onClick={() => setLinks(links.filter((_, position) => position !== index))}>×</button>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        {/* No desktop fica vazio, como no antigo (mesmo espaco antes dos botoes). */}
        <div {...stepClass(wizard, 5, step)}>
          {wizard && <h3 className="wizard-step-title">Confirmação</h3>}
          {wizard && step === STEP_COUNT && (
            <WizardSummary rows={[
              ["Código", code.trim() || "-"],
              ["Nome do serviço", name.trim() || "-"],
              ...priceTables.map((table) => [table, formatMoney(Number(prices[table] || 0))] as [string, string]),
              ["Fornecedor vinculado", linkedRows.length
                ? linkedRows.map(({ service, supplier }) => (service ? `${service.name} (${supplier?.name || "Fornecedor"})` : "Serviço removido")).join(", ")
                : "Nenhum"]
            ]} />
          )}
        </div>

        {!wizard && (
          <div className="dialog-actions">
            <button className="secondary" type="button" onClick={close}>Cancelar</button>
            <button className="primary" type="submit">Salvar serviço</button>
          </div>
        )}
      </form>
      {wizard && <WizardNav ref={nextButtonRef} step={step} total={STEP_COUNT} lastLabel="Salvar serviço" onBack={wizardBack} onNext={wizardNext} />}
    </dialog>
  );
}
