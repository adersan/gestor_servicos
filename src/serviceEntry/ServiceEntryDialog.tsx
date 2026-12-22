/**
 * Dialogo "Lancar servico" em React (desktop). Mesmos campos, mesmas classes de
 * CSS e mesmo Enter-avanca do #serviceDialog vanilla; a gravacao e a mesma
 * (window.saveServiceEntry). No celular/tablet o app.js ainda abre o vanilla
 * (etapa a etapa) - ver openEntryForm.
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
    setTimeout(() => field("clientSearch")?.focus(), 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
    return match;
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
  function addCurrentReference() {
    const references = reference.split(/\r?\n/).map((value) => value.trim().toUpperCase()).filter(Boolean);
    if (!references.length) return false;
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
    return true;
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
    const sameSupplier = supplierValues.find((value) => value.supplierId === supplier.id);
    if (sameSupplier) {
      const other = supplierServiceById(sameSupplier.supplierServiceId);
      app.showAppAlert(
        `Este lançamento já tem "${other?.name || "outro serviço"}" deste fornecedor. Se a intenção era trocar, remova o anterior na lista abaixo.`,
        { type: "warning" }
      );
    }
    setSupplierValues([...supplierValues, { supplierId: supplier.id, supplierServiceId: service.id, amount: cost }]);
    setSupplierServiceSearch("");
    setSupplierAmount("");
    setSupplierServiceError("");
    focusField("supplierServiceSearch");
    return true;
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
        if (result.field) focusField(result.field as FieldName);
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

  const catalogOptions = state.catalog.map((catalogItem) => app.catalogOptionLabel(catalogItem));

  return (
    <dialog
      ref={dialogRef}
      id="rdServiceDialog"
      className="rd-service-dialog"
      onClose={onClosed}
    >
      <form ref={formRef} method="dialog" onKeyDown={onKeyDown} onSubmit={(event) => { event.preventDefault(); save(); }}>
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

        <div>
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

        <label className="checkbox-label requester-toggle">
          <input
            name="hasRequester"
            type="checkbox"
            checked={hasRequester}
            onChange={(event) => { setHasRequester(event.target.checked); if (!event.target.checked) setRequestedBy(""); }}
          />
          Informar solicitante do cliente
        </label>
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

        <div><label>Data<input name="date" type="date" required value={date} onChange={(event) => setDate(event.target.value)} /></label></div>

        <div>
        <label className={catalogError ? "field-invalid" : ""}>
          <span className="field-label-row"><span>Serviço</span><strong>Obrigatório</strong></span>
          <input
            name="catalogSearch"
            type="search"
            required
            list="rdServiceCatalogOptions"
            autoComplete="off"
            placeholder="Digite o código ou nome"
            aria-invalid={Boolean(catalogError)}
            value={catalogSearch}
            onChange={(event) => { setCatalogSearch(event.target.value); syncCatalog(event.target.value); }}
          />
          {catalogError && <span className="field-error" role="alert">{catalogError}</span>}
        </label>
        <datalist id="rdServiceCatalogOptions">
          {catalogOptions.map((label) => <option key={label} value={label} />)}
        </datalist>
        </div>

        <div>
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

        <div>
        <label>Valor
          <input name="amount" type="number" min="0" step="0.01" required value={amount} onChange={(event) => setAmount(event.target.value)} />
          <span className="field-hint">{priceHint}</span>
        </label>
        </div>

        <div>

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
        {(hasAdditional || additional.length > 0) && (
          <section className="additional-services-section">
            {hasAdditional && (
              <>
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

        <div>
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
        {supplierCheckboxDisabled && !lockedAsSecondary && (
          <span className="field-hint">Cadastre um fornecedor e pelo menos um serviço para ativar esta opção.</span>
        )}
        {hasSupplier && (
          <section className="supplier-service-section">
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
                <datalist id="rdServiceSupplierOptions">
                  {state.suppliers.map((option) => <option key={option.id} value={supplierOptionLabel(option)} />)}
                </datalist>
          </section>
        )}
        </div>

        <div>
        {(hasSupplier || supplierValues.length > 0) && (
          <section className="supplier-service-section">
            {hasSupplier && (
              <>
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

        <div>
        <label>Situação
          <select name="status" value={status} onChange={(event) => setStatus(event.target.value)}>
            {STATUS_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </label>
        </div>

        <div className="dialog-form-actions">
          <button className="secondary" type="button" onClick={close}>Cancelar</button>
          <button className="primary" type="submit" disabled={saving}>{saving ? "Salvando..." : "Salvar lançamento"}</button>
        </div>
      </form>
    </dialog>
  );
}
