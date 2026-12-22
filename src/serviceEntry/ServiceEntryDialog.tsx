/**
 * Dialogo "Lancar servico" em React. Mesmos campos, mesmas classes de CSS e mesmo
 * Enter-avanca do #serviceDialog vanilla; a gravacao e a mesma (window.saveServiceEntry).
 * Desktop: formulario completo. Celular/tablet (<=1024px): etapa a etapa em 10 passos,
 * igual ao vanilla (setServiceWizardMode/goToServiceWizardStep/validateServiceWizardStep).
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";

import type { ServiceEntry } from "@/types/global";
import {
  app,
  catalogById,
  defaultSupplier,
  entryState,
  findSupplier,
  findSupplierService,
  formatMoney,
  supplierById,
  supplierOptionLabel,
  supplierServiceById,
  supplierServiceOptionLabel,
  withCatalogSupplierLinks,
  type AdditionalValue,
  type ImportRequest,
  type PickerItem,
  type SupplierValue
} from "@/serviceEntry/bridge";

export interface OpenArgs {
  key: number;
  item: ServiceEntry | null;
  preferredClientId: string;
  request: ImportRequest | null;
}

type FieldName =
  | "clientSearch" | "requestedBy" | "date" | "catalogSearch" | "reference" | "amount"
  | "hasAdditionalServices" | "additionalCatalogSearch" | "additionalAmount"
  | "hasSupplierService" | "supplierSearch" | "supplierServiceSearch" | "supplierAmount" | "status";

const WIZARD_STEP_COUNT = 10;
const PICKER_PAGE_SIZE = 6;
type PickerKey = "catalog" | "additionalCatalog" | "supplier" | "supplierService";

// Em qual etapa fica cada campo (para levar o foco ao campo com erro ao salvar).
const FIELD_STEP: Record<string, number> = {
  clientSearch: 1, requestedBy: 1, date: 2, catalogSearch: 3, reference: 4, amount: 5,
  additionalCatalogSearch: 6, additionalAmount: 6, supplierSearch: 7,
  supplierServiceSearch: 8, supplierAmount: 8, status: 9
};
const FIELD_PICKER: Record<string, PickerKey> = {
  catalogSearch: "catalog", additionalCatalogSearch: "additionalCatalog",
  supplierSearch: "supplier", supplierServiceSearch: "supplierService"
};

// Primeiro campo digitavel da etapa (a data nunca recebe foco sozinha: abriria o seletor nativo).
function firstStepField(container: Element): HTMLElement | null {
  const candidates = container.querySelectorAll<HTMLInputElement>("input, select, textarea");
  for (const candidate of Array.from(candidates)) {
    if (["hidden", "date", "checkbox"].includes(candidate.type) || candidate.disabled) continue;
    if (candidate.closest(".hidden")) continue;
    return candidate;
  }
  return null;
}

function WizardPicker({ items, selected, page, onPage, onPick, onSearch }: {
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

function YesNo({ question, value, onChoose }: { question: string; value: boolean; onChoose: (value: boolean) => void }) {
  return (
    <div className="wizard-yesno">
      <span className="wizard-question">{question}</span>
      <div className="wizard-yesno-buttons">
        <button type="button" className={`wizard-choice-btn${value ? " selected" : ""}`} onClick={() => onChoose(true)}>Sim</button>
        <button type="button" className={`wizard-choice-btn${!value ? " selected" : ""}`} onClick={() => onChoose(false)}>Não</button>
      </div>
    </div>
  );
}

const STATUS_OPTIONS = [
  { value: "A fazer", label: "A fazer" },
  { value: "Pronto", label: "Feito" },
  { value: "Entregue", label: "Entregue" }
];

function initialState(args: OpenArgs) {
  const { item, request, preferredClientId } = args;
  const state = entryState();
  const clientId = request?.clientId || item?.clientId || preferredClientId || "";
  const catalogId = (request?.catalogId || (item as { catalogId?: string } | null)?.catalogId || "") as string;
  const isEditablePrimary = Boolean(item) && !item!.isSecondary;
  const additional: AdditionalValue[] = isEditablePrimary
    ? state.services
      .filter((sibling) => sibling.primaryEntryId === item!.id && sibling.isSecondary && sibling.status !== "Cancelado")
      .map((sibling) => ({
        id: sibling.id,
        catalogId: (sibling as { catalogId?: string }).catalogId || "",
        amount: Number(sibling.amount),
        locked: Boolean((sibling as { billingId?: string }).billingId)
      }))
    : [];
  let supplierValues: SupplierValue[] = isEditablePrimary
    ? state.supplierEntries
      .filter((entry) => entry.clientServiceEntryId === item!.id && entry.status !== "Cancelado")
      .map((entry) => ({
        id: entry.id,
        supplierId: entry.supplierId,
        supplierServiceId: (entry as { supplierServiceId?: string }).supplierServiceId || "",
        amount: Number(entry.amount),
        locked: Boolean(entry.payableId)
      }))
    : [];
  // Vinculos do catalogo entram sozinhos so em lancamento NOVO (inclui Importar pedido).
  if (!item && catalogId) {
    supplierValues = withCatalogSupplierLinks(supplierValues, catalogById(catalogId)?.supplierServiceIds || []);
  }
  const requestedBy = request?.requestedBy || item?.requestedBy || "";
  return {
    clientId,
    clientSearch: app.clientOptionLabel(app.clientById(clientId)),
    hasRequester: Boolean(requestedBy),
    requestedBy,
    date: request?.requestedDate || item?.date || app.localDateKey(new Date()),
    catalogId,
    catalogSearch: app.catalogOptionLabel(catalogById(catalogId)),
    reference: request?.references?.length ? request.references.join("\n") : item?.reference || "",
    amount: request ? Number(request.amount || 0).toFixed(2) : item ? Number(item.amount).toFixed(2) : "",
    status: item?.status || "A fazer",
    additional,
    hasAdditional: additional.length > 0,
    supplierValues,
    hasSupplier: supplierValues.length > 0,
    linkedCatalogId: !item ? catalogId : ""
  };
}

export function ServiceEntryDialog({ args, onClosed }: { args: OpenArgs; onClosed: () => void }) {
  const { item, request } = args;
  const isEdit = Boolean(item);
  const lockedAsSecondary = Boolean(item?.isSecondary);
  const init = useMemo(() => initialState(args), [args]);

  const [clientId, setClientId] = useState(init.clientId);
  const [clientSearch, setClientSearch] = useState(init.clientSearch);
  const [hasRequester, setHasRequester] = useState(init.hasRequester);
  const [requestedBy, setRequestedBy] = useState(init.requestedBy);
  const [requesterTick, setRequesterTick] = useState(0);
  const [date, setDate] = useState(init.date);
  const [catalogId, setCatalogId] = useState(init.catalogId);
  const [catalogSearch, setCatalogSearch] = useState(init.catalogSearch);
  const [catalogError, setCatalogError] = useState("");
  const [reference, setReference] = useState(init.reference);
  const [pendingReferences, setPendingReferences] = useState<string[]>([]);
  const [amount, setAmount] = useState(init.amount);
  const [priceHint, setPriceHint] = useState(
    isEdit ? "O valor pode ser alterado somente neste lançamento."
      : request ? "Valor sugerido pelo pedido. Você pode ajustar antes de salvar."
        : "Selecione o cliente e o serviço para preencher o valor."
  );
  const [status, setStatus] = useState<string>(init.status);
  const [hasAdditional, setHasAdditional] = useState(init.hasAdditional);
  const [additional, setAdditional] = useState<AdditionalValue[]>(init.additional);
  const [additionalSearch, setAdditionalSearch] = useState("");
  const [additionalAmount, setAdditionalAmount] = useState("");
  const [additionalHint, setAdditionalHint] = useState("Escolha um serviço complementar.");
  const [hasSupplier, setHasSupplier] = useState(init.hasSupplier);
  const [supplierValues, setSupplierValues] = useState<SupplierValue[]>(init.supplierValues);
  const [supplierId, setSupplierId] = useState(defaultSupplier()?.id || "");
  const [supplierSearch, setSupplierSearch] = useState(supplierOptionLabel(defaultSupplier()));
  const [supplierServiceSearch, setSupplierServiceSearch] = useState("");
  const [supplierAmount, setSupplierAmount] = useState("");
  const [supplierServiceError, setSupplierServiceError] = useState("");
  const [saving, setSaving] = useState(false);
  const linkedCatalogId = useRef(init.linkedCatalogId);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const nextButtonRef = useRef<HTMLButtonElement>(null);

  // Etapa a etapa: decidido ao abrir, como no vanilla (setServiceWizardMode no openEntryForm).
  const [wizard] = useState(() => window.matchMedia("(max-width: 1024px)").matches);
  const [step, setStep] = useState(1);
  const [pickerPages, setPickerPages] = useState<Record<PickerKey, number>>({ catalog: 0, additionalCatalog: 0, supplier: 0, supplierService: 0 });
  const [revealed, setRevealed] = useState<Record<PickerKey, boolean>>({ catalog: false, additionalCatalog: false, supplier: false, supplierService: false });
  const [dateChoice, setDateChoice] = useState(init.date === app.localDateKey(new Date()) ? "today" : "");

  const state = entryState();
  const client = app.clientById(clientId);
  const requesterOptions = useMemo(() => (clientId ? app.requestersForClient(clientId) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [clientId, requesterTick]);
  const supplierServices = state.supplierServices.filter((service) => service.supplierId === supplierId);
  const supplierDataMissing = !state.suppliers.length || !state.supplierServices.length;
  const supplierCheckboxDisabled = lockedAsSecondary || (supplierDataMissing && !hasSupplier);

  const title = isEdit ? "Editar lançamento" : request ? "Importar pedido" : "Novo lançamento";

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    // O foco nunca fica no X: Enter ali fecharia o dialogo e perderia o que foi digitado.
    if (!wizard) setTimeout(() => field("clientSearch")?.focus(), 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Ao entrar numa etapa: foco no primeiro campo; em etapa de botoes/escolha, no Continuar
  // (Enter do teclado fisico avanca e o teclado do celular nao abre a toa).
  useEffect(() => {
    if (!wizard) return;
    const timer = setTimeout(() => {
      const container = formRef.current?.querySelector(`.wizard-step[data-step="${step}"]`);
      const pickerStep = step === 3 || (step === 6 && hasAdditional) || (step === 7 && hasSupplier) || step === 8;
      const target = container && !pickerStep ? firstStepField(container) : null;
      (target || nextButtonRef.current)?.focus({ preventScroll: true });
    }, 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  function field(name: FieldName): HTMLElement | null {
    return (formRef.current?.elements.namedItem(name) as HTMLElement | null) || null;
  }

  function focusField(name: FieldName) {
    const element = field(name);
    if (!element) return;
    element.focus();
    element.scrollIntoView({ block: "nearest" });
  }

  function close() {
    dialogRef.current?.close();
  }

  function focusLater(name: FieldName | "next") {
    setTimeout(() => {
      if (name === "next") nextButtonRef.current?.focus({ preventScroll: true });
      else focusField(name);
    }, 0);
  }

  function reveal(key: PickerKey) {
    setRevealed((current) => (current[key] ? current : { ...current, [key]: true }));
  }

  // --- Etapas ---
  function shouldSkipStep(target: number) {
    if (target === 6) return lockedAsSecondary;
    if (target === 7) return supplierCheckboxDisabled;
    if (target === 8) return supplierCheckboxDisabled || !hasSupplier;
    return false;
  }

  function goToStep(requested: number) {
    const direction = requested >= step ? 1 : -1;
    let target = Math.min(Math.max(requested, 1), WIZARD_STEP_COUNT);
    while (target > 1 && target < WIZARD_STEP_COUNT && shouldSkipStep(target)) target += direction;
    setStep(Math.min(Math.max(target, 1), WIZARD_STEP_COUNT));
  }

  // Leva ao campo com problema (erro ao salvar ou validacao): troca de etapa se precisar.
  function showField(name: FieldName) {
    if (!wizard) { focusField(name); return; }
    const target = FIELD_STEP[name];
    if (target && target !== step) setStep(target);
    if (FIELD_PICKER[name]) reveal(FIELD_PICKER[name]);
    setTimeout(() => focusField(name), 30);
  }

  function validateStep(current: number): boolean {
    if (current === 1) {
      const match = syncClient(clientSearch);
      if (!match) {
        app.showAppAlert("Selecione um cliente válido da lista.", { type: "warning" });
        showField("clientSearch");
        return false;
      }
      setClientSearch(app.clientOptionLabel(match));
    }
    if (current === 3) {
      const match = syncCatalog(catalogSearch);
      if (!match) {
        setCatalogError("O serviço é obrigatório. Escolha uma opção válida pelo código ou nome.");
        showField("catalogSearch");
        return false;
      }
      setCatalogError("");
    }
    if (current === 4) {
      if (isEdit) {
        if (!reference.trim()) {
          app.showAppAlert("Informe a placa ou referência.", { type: "warning" });
          showField("reference");
          return false;
        }
        return true;
      }
      const list = reference.trim() ? addCurrentReference() : pendingReferences;
      if (!list || !list.length) {
        app.showAppAlert("Adicione pelo menos uma placa ou referência.", { type: "warning" });
        showField("reference");
        return false;
      }
    }
    if (current === 5 && (amount === "" || Number(amount) < 0)) {
      app.showAppAlert("Informe o valor do serviço.", { type: "warning" });
      showField("amount");
      return false;
    }
    if (current === 6 && hasAdditional) {
      let count = additional.length;
      if (additionalSearch.trim() || additionalAmount) {
        if (!addAdditional()) { reveal("additionalCatalog"); return false; }
        count += 1;
      }
      if (!count) {
        app.showAppAlert('Adicione pelo menos um serviço complementar ou toque em "Não".', { type: "warning" });
        showField("additionalCatalogSearch");
        return false;
      }
    }
    if (current === 7 && hasSupplier && !supplierId) {
      app.showAppAlert("Selecione o fornecedor.", { type: "warning" });
      showField("supplierSearch");
      return false;
    }
    if (current === 8 && hasSupplier) {
      let count = supplierValues.length;
      if (supplierServiceSearch.trim() || supplierAmount) {
        if (!addSupplierService()) { reveal("supplierService"); return false; }
        count += 1;
      }
      if (!count) {
        app.showAppAlert("Adicione pelo menos um serviço do fornecedor usando o botão +.", { type: "warning" });
        showField("supplierServiceSearch");
        return false;
      }
    }
    return true;
  }

  function wizardNext() {
    if (step >= WIZARD_STEP_COUNT) { save(); return; }
    if (validateStep(step)) goToStep(step + 1);
  }

  function wizardBack() {
    if (step <= 1) close();
    else goToStep(step - 1);
  }

  // --- Cliente / valor sugerido ---
  function applySuggestedPrice(nextClientId: string, nextCatalogId: string) {
    const nextClient = app.clientById(nextClientId);
    const catalogItem = catalogById(nextCatalogId);
    if (!nextClient || !catalogItem) {
      setPriceHint("Selecione o cliente e o serviço para preencher o valor.");
      return;
    }
    const suggested = app.catalogPriceForClient(catalogItem, nextClient);
    setAmount(suggested.toFixed(2));
    setPriceHint(`${nextClient.priceGroup}: ${formatMoney(suggested)}. Você pode editar este valor sem alterar a tabela.`);
  }

  function syncClient(value: string) {
    const match = app.uniqueClientMatch(value);
    const nextId = match?.id || "";
    if (nextId !== clientId) {
      setClientId(nextId);
      setRequestedBy("");
      applySuggestedPrice(nextId, catalogId);
    }
    return match;
  }

  function resolveClientOnEnter() {
    const match = syncClient(clientSearch);
    if (match) setClientSearch(app.clientOptionLabel(match));
    else if (clientSearch.trim() && state.clients.filter((item) => app.matchesSearch(clientSearch.trim(), item.name)).length > 1) {
      app.showAppAlert("Vários clientes encontrados. Digite mais letras do nome.", { type: "warning" });
    }
    return match;
  }

  function addRequester() {
    const current = syncClient(clientSearch);
    const result = app.addClientRequester(current?.id || "", requestedBy);
    app.showAppAlert(result.ok ? "Solicitante cadastrado." : result.message || "Informe o solicitante.", { type: result.ok ? "success" : "warning" });
    if (result.ok) {
      app.saveState();
      setRequesterTick((value) => value + 1);
    }
  }

  // --- Servico (catalogo) ---
  function syncCatalog(value: string) {
    const previous = catalogById(catalogId);
    if (previous && app.searchableText(app.catalogOptionLabel(previous)) === app.searchableText(value)) {
      setCatalogError("");
      return previous;
    }
    const match = app.itemByExactLabel(state.catalog, value, app.catalogOptionLabel);
    applyCatalog(match);
    return match;
  }

  function applyCatalog(match: ReturnType<typeof catalogById> | undefined) {
    const nextId = match?.id || "";
    if (match) setCatalogError("");
    if (nextId !== catalogId) {
      setCatalogId(nextId);
      applySuggestedPrice(clientId, nextId);
    }
    // Vinculos de fornecedor do catalogo: so lancamento novo, e so quando o servico muda.
    if (!isEdit && nextId !== linkedCatalogId.current) {
      linkedCatalogId.current = nextId;
      if (!supplierCheckboxDisabled || hasSupplier) {
        const hadLinked = supplierValues.some((value) => value.fromCatalog);
        const next = withCatalogSupplierLinks(supplierValues, match?.supplierServiceIds || []);
        setSupplierValues(next);
        if (next.some((value) => value.fromCatalog)) setHasSupplier(true);
        else if (hadLinked && !next.length) setHasSupplier(false);
      }
    }
  }

  function resolveCatalogOnEnter() {
    const match = syncCatalog(catalogSearch);
    if (match) {
      setCatalogSearch(app.catalogOptionLabel(match));
      setCatalogError("");
    } else if (catalogSearch.trim()) {
      setCatalogError("Nenhum serviço encontrado com esse código ou nome.");
    }
    return match;
  }

  // --- Referencias ---
  function addCurrentReference(): string[] | null {
    const references = reference.split(/\r?\n/).map((value) => value.trim().toUpperCase()).filter(Boolean);
    if (!references.length) return null;
    const duplicates: string[] = [];
    const next = [...pendingReferences];
    references.forEach((value) => {
      if (!next.includes(value)) next.push(value);
      else duplicates.push(value);
    });
    setPendingReferences(next);
    setReference("");
    focusField("reference");
    if (duplicates.length) {
      app.showAppAlert(`Referência já está na lista deste lançamento: ${duplicates.join(", ")}. Confira se não foi digitação errada (ex.: "O" e "0").`, { type: "warning" });
    }
    return next;
  }

  // --- Complementares ---
  function syncAdditional(value: string) {
    const match = app.itemByExactLabel(state.catalog, value, app.catalogOptionLabel);
    const suggested = client && match ? app.catalogPriceForClient(match, client) : 0;
    setAdditionalAmount(match ? suggested.toFixed(2) : "");
    setAdditionalHint(match && client
      ? `${client.priceGroup}: ${formatMoney(suggested)}. Você pode editar este valor.`
      : "Escolha um serviço complementar.");
    return match;
  }

  function addAdditional() {
    const match = app.itemByExactLabel(state.catalog, additionalSearch, app.catalogOptionLabel);
    if (!match) {
      app.showAppAlert("Selecione um serviço complementar válido.", { type: "warning" });
      focusField("additionalCatalogSearch");
      return false;
    }
    if (match.id === catalogId) {
      app.showAppAlert("O serviço complementar deve ser diferente do serviço principal.", { type: "warning" });
      return false;
    }
    if (additional.some((value) => value.catalogId === match.id)) {
      app.showAppAlert("Este serviço complementar já foi adicionado.", { type: "warning" });
      return false;
    }
    setAdditional([...additional, { catalogId: match.id, amount: Number(additionalAmount) }]);
    setAdditionalSearch("");
    setAdditionalAmount("");
    setAdditionalHint("Escolha outro serviço complementar ou salve o lançamento.");
    focusField("additionalCatalogSearch");
    return true;
  }

  async function removeAdditional(index: number) {
    const target = additional[index];
    if (target?.id && !(await app.showAppConfirm("Remover este serviço complementar já salvo? Ele será excluído ao salvar o lançamento."))) return;
    const next = additional.filter((_, position) => position !== index);
    setAdditional(next);
    if (!next.length) setHasAdditional(false);
  }

  function toggleAdditional(enabled: boolean) {
    setHasAdditional(enabled);
    if (!enabled) setAdditional(additional.filter((value) => value.id));
    setAdditionalSearch("");
    setAdditionalAmount("");
  }

  // --- Fornecedor ---
  function toggleSupplier(enabled: boolean) {
    setHasSupplier(enabled);
    if (!enabled) {
      setSupplierValues(supplierValues.filter((value) => value.id));
      return;
    }
    if (!supplierId) {
      const fallback = defaultSupplier();
      setSupplierId(fallback?.id || "");
      setSupplierSearch(supplierOptionLabel(fallback));
    }
  }

  function syncSupplierSearch(value: string) {
    const match = findSupplier(value);
    setSupplierId(match?.id || "");
    return match;
  }

  function syncSupplierService(value: string, showError: boolean) {
    const service = findSupplierService(supplierId, value);
    setSupplierAmount(service ? Number(service.cost).toFixed(2) : "");
    if (service) setSupplierServiceError("");
    else if (showError) setSupplierServiceError("Digite o código ou nome e escolha um serviço válido da lista.");
    return service;
  }

  function addSupplierService() {
    const supplier = findSupplier(supplierSearch);
    const service = supplier ? findSupplierService(supplier.id, supplierServiceSearch) : null;
    if (!supplier) {
      app.showAppAlert("Selecione o fornecedor.", { type: "warning" });
      focusField("supplierSearch");
      return false;
    }
    if (!service) {
      setSupplierServiceError("Digite o código ou nome e escolha um serviço válido da lista.");
      focusField("supplierServiceSearch");
      return false;
    }
    const cost = supplierAmount === "" ? Number(service.cost) : Number(supplierAmount);
    if (!Number.isFinite(cost) || cost < 0) {
      app.showAppAlert("Informe um custo válido para o fornecedor.", { type: "warning" });
      focusField("supplierAmount");
      return false;
    }
    if (supplierValues.some((value) => value.supplierId === supplier.id && value.supplierServiceId === service.id)) {
      app.showAppAlert("Este serviço do fornecedor já foi adicionado.", { type: "warning" });
      focusField("supplierServiceSearch");
      return false;
    }
    pushSupplierValue(supplier.id, service.id, cost);
    setSupplierServiceSearch("");
    setSupplierAmount("");
    setSupplierServiceError("");
    focusField("supplierServiceSearch");
    return true;
  }

  function pushSupplierValue(targetSupplierId: string, serviceId: string, cost: number) {
    const sameSupplier = supplierValues.find((value) => value.supplierId === targetSupplierId);
    if (sameSupplier) {
      const other = supplierServiceById(sameSupplier.supplierServiceId);
      app.showAppAlert(
        `Este lançamento já tem "${other?.name || "outro serviço"}" deste fornecedor. Se a intenção era trocar, remova o anterior na lista abaixo.`,
        { type: "warning" }
      );
    }
    setSupplierValues([...supplierValues, { supplierId: targetSupplierId, supplierServiceId: serviceId, amount: cost }]);
  }

  // --- Botoes do etapa a etapa (tocar adiciona; tocar de novo num ja adicionado remove) ---
  function pickCatalog(pickerItem: PickerItem) {
    const match = catalogById(pickerItem.id);
    setCatalogSearch(app.catalogOptionLabel(match));
    applyCatalog(match);
  }

  function pickAdditional(pickerItem: PickerItem) {
    const index = additional.findIndex((value) => value.catalogId === pickerItem.id);
    if (index >= 0) {
      if (additional[index].locked) app.showAppAlert("Este serviço complementar já está em uma cobrança e não pode ser removido aqui.", { type: "warning" });
      else removeAdditional(index);
      return;
    }
    const match = catalogById(pickerItem.id);
    if (!match || match.id === catalogId) return;
    const suggested = client ? app.catalogPriceForClient(match, client) : 0;
    setAdditional([...additional, { catalogId: match.id, amount: Number(suggested) }]);
    setAdditionalSearch("");
    setAdditionalAmount("");
    setAdditionalHint("Escolha outro serviço complementar ou salve o lançamento.");
  }

  function pickSupplier(pickerItem: PickerItem) {
    setSupplierId(pickerItem.id);
    setSupplierSearch(supplierOptionLabel(supplierById(pickerItem.id)));
    setPickerPages((pages) => ({ ...pages, supplierService: 0 }));
  }

  function pickSupplierService(pickerItem: PickerItem) {
    const index = supplierValues.findIndex((value) => value.supplierId === supplierId && value.supplierServiceId === pickerItem.id);
    if (index >= 0) {
      if (supplierValues[index].locked) app.showAppAlert("Este serviço do fornecedor já está em uma conta a pagar e não pode ser removido aqui.", { type: "warning" });
      else removeSupplierValue(index);
      return;
    }
    const service = supplierServiceById(pickerItem.id);
    if (!service) return;
    pushSupplierValue(supplierId, service.id, Number(service.cost || 0));
  }

  function searchPicker(key: PickerKey, name: FieldName) {
    reveal(key);
    focusLater(name);
  }

  async function removeSupplierValue(index: number) {
    const target = supplierValues[index];
    if (target?.id && !(await app.showAppConfirm("Remover este serviço de fornecedor já salvo? Ele será excluído ao salvar o lançamento."))) return;
    const next = supplierValues.filter((_, position) => position !== index);
    setSupplierValues(next);
    if (!next.length) setHasSupplier(false);
  }

  // Mesma regra de choosePendingRequestForForm (app.js), lendo o cliente deste dialogo.
  function importPendingRequest() {
    const current = syncClient(clientSearch);
    const requests = (state.serviceRequests || []).filter((pending) =>
      pending.status === "Novo" && (!current || pending.clientId === current.id)) as unknown as Array<ImportRequest & { status: string; serviceName?: string }>;
    if (!requests.length) {
      app.showAppAlert(current ? "Não há pedidos pendentes para este cliente." : "Não há pedidos pendentes.", { type: "warning" });
      return;
    }
    let chosen = requests[0];
    if (requests.length > 1) {
      const options = requests.slice(0, 9).map((pending, index) =>
        `${index + 1}) ${app.clientById(pending.clientId)?.name || "Cliente"} - ${pending.serviceName} - ${(pending.references || []).join(", ")}`).join("\n");
      const selected = Number(window.prompt(`Qual pedido deseja importar?\n\n${options}`));
      if (!selected || !requests[selected - 1]) return;
      chosen = requests[selected - 1];
    }
    app.importClientRequest(chosen.id);
  }

  // --- Salvar ---
  async function save() {
    if (saving) return;
    const resolvedClient = syncClient(clientSearch);
    const resolvedCatalog = syncCatalog(catalogSearch);
    setCatalogError("");
    let supplierSelection: SupplierValue[] | { error: string } | null = null;
    if (hasSupplier && !supplierCheckboxDisabled) {
      supplierSelection = supplierValues.length
        ? supplierValues.map((value) => ({ ...value }))
        : { error: "Adicione pelo menos um serviço do fornecedor usando o botão +." };
    }
    setSaving(true);
    try {
      const result = await app.saveServiceEntry({
        clientId: resolvedClient?.id || "",
        catalogId: resolvedCatalog?.id || "",
        amount,
        date,
        status,
        requestedBy: hasRequester ? requestedBy : "",
        references: reference,
        pendingReferences,
        entryId: item?.id || "",
        sourceRequestId: request?.id || "",
        hasAdditionalServices: hasAdditional && !lockedAsSecondary,
        additionalServices: additional,
        supplierSelection,
        editSupplierSelections: supplierValues.map((value) => ({ ...value }))
      }, { onCommitted: close });
      if (!result.ok) {
        if (result.cancelled) return;
        if (result.kind === "catalog") setCatalogError(result.error || "");
        else if (result.error) app.showAppAlert(result.error, { type: "warning" });
        if (result.field) showField(result.field as FieldName);
        return;
      }
      if (result.existingEntry) await result.persisted;
      else await app.finishNewServiceEntry(result);
    } finally {
      setSaving(false);
    }
  }

  // --- Enter avanca (mesma ordem do vanilla; a data e pulada) ---
  function fieldOrder(): FieldName[] {
    const order: FieldName[] = ["clientSearch"];
    if (hasRequester) order.push("requestedBy");
    order.push("catalogSearch", "reference", "amount");
    if (!lockedAsSecondary) {
      order.push("hasAdditionalServices");
      if (hasAdditional) order.push("additionalCatalogSearch", "additionalAmount");
    }
    if (!supplierCheckboxDisabled) {
      order.push("hasSupplierService");
      if (hasSupplier) order.push("supplierSearch", "supplierServiceSearch", "supplierAmount");
    }
    order.push("status");
    return order;
  }

  function focusNextFrom(name: FieldName) {
    const order = fieldOrder();
    const next = order[order.indexOf(name) + 1];
    if (next) focusField(next);
    else formRef.current?.requestSubmit();
  }

  function onKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key !== "Enter" || event.shiftKey) return;
    const target = event.target as HTMLInputElement;
    if (target.tagName === "BUTTON") return;
    const name = target.name as FieldName;
    event.preventDefault();
    // O app.js tem um Enter generico para todo "dialog form" (document keydown) que
    // tambem moveria o foco - este dialogo cuida do proprio Enter.
    event.stopPropagation();
    if (wizard) { onWizardEnter(name); return; }
    switch (name) {
      case "clientSearch": resolveClientOnEnter(); focusNextFrom(name); return;
      case "catalogSearch": resolveCatalogOnEnter(); focusNextFrom(name); return;
      case "reference":
        if (!isEdit && reference.trim()) addCurrentReference();
        else focusField("amount");
        return;
      case "hasAdditionalServices": focusField(hasAdditional ? "additionalCatalogSearch" : (!supplierCheckboxDisabled ? "hasSupplierService" : "status")); return;
      case "additionalCatalogSearch": {
        if (!additionalSearch.trim() && additional.length) {
          focusField(!supplierCheckboxDisabled ? "hasSupplierService" : "status");
          return;
        }
        const match = syncAdditional(additionalSearch);
        if (match) setAdditionalSearch(app.catalogOptionLabel(match));
        focusField("additionalAmount");
        return;
      }
      case "additionalAmount": addAdditional(); return;
      case "hasSupplierService": focusField(hasSupplier ? "supplierSearch" : "status"); return;
      case "supplierSearch": {
        const match = syncSupplierSearch(supplierSearch);
        if (match) setSupplierSearch(supplierOptionLabel(match));
        focusField("supplierServiceSearch");
        return;
      }
      case "supplierServiceSearch": {
        if (!supplierServiceSearch.trim() && supplierValues.length) { focusField("status"); return; }
        const service = syncSupplierService(supplierServiceSearch, true);
        if (service) {
          setSupplierServiceSearch(supplierServiceOptionLabel(service));
          focusField("supplierAmount");
        }
        return;
      }
      case "supplierAmount": addSupplierService(); return;
      default:
        if (name) focusNextFrom(name);
    }
  }

  // Enter no etapa a etapa (mesmo comportamento do vanilla em modo wizard).
  function onWizardEnter(name: FieldName) {
    switch (name) {
      case "clientSearch": resolveClientOnEnter(); wizardNext(); return;
      case "reference":
        if (isEdit || !reference.trim()) wizardNext();
        else addCurrentReference();
        return;
      case "catalogSearch": resolveCatalogOnEnter(); wizardNext(); return;
      case "additionalCatalogSearch": {
        if (!additionalSearch.trim() && additional.length) { wizardNext(); return; }
        const match = syncAdditional(additionalSearch);
        if (match) setAdditionalSearch(app.catalogOptionLabel(match));
        focusField("additionalAmount");
        return;
      }
      case "additionalAmount": addAdditional(); return;
      case "supplierSearch": {
        const match = syncSupplierSearch(supplierSearch);
        if (match) setSupplierSearch(supplierOptionLabel(match));
        wizardNext();
        return;
      }
      case "supplierServiceSearch": {
        if (!supplierServiceSearch.trim() && supplierValues.length) { wizardNext(); return; }
        const service = syncSupplierService(supplierServiceSearch, true);
        if (service) {
          setSupplierServiceSearch(supplierServiceOptionLabel(service));
          focusField("supplierAmount");
        }
        return;
      }
      case "supplierAmount": addSupplierService(); return;
      default: wizardNext();
    }
  }

  function stepProps(number: number) {
    if (!wizard) return {};
    return { className: number === step ? "wizard-step" : "wizard-step hidden", "data-step": number };
  }

  function summaryRows(): Array<[string, string]> {
    const typed = reference.split(/\r?\n/).map((value) => value.trim()).filter(Boolean);
    const references = [...new Set([...pendingReferences, ...typed])];
    const statusLabel = STATUS_OPTIONS.find((option) => option.value === status)?.label || status;
    const rows: Array<[string, string] | null> = [
      ["Cliente", app.clientOptionLabel(client) || "-"],
      hasRequester ? ["Solicitante", requestedBy || "-"] : null,
      ["Data", app.formatDate(date)],
      ["Serviço", app.catalogOptionLabel(catalogById(catalogId)) || "-"],
      ["Placa ou referência", references.length ? references.join(", ") : "-"],
      ["Valor", formatMoney(Number(amount || 0))],
      additional.length ? ["Complementares", `${additional.length} serviço(s) · ${formatMoney(additional.reduce((total, value) => total + Number(value.amount || 0), 0))}`] : null,
      hasSupplier && supplierValues.length ? ["Fornecedor", `${supplierValues.length} serviço(s) · ${formatMoney(supplierValues.reduce((total, value) => total + Number(value.amount || 0), 0))}`] : null,
      ["Situação", statusLabel]
    ];
    return rows.filter(Boolean) as Array<[string, string]>;
  }

  const catalogPickerItems = wizard ? app.catalogUsagePickerItems() : [];
  const additionalPickerItems = wizard ? app.catalogUsagePickerItems(catalogId) : [];
  const supplierPickerItems = wizard ? (window.supplierModule?.pickerSuppliers() || []) : [];
  const supplierServicePickerItems = wizard && supplierId ? (window.supplierModule?.pickerServicesForSupplier(supplierId) || []) : [];
  const setPage = (key: PickerKey) => (page: number) => setPickerPages((pages) => ({ ...pages, [key]: page }));

  const catalogOptions = state.catalog.map((catalogItem) => app.catalogOptionLabel(catalogItem));

  return (
    <dialog
      ref={dialogRef}
      id="rdServiceDialog"
      className="rd-service-dialog"
      onClose={onClosed}
    >
      <form
        ref={formRef}
        method="dialog"
        className={wizard ? "wizard-mode" : undefined}
        onKeyDown={onKeyDown}
        onSubmit={(event) => { event.preventDefault(); if (wizard) wizardNext(); else save(); }}
      >
        <div className="dialog-heading">
          <h2>{title}</h2>
          <div className="dialog-heading-actions">
            {!isEdit && <button className="secondary" type="button" onClick={importPendingRequest}>Importar pedido</button>}
            <button className="icon-button" type="button" aria-label="Fechar" onClick={close}>×</button>
          </div>
        </div>

        {request && (
          <div className="import-hint">
            <strong>Pedido importado do cliente</strong>
            <span>{request.references?.length || 0} referência(s) · Solicitante: {request.requestedBy || "Não informado"}</span>
            {request.notes && <small>{request.notes}</small>}
          </div>
        )}

        {wizard && (
          <div className="wizard-progress">
            <div className="wizard-progress-track"><div className="wizard-progress-fill" style={{ width: `${(step / WIZARD_STEP_COUNT) * 100}%` }} /></div>
            <span className="wizard-progress-label">Passo {step}</span>
          </div>
        )}

        <div {...stepProps(1)}>
        {wizard && <h3 className="wizard-step-title">Cliente</h3>}
        <label>Cliente
          <input
            name="clientSearch"
            type="search"
            required
            list="rdServiceClientOptions"
            autoComplete="off"
            placeholder="Digite parte do nome"
            value={clientSearch}
            onChange={(event) => { setClientSearch(event.target.value); syncClient(event.target.value); }}
          />
        </label>
        <datalist id="rdServiceClientOptions">
          {state.clients.map((option) => <option key={option.id} value={app.clientOptionLabel(option)} />)}
        </datalist>

        {wizard ? (
          <YesNo
            question="Informar solicitante do cliente?"
            value={hasRequester}
            onChoose={(value) => {
              setHasRequester(value);
              if (!value) setRequestedBy("");
              focusLater(value ? "requestedBy" : "next");
            }}
          />
        ) : (
          <label className="checkbox-label requester-toggle">
            <input
              name="hasRequester"
              type="checkbox"
              checked={hasRequester}
              onChange={(event) => { setHasRequester(event.target.checked); if (!event.target.checked) setRequestedBy(""); }}
            />
            Informar solicitante do cliente
          </label>
        )}
        {hasRequester && (
          <section className="requester-section">
            <label>Solicitante
              <span className="requester-entry-row">
                <input
                  name="requestedBy"
                  type="search"
                  list="rdServiceRequesterOptions"
                  autoComplete="off"
                  placeholder="Digite ou escolha o solicitante"
                  value={requestedBy}
                  onChange={(event) => setRequestedBy(event.target.value)}
                />
                <button className="secondary" type="button" aria-label="Adicionar solicitante" onClick={addRequester}>+</button>
              </span>
              <span className="field-hint">A lista muda conforme o cliente selecionado.</span>
            </label>
            <datalist id="rdServiceRequesterOptions">
              {requesterOptions.map((option) => <option key={option.id} value={option.name} />)}
            </datalist>
          </section>
        )}
        </div>

        <div {...stepProps(2)}>
        {wizard && (
          <>
            <h3 className="wizard-step-title">Data</h3>
            <div className="wizard-choice">
              <button
                type="button"
                className={`wizard-choice-btn${dateChoice === "today" && date === app.localDateKey(new Date()) ? " selected" : ""}`}
                onClick={() => { setDate(app.localDateKey(new Date())); setDateChoice("today"); focusLater("next"); }}
              >Hoje</button>
              <button
                type="button"
                className={`wizard-choice-btn${dateChoice === "pick" ? " selected" : ""}`}
                onClick={() => { setDateChoice("pick"); focusLater("date"); }}
              >Outra data</button>
            </div>
          </>
        )}
        <label>Data<input name="date" type="date" required value={date} onChange={(event) => setDate(event.target.value)} /></label>
        </div>

        <div {...stepProps(3)}>
        {wizard && (
          <>
            <h3 className="wizard-step-title">Serviço</h3>
            <WizardPicker
              items={catalogPickerItems}
              selected={[catalogId]}
              page={pickerPages.catalog}
              onPage={setPage("catalog")}
              onPick={pickCatalog}
              onSearch={() => searchPicker("catalog", "catalogSearch")}
            />
          </>
        )}
        {(!wizard || revealed.catalog) && (
          <label className={catalogError ? "field-invalid" : ""}>
            <span className="field-label-row"><span>Serviço</span><strong>Obrigatório</strong></span>
            <input
              name="catalogSearch"
              type="search"
              required={!wizard}
              list="rdServiceCatalogOptions"
              autoComplete="off"
              placeholder="Digite o código ou nome"
              aria-invalid={Boolean(catalogError)}
              value={catalogSearch}
              onChange={(event) => { setCatalogSearch(event.target.value); syncCatalog(event.target.value); }}
            />
            {catalogError && <span className="field-error" role="alert">{catalogError}</span>}
          </label>
        )}
        {wizard && !revealed.catalog && catalogError && <span className="field-error" role="alert">{catalogError}</span>}
        <datalist id="rdServiceCatalogOptions">
          {catalogOptions.map((label) => <option key={label} value={label} />)}
        </datalist>
        </div>

        <div {...stepProps(4)}>
        {wizard && <h3 className="wizard-step-title">Placa ou referência</h3>}
        <label>Placa ou referência
          <span className="reference-entry-row">
            <textarea
              name="reference"
              rows={4}
              placeholder={"Uma por linha. Ex.:\nABC1D23\nDEF4G56"}
              value={reference}
              onChange={(event) => setReference(event.target.value)}
            />
            {!isEdit && <button className="secondary" type="button" aria-label="Adicionar referência" onClick={addCurrentReference}>+</button>}
          </span>
          {isEdit ? (
            <span className="field-hint">Apague e digite a nova referência, depois clique em Salvar. A troca vale também para os serviços complementares e os serviços de fornecedor deste lançamento.</span>
          ) : (
            <span className="field-hint">Ao clicar em +, cada linha vira um serviço. Textos na mesma linha permanecem juntos.</span>
          )}
        </label>
        {!isEdit && pendingReferences.length > 0 && (
          <div className="reference-list">
            {pendingReferences.map((value, index) => (
              <span key={value} className="reference-chip">
                {value}
                <button type="button" aria-label={`Remover ${value}`} onClick={() => setPendingReferences(pendingReferences.filter((_, position) => position !== index))}>×</button>
              </span>
            ))}
          </div>
        )}
        </div>

        <div {...stepProps(5)}>
        {wizard && <h3 className="wizard-step-title">Valor</h3>}
        <label>Valor
          <input name="amount" type="number" min="0" step="0.01" required={!wizard} value={amount} onChange={(event) => setAmount(event.target.value)} />
          <span className="field-hint">{priceHint}</span>
        </label>
        </div>

        <div {...stepProps(6)}>
        {wizard ? (
          <>
            <h3 className="wizard-step-title">Complementares</h3>
            <YesNo
              question="Adicionar serviços complementares para a mesma referência?"
              value={hasAdditional}
              onChoose={(value) => { toggleAdditional(value); focusLater("next"); }}
            />
          </>
        ) : (
          <label className="checkbox-label additional-service-toggle">
            <input
              name="hasAdditionalServices"
              type="checkbox"
              disabled={lockedAsSecondary}
              checked={hasAdditional}
              onChange={(event) => toggleAdditional(event.target.checked)}
            />
            Adicionar serviços complementares para a mesma referência
          </label>
        )}
        {(hasAdditional || additional.length > 0) && (
          <section className="additional-services-section">
            {hasAdditional && (
              <>
                {wizard && (
                  <WizardPicker
                    items={additionalPickerItems}
                    selected={additional.map((value) => value.catalogId)}
                    page={pickerPages.additionalCatalog}
                    onPage={setPage("additionalCatalog")}
                    onPick={pickAdditional}
                    onSearch={() => searchPicker("additionalCatalog", "additionalCatalogSearch")}
                  />
                )}
                {(!wizard || revealed.additionalCatalog) && (
                  <label>Serviço complementar
                    <input
                      name="additionalCatalogSearch"
                      type="search"
                      list="rdServiceCatalogOptions"
                      autoComplete="off"
                      placeholder="Digite o código ou nome"
                      value={additionalSearch}
                      onChange={(event) => { setAdditionalSearch(event.target.value); syncAdditional(event.target.value); }}
                    />
                  </label>
                )}
                <label>Valor do complementar
                  <span className="additional-service-entry-row">
                    <input name="additionalAmount" type="number" min="0" step="0.01" value={additionalAmount} onChange={(event) => setAdditionalAmount(event.target.value)} />
                    <button className="secondary" type="button" aria-label="Adicionar serviço complementar" onClick={addAdditional}>+</button>
                  </span>
                  <span className="field-hint">{additionalHint}</span>
                </label>
              </>
            )}
            <div className="additional-service-list">
              {additional.map((value, index) => (
                <div key={value.id || value.catalogId} className="additional-service-item">
                  <span>{app.catalogOptionLabel(catalogById(value.catalogId))}</span>
                  <strong>{formatMoney(value.amount)}</strong>
                  {value.locked
                    ? <span className="locked-service-note" title="Já está em uma cobrança e não pode ser removido aqui">Em cobrança</span>
                    : <button type="button" aria-label="Remover serviço complementar" onClick={() => removeAdditional(index)}>×</button>}
                </div>
              ))}
            </div>
          </section>
        )}
        </div>

        <div {...stepProps(7)}>
        {wizard ? (
          <>
            <h3 className="wizard-step-title">Fornecedor</h3>
            <YesNo
              question="Este lançamento utiliza serviço de fornecedor?"
              value={hasSupplier}
              onChoose={(value) => { toggleSupplier(value); focusLater("next"); }}
            />
          </>
        ) : (
          <label className="checkbox-label supplier-service-toggle">
            <input
              name="hasSupplierService"
              type="checkbox"
              disabled={supplierCheckboxDisabled}
              checked={hasSupplier}
              onChange={(event) => toggleSupplier(event.target.checked)}
            />
            Este lançamento utiliza serviço de fornecedor
          </label>
        )}
        {!wizard && supplierCheckboxDisabled && !lockedAsSecondary && (
          <span className="field-hint">Cadastre um fornecedor e pelo menos um serviço para ativar esta opção.</span>
        )}
        {hasSupplier && (
          <section className="supplier-service-section">
            {wizard && (
              <WizardPicker
                items={supplierPickerItems}
                selected={[supplierId]}
                page={pickerPages.supplier}
                onPage={setPage("supplier")}
                onPick={pickSupplier}
                onSearch={() => searchPicker("supplier", "supplierSearch")}
              />
            )}
            {(!wizard || revealed.supplier) && (
              <label>Fornecedor
                <input
                  name="supplierSearch"
                  type="search"
                  list="rdServiceSupplierOptions"
                  autoComplete="off"
                  placeholder="Digite o nome do fornecedor"
                  value={supplierSearch}
                  onChange={(event) => { setSupplierSearch(event.target.value); syncSupplierSearch(event.target.value); }}
                />
              </label>
            )}
            <datalist id="rdServiceSupplierOptions">
              {state.suppliers.map((option) => <option key={option.id} value={supplierOptionLabel(option)} />)}
            </datalist>
          </section>
        )}
        </div>

        <div {...stepProps(8)}>
        {wizard && <h3 className="wizard-step-title">Serviço do fornecedor</h3>}
        {(hasSupplier || supplierValues.length > 0) && (
          <section className="supplier-service-section">
            {hasSupplier && (
              <>
                {wizard && (
                  <WizardPicker
                    items={supplierServicePickerItems}
                    selected={supplierValues.filter((value) => value.supplierId === supplierId).map((value) => value.supplierServiceId)}
                    page={pickerPages.supplierService}
                    onPage={setPage("supplierService")}
                    onPick={pickSupplierService}
                    onSearch={() => searchPicker("supplierService", "supplierServiceSearch")}
                  />
                )}
                {(!wizard || revealed.supplierService) && (
                  <label className={supplierServiceError ? "field-invalid" : ""}>Serviço do fornecedor
                    <input
                      name="supplierServiceSearch"
                      type="search"
                      list="rdServiceSupplierServiceOptions"
                      autoComplete="off"
                      placeholder="Digite o código ou nome"
                      value={supplierServiceSearch}
                      onChange={(event) => { setSupplierServiceSearch(event.target.value); syncSupplierService(event.target.value, false); }}
                    />
                    {supplierServiceError && <span className="field-error" role="alert">{supplierServiceError}</span>}
                  </label>
                )}
                <datalist id="rdServiceSupplierServiceOptions">
                  {supplierServices.map((option) => <option key={option.id} value={supplierServiceOptionLabel(option)} />)}
                </datalist>
                <label>Custo por serviço/referência
                  <span className="supplier-service-entry-row">
                    <input name="supplierAmount" type="number" min="0" step="0.01" value={supplierAmount} onChange={(event) => setSupplierAmount(event.target.value)} />
                    <button className="secondary" type="button" aria-label="Adicionar serviço do fornecedor" onClick={addSupplierService}>+</button>
                  </span>
                  <span className="field-hint">Adicione um ou mais serviços. Cada custo será lançado separadamente por placa/referência.</span>
                </label>
              </>
            )}
            <div className="client-supplier-service-list">
              {supplierValues.map((value, index) => {
                const service = supplierServiceById(value.supplierServiceId);
                return (
                  <div key={value.id || value.supplierServiceId} className="client-supplier-service-item">
                    <span>{service?.name || "Serviço"}<small>{supplierById(value.supplierId)?.name || "Fornecedor"}</small></span>
                    <strong>{formatMoney(value.amount)}</strong>
                    {value.locked
                      ? <span className="locked-service-note" title="Já está em uma conta a pagar e não pode ser removido aqui">Em conta</span>
                      : <button type="button" aria-label={`Remover ${service?.name || "serviço"}`} onClick={() => removeSupplierValue(index)}>×</button>}
                  </div>
                );
              })}
            </div>
          </section>
        )}
        </div>

        <div {...stepProps(9)}>
        {wizard ? (
          <>
            <h3 className="wizard-step-title">Situação</h3>
            <div className="wizard-choice wizard-choice-3">
              {STATUS_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className={`wizard-choice-btn${status === option.value ? " selected" : ""}`}
                  onClick={() => { setStatus(option.value); focusLater("next"); }}
                >{option.label}</button>
              ))}
            </div>
          </>
        ) : (
          <label>Situação
            <select name="status" value={status} onChange={(event) => setStatus(event.target.value)}>
              {STATUS_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
        )}
        </div>

        {wizard && (
          <div {...stepProps(10)}>
            <h3 className="wizard-step-title">Confirmação</h3>
            {step === WIZARD_STEP_COUNT && (
              <div className="wizard-summary">
                {summaryRows().map(([label, value]) => (
                  <div key={label} className="wizard-summary-row"><span className="wizard-summary-label">{label}</span><strong>{value}</strong></div>
                ))}
              </div>
            )}
          </div>
        )}

        {!wizard && (
          <div className="dialog-form-actions">
            <button className="secondary" type="button" onClick={close}>Cancelar</button>
            <button className="primary" type="submit" disabled={saving}>{saving ? "Salvando..." : "Salvar lançamento"}</button>
          </div>
        )}
      </form>
      {wizard && (
        <div className={`wizard-nav${step === 1 ? " single-button" : ""}`}>
          {step > 1 && <button type="button" className="secondary" onClick={wizardBack}>Voltar</button>}
          <button ref={nextButtonRef} type="button" className="primary" disabled={saving} onClick={wizardNext}>
            {step === WIZARD_STEP_COUNT ? (saving ? "Salvando..." : "Salvar lançamento") : "Continuar"}
          </button>
        </div>
      )}
    </dialog>
  );
}
