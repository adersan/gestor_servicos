(function () {
  let activeTab = "entries";
  let dashboardPanelTab = "services";
  let servicesDialogSupplierId = null;
  let accessTabState = "online";
  let clientSupplierServiceValues = [];
  let generatedSupplierAccessUrl = "";
  let generatedSupplierAccessText = "";
  let activeSupplierReportId = "";
  let supplierRequestShareResolver = null;
  let selectedSupplierPaymentId = null;
  const SUPPLIER_ENTRY_DISPLAY_KEY = "gestor-servicos-supplier-entry-display-v1";
  const SUPPLIER_ENTRY_SIMPLE_STATUS_INITIALS = { "A fazer": "AF", Feito: "F", Entregue: "E", Cancelado: "C" };
  let supplierEntryDisplayMode = localStorage.getItem(SUPPLIER_ENTRY_DISPLAY_KEY) === "simple" ? "simple" : "full";
  let supplierEntrySelectionMode = false;
  const selectedSupplierEntryIds = new Set();
  const SUPPLIER_ENTRY_STATUS_NEXT_TARGETS = {
    "A fazer": ["Feito"],
    "Feito": ["Entregue", "A fazer"],
    "Entregue": ["Feito"]
  };
  const SUPPLIER_ENTRY_BULK_STATUS_LABELS = { "Feito": "Marcar como Feito", "Entregue": "Marcar como Entregue", "A fazer": "Marcar como A fazer" };

  const byId = (id) => document.getElementById(id);
  const today = () => new Date().toISOString().slice(0, 10);
  const supplierById = (id) => state.suppliers.find((item) => item.id === id);
  const supplierServiceById = (id) => state.supplierServices.find((item) => item.id === id);
  const clientName = (id) => clientById(id)?.name || "";
  const normalized = (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const empty = () => `<div class="empty"><strong>Nenhum registro.</strong><span>Use os botões acima para começar.</span></div>`;

  function originCancelledNote(item) {
    const linkedService = state.services.find((service) => service.id === item?.clientServiceEntryId);
    const note = String(item?.notes || linkedService?.notes || "");
    const reason = note.match(/cancelad[ao] por:\s*(.+)$/i)?.[1]
      || note.match(/origem cancelada motivo:\s*(.+)$/i)?.[1]
      || item?.cancellationReason
      || linkedService?.cancellationReason
      || "";
    if (!reason) return "";
    const primary = linkedService?.isSecondary ? state.services.find((service) => service.id === linkedService.primaryEntryId) : null;
    const originName = note.match(/^(.+?) cancelad[ao] por:/i)?.[1] || primary?.description || "Servico de origem";
    return `${originName} cancelado por ${reason}`;
  }

  function supplierEntryStatusDates(item) {
    const parts = [];
    if (item?.createdAt) parts.push(`Lançado em ${new Date(item.createdAt).toLocaleString("pt-BR")}`);
    if (item?.doneAt) parts.push(`Feito em ${new Date(item.doneAt).toLocaleString("pt-BR")}`);
    if (item?.deliveredAt) parts.push(`Entregue em ${new Date(item.deliveredAt).toLocaleString("pt-BR")}`);
    return parts.join(" · ");
  }

  function supplierEntryBulkStatusEligible(entry, targetStatus) {
    return !entry.payableId && (SUPPLIER_ENTRY_STATUS_NEXT_TARGETS[entry.status] || []).includes(targetStatus);
  }

  function applySupplierEntryStatus(entry, targetStatus, changedAt) {
    entry.status = targetStatus;
    if (["Feito", "Entregue"].includes(targetStatus)) entry.doneAt ||= changedAt;
    if (targetStatus === "Entregue") entry.deliveredAt = changedAt;
    else entry.deliveredAt = null;
    if (targetStatus === "A fazer") entry.doneAt = null;
    entry.lastChangedBy = "Administrador";
    entry.updatedAt = changedAt;
  }

  function defaultSupplier() {
    return state.suppliers.find((item) => item.isDefault) || state.suppliers[0];
  }

  function payablePaid(payable) {
    return state.supplierPayments
      .filter((item) => item.payableId === payable.id)
      .reduce((sum, item) => sum + Number(item.amount), 0);
  }

  function payableOpen(payable) {
    return Math.max(0, Number(payable.amount) - payablePaid(payable));
  }

  function supplierPreferencesOf(payable) {
    return payable?.snapshot?.paymentPreferences
      || (payable?.snapshot?.paymentPreference ? [{ id: "legacy", ...payable.snapshot.paymentPreference }] : []);
  }

  function payableStatus(payable) {
    if (payable.status === "Cancelada") return "Cancelada";
    const paid = payablePaid(payable);
    if (!paid) return "Aberta";
    return payableOpen(payable) <= 0.001 ? "Paga" : "Parcial";
  }

  function supplierAvailableAdvancePayments(supplierId) {
    const todayKey = today();
    return state.supplierPayments.filter((item) =>
      !item.payableId
      && item.supplierId === supplierId
      && item.date <= todayKey
    );
  }

  function supplierLatestOpenPayableFor(supplierId) {
    return state.supplierPayables
      .filter((item) => item.supplierId === supplierId)
      .filter((item) => payableStatus(item) !== "Cancelada" && payableOpen(item) > 0.001)
      .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")))[0] || null;
  }

  function supplierPaymentIsCredit(payment) {
    return !payment.payableId && payment.paymentSource === "Credito de pagamento";
  }

  function supplierPaymentAllocationState(payment) {
    if (!payment.payableId) return supplierPaymentIsCredit(payment) ? "credit" : "loose";
    const payable = state.supplierPayables.find((item) => item.id === payment.payableId);
    if (!payable) return "loose";
    return payableStatus(payable) === "Paga" ? "linked-paid" : "linked-open";
  }

  function supplierPaymentAllocationLabel(payment) {
    const allocationState = supplierPaymentAllocationState(payment);
    if (allocationState === "credit") return "Crédito disponível para a próxima conta";
    if (allocationState === "loose") return "Adiantamento, ainda sem conta vinculada";
    return allocationState === "linked-paid" ? "Quitação da conta" : "Vinculado à conta (parcial)";
  }

  function allocateSupplierAdvancePayments(payable, availablePayments) {
    const now = new Date().toISOString();
    let remainingDue = Number(payable.amount || 0);
    availablePayments
      .slice()
      .sort((a, b) => a.date.localeCompare(b.date) || String(a.createdAt || "").localeCompare(String(b.createdAt || "")))
      .forEach((payment) => {
        const originalAmount = Number(payment.amount || 0);
        const appliedAmount = Math.min(originalAmount, Math.max(0, remainingDue));
        const creditAmount = originalAmount - appliedAmount;
        if (appliedAmount > 0) {
          payment.amount = appliedAmount;
          payment.payableId = payable.id;
          payment.note = payment.note || "Pagamento antecipado aplicado ao fechamento";
          remainingDue -= appliedAmount;
        }
        if (creditAmount > 0) {
          const credit = appliedAmount > 0 ? { ...payment, id: crypto.randomUUID(), payableId: null, amount: creditAmount, createdAt: now } : payment;
          credit.payableId = null;
          credit.note = `Crédito de ${money.format(creditAmount)} gerado no fechamento de ${formatDate(payable.startDate)} a ${formatDate(payable.endDate)}${payment.note ? ` - ${payment.note}` : ""}`;
          credit.paymentSource = "Credito de pagamento";
          if (appliedAmount > 0) state.supplierPayments.push(credit);
        }
      });
  }

  function supplierOptionLabel(supplier) {
    return supplier ? `${supplier.name}${supplier.isDefault ? " (padrão)" : ""}` : "";
  }

  function uniqueSupplierMatch(value) {
    const search = normalized(value).trim();
    if (!search) return null;
    const matches = state.suppliers.filter((item) => normalized(item.name).includes(search));
    return matches.length === 1 ? matches[0] : null;
  }

  function syncSupplierSearchField(form) {
    const supplier = itemByExactLabel(state.suppliers, form.elements.supplierSearch.value, supplierOptionLabel)
      || uniqueSupplierMatch(form.elements.supplierSearch.value);
    form.elements.supplierId.value = supplier?.id || "";
    return supplier;
  }

  function resolveSupplierSearchOnEnter(form) {
    const supplier = syncSupplierSearchField(form);
    if (supplier) form.elements.supplierSearch.value = supplierOptionLabel(supplier);
    return Boolean(supplier);
  }

  function supplierServiceOptionLabel(service) {
    if (!service) return "";
    const name = service.code ? `${service.code} - ${service.name}` : service.name;
    return `${name} · ${money.format(service.cost)}`;
  }

  function clientSupplierServiceMatch(supplierId, value) {
    const search = normalized(value).trim();
    if (!search) return null;
    const services = state.supplierServices.filter((item) => item.supplierId === supplierId);
    const exact = services.find((item) =>
      normalized(supplierServiceOptionLabel(item)) === search
      || normalized(item.name) === search
      || normalized(item.code) === search
    );
    if (exact) return exact;
    const partial = services.filter((item) => normalized(supplierServiceOptionLabel(item)).includes(search));
    return partial.length === 1 ? partial[0] : null;
  }

  function setClientSupplierServiceError(message = "") {
    const form = byId("serviceForm");
    const field = form.elements.supplierServiceSearch;
    const invalid = Boolean(message);
    field.setCustomValidity(message);
    field.setAttribute("aria-invalid", String(invalid));
    byId("clientSupplierServiceField").classList.toggle("field-invalid", invalid);
    byId("clientSupplierServiceError").textContent = message;
    byId("clientSupplierServiceError").classList.toggle("hidden", !invalid);
  }

  function fillSelects() {
    byId("supplierOptions").innerHTML = [...state.suppliers]
      .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))
      .map((item) => `<option value="${escapeHtml(supplierOptionLabel(item))}"></option>`)
      .join("");
  }

  function syncSupplierFilterField(searchId, hiddenId) {
    const searchInput = byId(searchId);
    const supplier = itemByExactLabel(state.suppliers, searchInput.value, supplierOptionLabel)
      || uniqueSupplierMatch(searchInput.value);
    byId(hiddenId).value = supplier?.id || "";
  }

  function renderDashboard() {
    const supplierId = byId("supplierDashboardFilter").value;
    const start = byId("supplierDashboardStart").value;
    const end = byId("supplierDashboardEnd").value;
    const entries = state.supplierEntries.filter((item) =>
      item.status !== "Cancelado"
      && (!supplierId || item.supplierId === supplierId)
      && (!start || item.date >= start)
      && (!end || item.date <= end)
    );
    const total = entries.reduce((sum, item) => sum + Number(item.amount), 0);
    const pendingEntries = entries.filter((item) => item.status === "A fazer");
    const doneEntries = entries.filter((item) => item.status === "Feito");
    const pendingTotal = pendingEntries.reduce((sum, item) => sum + Number(item.amount), 0);
    const doneTotal = doneEntries.reduce((sum, item) => sum + Number(item.amount), 0);
    const open = state.supplierPayables
      .filter((item) => item.status !== "Cancelada" && (!supplierId || item.supplierId === supplierId))
      .reduce((sum, item) => sum + payableOpen(item), 0);
    byId("supplierDashboardCards").innerHTML = `
      <article class="metric-card supplier-card-total" data-open-view="suppliers" role="button" tabindex="0" title="Ver lançamentos"><span>Serviços no período</span><strong>${entries.length}</strong><small>Custos registrados</small></article>
      <article class="metric-card supplier-card-cost" data-open-view="suppliers" role="button" tabindex="0" title="Ver lançamentos"><span>Custo no período</span><strong>${money.format(total)}</strong><small>Antes das baixas</small></article>
      <article class="metric-card supplier-card-pending" data-open-view="suppliers" role="button" tabindex="0" title="Ver lançamentos"><span>A fazer</span><strong>${pendingEntries.length}</strong><small>${money.format(pendingTotal)} em produção</small></article>
      <article class="metric-card supplier-card-done" data-open-view="suppliers" role="button" tabindex="0" title="Ver lançamentos"><span>Feitos</span><strong>${doneEntries.length}</strong><small>${money.format(doneTotal)} concluídos</small></article>
      <article class="metric-card metric-main supplier-card-open" data-open-view="suppliers" data-supplier-tab-shortcut="payables" role="button" tabindex="0" title="Ver contas a pagar"><span>Total a pagar</span><strong>${money.format(open)}</strong><small>Contas abertas e parciais</small></article>`;

    const ranking = Object.values(entries.reduce((result, item) => {
      result[item.supplierId] ||= { supplierId: item.supplierId, count: 0, total: 0 };
      result[item.supplierId].count += 1;
      result[item.supplierId].total += Number(item.amount);
      return result;
    }, {})).sort((a, b) => b.total - a.total);
    byId("supplierRanking").innerHTML = ranking.length ? ranking.map((item, index) => `
      <div class="ranking-row"><strong>${index + 1}</strong><span>${escapeHtml(supplierById(item.supplierId)?.name || "")}</span><small>${item.count} serviço(s)</small><strong>${money.format(item.total)}</strong></div>`
    ).join("") : empty();

    const statuses = [
      { status: "A fazer", count: pendingEntries.length, total: pendingTotal, className: "pending" },
      { status: "Feito", count: doneEntries.length, total: doneTotal, className: "done" }
    ];
    byId("supplierStatusSummary").innerHTML = `<div class="supplier-status-grid">${statuses.map((item) =>
      `<article class="supplier-status-${item.className}"><span>${item.status}</span><strong>${item.count}</strong><small>${money.format(item.total)}</small></article>`).join("")}</div>`;
  }

  function renderDashboardFinance() {
    const supplierId = byId("supplierDashboardFilter").value;
    const start = byId("supplierDashboardStart").value;
    const end = byId("supplierDashboardEnd").value;
    const payables = state.supplierPayables.filter((item) =>
      item.status !== "Cancelada"
      && (!supplierId || item.supplierId === supplierId)
      && (!start || item.endDate >= start)
      && (!end || item.endDate <= end)
    );
    const openTotal = payables.reduce((sum, item) => sum + payableOpen(item), 0);
    const paidTotal = payables.reduce((sum, item) => sum + payablePaid(item), 0);
    const openCount = payables.filter((item) => payableOpen(item) > 0).length;
    const paidCount = payables.filter((item) => payableStatus(item) === "Paga").length;
    byId("supplierDashboardFinanceCards").innerHTML = `
      <article class="metric-card metric-main" data-open-view="suppliers" data-supplier-tab-shortcut="payables" role="button" tabindex="0" title="Ver contas a pagar"><span>Total a pagar</span><strong>${money.format(openTotal)}</strong><small>${openCount} conta(s) em aberto</small></article>
      <article class="metric-card" data-open-view="suppliers" data-supplier-tab-shortcut="payables" role="button" tabindex="0" title="Ver contas a pagar"><span>Total pago</span><strong>${money.format(paidTotal)}</strong><small>${paidCount} conta(s) quitada(s)</small></article>
      <article class="metric-card"><span>Contas no período</span><strong>${payables.length}</strong><small>Geradas neste filtro</small></article>`;

    const ranking = Object.values(payables.reduce((result, item) => {
      result[item.supplierId] ||= { supplierId: item.supplierId, open: 0, count: 0 };
      result[item.supplierId].open += payableOpen(item);
      result[item.supplierId].count += 1;
      return result;
    }, {})).filter((item) => item.open > 0.001).sort((a, b) => b.open - a.open);
    byId("supplierDashboardFinanceRanking").innerHTML = ranking.length ? ranking.map((item, index) => `
      <div class="ranking-row"><strong>${index + 1}</strong><span>${escapeHtml(supplierById(item.supplierId)?.name || "")}</span><small>${item.count} conta(s)</small><strong>${money.format(item.open)}</strong></div>`
    ).join("") : empty();
  }

  function renderRecords() {
    const supplierSearch = normalized(byId("supplierSearch").value);
    const suppliers = state.suppliers.filter((item) =>
      normalized([item.name, item.phone, item.document].join(" ")).includes(supplierSearch));
    byId("supplierList").innerHTML = suppliers.length ? suppliers.map((item) => `
      <article class="price-table-card">
        <span class="eyebrow">${item.isDefault ? "Fornecedor padrão" : "Fornecedor"}</span>
        <h3>${escapeHtml(item.name)}</h3>
        <p class="meta">${escapeHtml(item.phone || "Sem telefone")} · ${escapeHtml(item.document || "Sem documento")}</p>
        <div class="card-actions">
          <button class="table-action" data-supplier-services="${item.id}">Serviços</button>
          <button class="table-action" data-edit-supplier="${item.id}">Editar</button>
          <button class="table-action danger" data-delete-supplier="${item.id}">Excluir</button>
        </div>
      </article>`).join("") : empty();

    renderSupplierServicesDialogList();
  }

  function updateSupplierServicesSelectionUI() {
    const checked = [...document.querySelectorAll(".supplier-service-row-check:checked")];
    byId("supplierServicesDeleteSelected").classList.toggle("hidden", !checked.length);
    byId("supplierServicesEditSelected").classList.toggle("hidden", checked.length !== 1);
    if (checked.length === 1) byId("supplierServicesEditSelected").dataset.editSelectedId = checked[0].value;
    const all = [...document.querySelectorAll(".supplier-service-row-check")];
    const selectAll = byId("supplierServicesSelectAll");
    if (selectAll) selectAll.checked = all.length > 0 && checked.length === all.length;
  }

  function renderSupplierServicesDialogList() {
    // A janela React da lista se redesenha sozinha quando os dados mudam.
    if (typeof window.refreshReactSupplierServicesList === "function") window.refreshReactSupplierServicesList();
    if (!servicesDialogSupplierId) return;
    const search = normalized(byId("supplierServicesDialogSearch").value);
    const services = state.supplierServices.filter((item) =>
      item.supplierId === servicesDialogSupplierId
      && normalized([item.code, item.name].join(" ")).includes(search));
    byId("supplierServicesDialogList").innerHTML = services.length ? `<div class="catalog-table-wrap supplier-services-table-wrap"><table class="catalog-table supplier-services-table"><thead><tr><th><input type="checkbox" id="supplierServicesSelectAll"></th><th>Código</th><th>Serviço</th><th>Custo</th></tr></thead><tbody>${services.map((item) => `
      <tr data-service-row="${item.id}"><td><input type="checkbox" class="supplier-service-row-check" value="${item.id}"></td><td>${escapeHtml(item.code || "-")}</td><td>${escapeHtml(item.name)}</td><td>${money.format(item.cost)}</td></tr>`).join("")}</tbody></table></div>` : empty();
    updateSupplierServicesSelectionUI();
  }

  // Exclusao em lote de servicos do fornecedor (lista "Servicos do fornecedor"): usada pela janela
  // antiga e pela React. Servicos que ja tem lancamento sao mantidos. Devolve quantos foram excluidos.
  async function deleteSupplierServices(ids) {
    const blocked = ids.filter((id) => state.supplierEntries.some((item) => item.supplierServiceId === id));
    const deletable = ids.filter((id) => !blocked.includes(id));
    if (!deletable.length) {
      showAppAlert("Os serviços selecionados já possuem lançamentos e não podem ser excluídos.", { type: "warning" });
      return 0;
    }
    if (!(await showAppConfirm(`Excluir ${deletable.length} serviço(s) selecionado(s)?${blocked.length ? `

${blocked.length} serviço(s) já possuem lançamentos e serão mantidos.` : ""}`))) return 0;
    state.supplierServices = state.supplierServices.filter((item) => !deletable.includes(item.id));
    saveState();
    showAppAlert(`${deletable.length} serviço(s) excluído(s) com sucesso.${blocked.length ? ` ${blocked.length} mantido(s) por já ter lançamentos.` : ""}`, { type: blocked.length ? "warning" : "success" });
    return deletable.length;
  }

  function reactSupplierServicesListEnabled() {
    return localStorage.getItem("gestor-servicos-react-lista-servicos-fornecedor") !== "0"
      && typeof window.openReactSupplierServicesList === "function";
  }

  function openSupplierServicesList(supplierId) {
    if (reactSupplierServicesListEnabled()) {
      window.openReactSupplierServicesList(supplierId);
      return;
    }
    servicesDialogSupplierId = supplierId;
    byId("supplierServicesDialogSearch").value = "";
    byId("supplierServicesDialogTitle").textContent = `Serviços de ${supplierById(supplierId)?.name || "fornecedor"}`;
    renderSupplierServicesDialogList();
    byId("supplierServicesDialog").showModal();
  }

  function supplierEntryItemMarkup(item) {
    return `
      <article class="supplier-entry-row ${item.payableId ? "supplier-entry-closed" : ""}">
        <time>${formatDate(item.date)}</time>
        <div>
          <span class="eyebrow">${escapeHtml(supplierById(item.supplierId)?.name || "")}</span>
          <h3 class="service-card-description">${escapeHtml(item.description)}</h3>
          <p class="service-card-reference">${escapeHtml(item.reference || "Sem referência")}</p>
          ${originCancelledNote(item) ? `<span class="origin-cancelled-label">${escapeHtml(originCancelledNote(item))}</span>` : ""}
          <p class="meta service-card-context">${item.clientId ? escapeHtml(clientName(item.clientId)) : "Sem cliente vinculado"} · ${escapeHtml(item.source)}</p>
          ${item.lastChangedBy === "Fornecedor" ? `<span class="supplier-change-label">Alterado pelo fornecedor</span>` : ""}
          ${supplierEntryStatusDates(item) ? `<p class="service-status-dates">${supplierEntryStatusDates(item)}</p>` : ""}
          ${item.status === "Cancelado" ? `<p class="cancellation-reason"><strong>Motivo:</strong> ${escapeHtml(item.cancellationReason || "Não informado")}${item.cancellationOriginalAmount !== null && item.cancellationOriginalAmount !== undefined ? ` · Custo anterior: ${money.format(item.cancellationOriginalAmount)}` : ""}</p>` : ""}
        </div>
        <div><span class="status status-${normalized(item.status).replace(/\s/g, "-")}">${item.status}</span><strong>${money.format(item.amount)}</strong></div>
        <div class="service-actions">
          ${item.status !== "Cancelado" ? `<div class="status-actions">
            ${item.status === "A fazer" ? `<button class="table-action success" data-supplier-entry-status="Feito" data-entry-id="${item.id}" ${item.payableId ? "disabled" : ""}>Marcar feito</button>` : ""}
            ${item.status === "Feito" ? `<button class="table-action success" data-supplier-entry-status="Entregue" data-entry-id="${item.id}" ${item.payableId ? "disabled" : ""}>Marcar entregue</button><button class="table-action" data-supplier-entry-status="A fazer" data-entry-id="${item.id}" ${item.payableId ? "disabled" : ""}>Voltar para A fazer</button>` : ""}
            ${item.status === "Entregue" ? `<button class="table-action" data-supplier-entry-status="Feito" data-entry-id="${item.id}" ${item.payableId ? "disabled" : ""}>Voltar para Feito</button>` : ""}
          </div>` : ""}
          <div class="row-actions">
            ${item.status !== "Cancelado" ? `<button class="table-action" data-edit-supplier-entry="${item.id}" ${item.payableId ? "disabled" : ""}>Editar</button><button class="table-action danger" data-cancel-supplier-entry="${item.id}" ${item.payableId ? "disabled" : ""}>Cancelar</button>` : ""}
            <button class="table-action danger" data-delete-supplier-entry="${item.id}" ${item.payableId ? "disabled" : ""}>Excluir</button>
          </div>
        </div>
      </article>`;
  }

  function supplierEntrySimpleRowMarkup(item, selectionActive) {
    const statusClass = normalized(item.status).replace(/\s/g, "-");
    const statusInitial = SUPPLIER_ENTRY_SIMPLE_STATUS_INITIALS[item.status] || item.status;
    return `<tr class="${serviceStatusRowClass(item)}" data-view-supplier-entry="${item.id}">
      <td>${shortDateFormat.format(new Date(`${item.date}T00:00:00Z`))}</td>
      <td><strong>${escapeHtml(item.reference || "Sem referência")}</strong></td>
      <td class="service-simple-client">${escapeHtml(clientById(item.clientId)?.name || "")}</td>
      <td>${escapeHtml(supplierById(item.supplierId)?.name || "")}</td>
      <td class="service-simple-truncate">${escapeHtml(item.description)}</td>
      <td><span class="status status-${statusClass} service-simple-full">${escapeHtml(item.status)}</span><span class="status status-${statusClass} service-simple-compact">${escapeHtml(statusInitial)}</span></td>
      <td class="service-simple-amount">${money.format(item.amount)}</td>
      ${selectionActive ? `<td>${item.payableId ? "" : `<input type="checkbox" data-select-supplier-entry="${item.id}" ${selectedSupplierEntryIds.has(item.id) ? "checked" : ""} aria-label="Selecionar">`}</td>` : ""}
    </tr>`;
  }

  function updateSupplierEntryDisplayToggleButton() {
    const button = byId("supplierEntryDisplayToggle");
    if (!button) return;
    const isSimple = supplierEntryDisplayMode === "simple";
    button.textContent = isSimple ? "Exibir completo" : "Exibir simples";
    button.classList.toggle("active", isSimple);
    button.setAttribute("aria-pressed", String(isSimple));
  }

  function updateSupplierEntrySelectionToggleButton() {
    const button = byId("supplierEntrySelectionToggle");
    if (!button) return;
    const isSimple = supplierEntryDisplayMode === "simple";
    button.classList.toggle("hidden", !isSimple);
    if (!isSimple && supplierEntrySelectionMode) { supplierEntrySelectionMode = false; selectedSupplierEntryIds.clear(); }
    button.textContent = supplierEntrySelectionMode ? "Cancelar seleção" : "Selecionar";
    button.classList.toggle("active", supplierEntrySelectionMode);
    button.setAttribute("aria-pressed", String(supplierEntrySelectionMode));
  }

  function renderSupplierEntryBulkActionsBar() {
    const bar = byId("supplierEntryBulkActions");
    if (!bar) return;
    if (!supplierEntrySelectionMode || supplierEntryDisplayMode !== "simple" || !selectedSupplierEntryIds.size) {
      bar.classList.add("hidden");
      bar.innerHTML = "";
      return;
    }
    const selectedEntries = [...selectedSupplierEntryIds].map((id) => state.supplierEntries.find((item) => item.id === id)).filter(Boolean);
    const availableTargets = new Set();
    selectedEntries.forEach((entry) => {
      (SUPPLIER_ENTRY_STATUS_NEXT_TARGETS[entry.status] || []).forEach((target) => availableTargets.add(target));
    });
    bar.classList.remove("hidden");
    bar.innerHTML = `
      <span>${selectedEntries.length} selecionado(s)</span>
      <div class="bulk-actions-buttons">
        ${[...availableTargets].map((target) => `<button type="button" class="table-action success" data-bulk-supplier-entry-status="${target}">${SUPPLIER_ENTRY_BULK_STATUS_LABELS[target]}</button>`).join("")}
        <button type="button" class="table-action" data-bulk-supplier-entry-clear>Cancelar seleção</button>
      </div>`;
  }

  function openSupplierEntryQuickView(id) {
    const entry = state.supplierEntries.find((item) => item.id === id);
    if (!entry) return;
    byId("supplierEntryQuickViewContent").innerHTML = supplierEntryItemMarkup(entry);
    const shareButton = byId("supplierEntryQuickViewShareButton");
    shareButton.dataset.entryId = entry.id;
    shareButton.classList.toggle("hidden", entry.status === "Cancelado");
    byId("supplierEntryQuickViewDialog").showModal();
  }

  function renderEntries() {
    updateSupplierEntryDisplayToggleButton();
    updateSupplierEntrySelectionToggleButton();
    const supplierId = byId("supplierEntrySupplierFilter").value;
    const clientId = byId("supplierEntryClientFilter").value;
    const status = byId("supplierEntryStatusFilter").value;
    const start = byId("supplierEntryStart").value;
    const end = byId("supplierEntryEnd").value;
    const search = normalized(byId("supplierEntrySearch").value);
    byId("supplierEntryPeriodLabel").textContent = start && end
      ? `${formatDate(start)} a ${formatDate(end)}`
      : "Todos os períodos";
    const statusOrder = { "A fazer": 0, "Feito": 1, "Entregue": 2, "Cancelado": 3 };
    const entries = [...state.supplierEntries].filter((item) =>
      (!supplierId || item.supplierId === supplierId)
      && (!clientId || item.clientId === clientId)
      && (!status || item.status === status)
      && (!start || item.date >= start)
      && (!end || item.date <= end)
      && normalized([item.description, item.reference, clientName(item.clientId), supplierById(item.supplierId)?.name].join(" ")).includes(search)
    ).sort((a, b) => {
      const statusDifference = (statusOrder[a.status] ?? 3) - (statusOrder[b.status] ?? 3);
      if (statusDifference) return statusDifference;
      const dateDifference = b.date.localeCompare(a.date);
      if (dateDifference) return dateDifference;
      return String(b.createdAt || b.updatedAt || "").localeCompare(String(a.createdAt || a.updatedAt || ""));
    });
    const resultsCountLabel = byId("supplierEntryResultsCount");
    if (resultsCountLabel) {
      resultsCountLabel.textContent = entries.length
        ? `${entries.length} lançamento(s) encontrado(s)`
        : "Nenhum lançamento encontrado";
    }
    const selectionActive = supplierEntrySelectionMode && supplierEntryDisplayMode === "simple";
    const visibleIds = new Set(entries.map((item) => item.id));
    [...selectedSupplierEntryIds].forEach((id) => { if (!visibleIds.has(id)) selectedSupplierEntryIds.delete(id); });
    byId("supplierEntryList").innerHTML = !entries.length
      ? empty()
      : supplierEntryDisplayMode === "simple"
      ? `<div class="service-simple-wrap"><table class="service-simple-table">
          <thead><tr><th>Data</th><th><span class="service-simple-full">Referência</span><span class="service-simple-compact">REF</span></th><th>Cliente</th><th>Fornecedor</th><th>Serviço</th><th>Status</th><th>Valor</th>${selectionActive ? `<th><input type="checkbox" data-select-all-supplier-entries aria-label="Selecionar todos"></th>` : ""}</tr></thead>
          <tbody>${entries.map((item) => supplierEntrySimpleRowMarkup(item, selectionActive)).join("")}</tbody>
        </table></div>`
      : entries.map(supplierEntryItemMarkup).join("");
    renderSupplierEntryBulkActionsBar();
  }

  function renderPayables() {
    state.supplierPayables.forEach((item) => { item.status = payableStatus(item); });
    const supplierId = byId("supplierPayableSupplierFilter").value;
    const status = byId("supplierPayableStatusFilter").value;
    const startFilter = byId("supplierPayableStartFilter").value;
    const endFilter = byId("supplierPayableEndFilter").value;
    const search = normalized(byId("supplierPayableSearch").value);
    const payables = state.supplierPayables.filter((item) =>
      (!supplierId || item.supplierId === supplierId)
      && (!status || (status === "open" ? payableOpen(item) > 0 : payableStatus(item) === "Paga"))
      && (!startFilter || item.endDate >= startFilter)
      && (!endFilter || item.endDate <= endFilter)
      && item.status !== "Cancelada"
      && normalized([supplierById(item.supplierId)?.name, payableStatus(item)].join(" ")).includes(search)
    ).sort((a, b) => b.endDate.localeCompare(a.endDate));
    const totalOpen = state.supplierPayables.filter((item) => item.status !== "Cancelada")
      .reduce((sum, item) => sum + payableOpen(item), 0);
    const paid = state.supplierPayments.reduce((sum, item) => sum + Number(item.amount), 0);
    byId("supplierPayableSummary").innerHTML = `
      <article class="metric-card metric-main"><span>Total a pagar</span><strong>${money.format(totalOpen)}</strong><small>Saldo atual</small></article>
      <article class="metric-card"><span>Total já pago</span><strong>${money.format(paid)}</strong><small>Histórico de baixas</small></article>
      <article class="metric-card"><span>Contas abertas</span><strong>${state.supplierPayables.filter((item) => payableOpen(item) > 0 && item.status !== "Cancelada").length}</strong><small>Inclui parciais</small></article>`;
    byId("supplierPayableList").innerHTML = payables.length ? payables.map((item) => {
      const entryCount = state.supplierEntries.filter((entry) => entry.payableId === item.id).length;
      const history = state.supplierPayments.filter((payment) => payment.payableId === item.id)
        .sort((a, b) => b.date.localeCompare(a.date));
      return `
      <article class="receivable-card">
        <div class="receivable-heading"><div><span class="eyebrow">${formatDate(item.startDate)} a ${formatDate(item.endDate)}</span><h3>${escapeHtml(supplierById(item.supplierId)?.name || "")}</h3></div><span class="billing-status billing-${payableStatus(item).toLowerCase()}">${payableStatus(item)}</span></div>
        <div class="receivable-values"><span>Valor original<strong>${money.format(item.amount)}</strong></span><span>Pago<strong>${money.format(payablePaid(item))}</strong></span><span>Saldo<strong>${money.format(payableOpen(item))}</strong></span></div>
        <p class="meta">${entryCount} serviço(s) nesta conta${item.createdAt ? ` · Gerada em ${new Date(item.createdAt).toLocaleDateString("pt-BR")}` : ""}</p>
        ${supplierPreferencesOf(item).length ? `<p class="supplier-preference-badge">Recebimento informado: ${supplierPreferencesOf(item).map((preference) => `<strong>${escapeHtml(preference.method)}</strong> · ${money.format(Number(preference.amount || 0))}`).join(" + ")}</p>` : ""}
        <div class="supplier-payable-buttons">
          <button class="table-action" data-supplier-report="${item.id}">Abrir conta</button>
          <button class="table-action whatsapp-action" data-supplier-share="${item.id}">Compartilhar</button>
          ${payableOpen(item) > 0 ? `<button class="table-action" data-pay-supplier="${item.id}" data-mode="partial">Baixa parcial</button><button class="table-action success" data-pay-supplier="${item.id}" data-mode="full">Quitar</button>` : ""}
          ${!payablePaid(item) ? `<button class="table-action danger" data-cancel-supplier-payable="${item.id}">Cancelar conta</button>` : ""}
          ${history.length ? `<button class="table-action" data-toggle-payable-history="${item.id}">Histórico de pagamento (${history.length})</button>` : ""}
        </div>
        ${history.length ? `<div class="payable-history hidden" data-payable-history="${item.id}">${history.map((payment) => `
          <div class="payable-history-row"><time>${formatDate(payment.date)}</time><span>${escapeHtml(payment.method || "Não informada")} · ${escapeHtml(payment.note || "Sem observação")}</span><strong>${money.format(payment.amount)}</strong><button class="table-action danger" data-delete-supplier-payment="${payment.id}">Excluir</button></div>`).join("")}</div>` : ""}
      </article>`;
    }).join("") : empty();
  }

  function renderSupplierPayments() {
    const period = ensureFinancePeriod();
    const supplierId = byId("supplierPaymentSupplierFilter").value;
    const startFilter = byId("supplierPaymentStartFilter").value;
    const endFilter = byId("supplierPaymentEndFilter").value;
    const search = normalized(byId("supplierPaymentSearch").value);

    const filteredSupplier = supplierId ? supplierById(supplierId) : null;
    const supplierSuffix = filteredSupplier ? ` · ${escapeHtml(filteredSupplier.name)}` : "";

    const sumPaymentsIn = (rangeStart, rangeEnd) => state.supplierPayments
      .filter((payment) => payment.date >= rangeStart && payment.date <= rangeEnd)
      .filter((payment) => !supplierId || payment.supplierId === supplierId)
      .reduce((sum, payment) => sum + Number(payment.amount), 0);

    const previousPeriod = previousFinancePeriod(period, financePeriodMode);
    const todayKey = today();
    const paidPrevious = sumPaymentsIn(previousPeriod.startDate, previousPeriod.endDate);
    const paidToday = sumPaymentsIn(todayKey, todayKey);
    const paidCurrent = sumPaymentsIn(period.startDate, period.endDate);

    byId("supplierPaymentSummary").innerHTML = `
      <article class="metric-card finance-received-card"><span>Pago no período anterior</span><strong>${money.format(paidPrevious)}</strong><small>${periodLabel(previousPeriod)}${supplierSuffix}</small></article>
      <article class="metric-card finance-received-card"><span>Pago hoje</span><strong>${money.format(paidToday)}</strong><small>${formatDate(todayKey)}${supplierSuffix}</small></article>
      <article class="metric-card finance-received-card"><span>Pago no período</span><strong>${money.format(paidCurrent)}</strong><small>${periodLabel(period)}${supplierSuffix}</small></article>`;

    const items = state.supplierPayments
      .filter((item) => !supplierId || item.supplierId === supplierId)
      .filter((item) => !startFilter || item.date >= startFilter)
      .filter((item) => !endFilter || item.date <= endFilter)
      .filter((item) => !search || normalized([supplierById(item.supplierId)?.name, item.note].join(" ")).includes(search))
      .sort((a, b) => b.date.localeCompare(a.date) || String(b.createdAt || "").localeCompare(String(a.createdAt || "")));

    function paymentRowMarkup(item) {
      return `
      <tr data-supplier-payment-row="${item.id}" data-allocation="${supplierPaymentAllocationState(item)}" class="${item.id === selectedSupplierPaymentId ? "selected-row" : ""}">
        <td>${formatDate(item.date)}</td>
        <td class="payment-history-client">${escapeHtml(supplierById(item.supplierId)?.name || "")}</td>
        <td class="amount">${money.format(item.amount)}</td>
      </tr>`;
    }

    const previousScrollTop = document.querySelector("#supplierPaymentList .catalog-table-wrap")?.scrollTop || 0;
    byId("supplierPaymentList").innerHTML = items.length
      ? `<div class="catalog-table-wrap"><table class="catalog-table payment-history-table">
          <thead><tr><th>Data</th><th>Fornecedor</th><th>Valor</th></tr></thead>
          <tbody>${items.map(paymentRowMarkup).join("")}</tbody>
        </table></div>`
      : empty();
    const newWrap = document.querySelector("#supplierPaymentList .catalog-table-wrap");
    if (newWrap) newWrap.scrollTop = previousScrollTop;

    updateSupplierPaymentSelectionUI();
  }

  function updateSupplierPaymentSelectionUI() {
    const rows = document.querySelectorAll("#supplierPaymentList tr[data-supplier-payment-row]");
    let stillVisible = false;
    rows.forEach((row) => {
      const isSelected = row.dataset.supplierPaymentRow === selectedSupplierPaymentId;
      row.classList.toggle("selected-row", isSelected);
      if (isSelected) stillVisible = true;
    });
    if (!stillVisible) selectedSupplierPaymentId = null;
    byId("supplierPaymentDetailsButton").classList.toggle("hidden", !selectedSupplierPaymentId);
  }

  // Dados do "Detalhes do pagamento" do fornecedor (a janela antiga e a React leem daqui).
  function supplierPaymentDetailData(payment) {
    const supplier = supplierById(payment.supplierId);
    const allocationState = supplierPaymentAllocationState(payment);
    const payable = payment.payableId ? state.supplierPayables.find((item) => item.id === payment.payableId) : null;

    const rows = [
      { label: "Data", value: formatDate(payment.date) },
      { label: "Forma de pagamento", value: payment.method || "Não informada" },
      { label: "Origem", value: payment.paymentSource === "Credito de pagamento" ? "Crédito de pagamento" : (payment.paymentSource || "Manual") },
      { label: "Observação", value: payment.note || "-" },
      { label: "Situação", value: supplierPaymentAllocationLabel(payment), pill: true }
    ];
    if (payable) {
      rows.push({ label: "Conta", value: `Período ${formatDate(payable.startDate)} a ${formatDate(payable.endDate)}` });
      rows.push({ label: "Saldo atual da conta", value: money.format(payableOpen(payable)) });
    }
    return {
      eyebrow: "Pagamento para",
      name: supplier?.name || "",
      amount: money.format(payment.amount),
      allocationState,
      rows,
      editable: !payment.payableId
    };
  }

  function renderSupplierPaymentDetailBody(payment) {
    const data = supplierPaymentDetailData(payment);
    return `
      <div class="payment-detail-header">
        <div><span class="eyebrow">${data.eyebrow}</span><h3>${escapeHtml(data.name)}</h3></div>
        <strong class="payment-detail-amount payment-detail-amount-${data.allocationState}">${data.amount}</strong>
      </div>
      <div class="payment-detail-summary">
        ${data.rows.map((row) => `<div class="payment-detail-summary-row"><span class="payment-detail-summary-row-label">${escapeHtml(row.label)}</span><strong>${row.pill ? `<span class="payment-status-pill payment-status-${data.allocationState}">${escapeHtml(row.value)}</span>` : escapeHtml(row.value)}</strong></div>`).join("")}
      </div>`;
  }

  // Exclui a baixa (pergunta antes). onCommitted roda logo apos apagar, antes de gravar.
  async function deleteSupplierPaymentRecord(paymentId, { onCommitted } = {}) {
    if (!paymentId || !(await showAppConfirm("Excluir esta baixa?"))) return false;
    state.supplierPayments = state.supplierPayments.filter((item) => item.id !== paymentId);
    if (selectedSupplierPaymentId === paymentId) selectedSupplierPaymentId = null;
    onCommitted?.();
    saveState();
    showAppAlert("Baixa excluída com sucesso.", { type: "success" });
    return true;
  }

  function openSupplierPaymentDetail(payment) {
    if (localStorage.getItem("gestor-servicos-react-detalhe-pagamento") !== "0" && typeof window.openReactPaymentDetail === "function") {
      window.openReactPaymentDetail("supplier", payment);
      return;
    }
    byId("supplierPaymentDetailBody").innerHTML = renderSupplierPaymentDetailBody(payment);
    const editable = !payment.payableId;
    byId("supplierPaymentDetailEditButton").classList.toggle("hidden", !editable);
    byId("supplierPaymentDetailEditNote").classList.toggle("hidden", editable);
    byId("supplierPaymentDetailDeleteButton").dataset.deleteSupplierPayment = payment.id;
    byId("supplierPaymentDetailDialog").showModal();
  }

  function renderSupplierOnlineEntries() {
    const supplierId = byId("supplierOnlineFilter").value;
    const clientId = byId("supplierOnlineClientFilter").value;
    const start = byId("supplierOnlineStart").value;
    const end = byId("supplierOnlineEnd").value;
    const entries = state.supplierEntries.filter((item) =>
      item.source === "Fornecedor"
      && (!supplierId || item.supplierId === supplierId)
      && (!clientId || item.clientId === clientId)
      && (!start || item.date >= start)
      && (!end || item.date <= end)
    ).sort((a, b) => b.date.localeCompare(a.date));
    byId("supplierOnlineList").innerHTML = entries.length ? entries.map((item) => `
      <article class="timeline-item">
        <time>${formatDate(item.date)}</time>
        <div>
          <span class="eyebrow">${escapeHtml(supplierById(item.supplierId)?.name || "")}</span>
          <h3 class="service-card-description">${escapeHtml(item.description)}</h3>
          <p class="service-card-reference">${escapeHtml(item.reference || "Sem referência")}</p>
          <p class="meta service-card-context">${item.clientId ? escapeHtml(clientName(item.clientId)) : "Sem cliente vinculado"}</p>
        </div>
        <div><span class="status status-${normalized(item.status).replace(/\s/g, "-")}">${item.status}</span><strong>${money.format(item.amount)}</strong></div>
      </article>`).join("") : empty();
  }

  async function renderSupplierLinksPanel() {
    const list = byId("supplierLinksList");
    if (!list) return;
    list.innerHTML = `<p class="meta">Carregando...</p>`;
    try {
      const session = await window.supabaseClient.auth.getSession();
      const accessToken = session.data.session?.access_token;
      if (!accessToken) throw new Error("Sua sessão administrativa expirou.");
      const response = await fetch("/.netlify/functions/admin-supplier-links", {
        headers: { Authorization: `Bearer ${accessToken}` }
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Não foi possível carregar os links gerados.");
      const links = result.links || [];
      list.innerHTML = links.length ? links.map((item) => {
        const url = `${location.origin}/fornecedor.html?acesso=${encodeURIComponent(item.accessCode)}`;
        const expiryText = item.expiresAt
          ? `Expira em ${new Date(item.expiresAt).toLocaleString("pt-BR")}`
          : "Sem validade (até ser removido)";
        return `<article class="request-card tracking-link-card">
          <div class="request-card-head"><h3>${escapeHtml(item.supplierName)}</h3></div>
          <p class="tracking-link-meta">Período ${formatDate(item.periodStart)} a ${formatDate(item.periodEnd)} · Gerado em ${new Date(item.createdAt).toLocaleString("pt-BR")} · ${escapeHtml(expiryText)}</p>
          <div class="tracking-link-fields">
            <div class="tracking-link-field"><span>Link (sem senha)</span><strong>${escapeHtml(url)}</strong></div>
            <div class="tracking-link-field"><span>Identificador (com senha)</span><strong>${escapeHtml(item.identifier || "")}</strong></div>
            <div class="tracking-link-field"><span>Senha</span><strong>${escapeHtml(item.password || "")}</strong></div>
          </div>
          <div class="card-actions">
            <button class="table-action" type="button" data-copy-supplier-link="${escapeHtml(url)}">Copiar link</button>
            <button class="table-action" type="button" data-copy-supplier-link-identifier="${escapeHtml(item.identifier || "")}">Copiar ID</button>
            <button class="table-action" type="button" data-copy-supplier-link-password="${escapeHtml(item.password || "")}">Copiar senha</button>
            <button class="table-action danger" type="button" data-delete-supplier-link="${item.id}">Excluir</button>
          </div>
        </article>`;
      }).join("") : empty();
    } catch (error) {
      console.error(error);
      list.innerHTML = `<p class="meta">${escapeHtml(error.message)}</p>`;
    }
  }

  function showSupplierAccessTab(tab) {
    accessTabState = tab;
    document.querySelectorAll("[data-supplier-access-tab]").forEach((button) =>
      button.classList.toggle("active", button.dataset.supplierAccessTab === tab));
    byId("supplierOnlineTabPanel").classList.toggle("hidden", tab !== "online");
    byId("supplierLinksTabPanel").classList.toggle("hidden", tab !== "links");
    if (tab === "links") renderSupplierLinksPanel();
  }

  function render() {
    fillSelects();
    renderDashboard();
    renderDashboardFinance();
    renderRecords();
    renderEntries();
    renderPayables();
    renderSupplierPayments();
    renderSupplierOnlineEntries();
    syncClientSupplierAvailability();
  }

  function showSupplierTab(tab) {
    activeTab = tab;
    document.querySelectorAll("[data-supplier-tab]").forEach((button) =>
      button.classList.toggle("active", button.dataset.supplierTab === tab));
    const panelNames = { dashboard: "Dashboard", records: "Records", entries: "Entries", payables: "Payables", payments: "Payments", access: "Access" };
    Object.entries(panelNames).forEach(([name, suffix]) =>
      byId(`supplier${suffix}Panel`).classList.toggle("hidden", name !== tab));
  }

  function showSupplierDashboardTab(tab) {
    dashboardPanelTab = tab;
    document.querySelectorAll("[data-supplier-panel-tab]").forEach((button) =>
      button.classList.toggle("active", button.dataset.supplierPanelTab === tab));
    byId("supplierDashboardServicesTab").classList.toggle("hidden", tab !== "services");
    byId("supplierDashboardFinanceTab").classList.toggle("hidden", tab !== "finance");
  }

  // Cadastro de fornecedor e servico do fornecedor em React (src/adminDialogs): ligados por padrao
  // para todos desde 2026-12-22 (desktop = formulario completo, celular/tablet = etapa a etapa);
  // ?newCadastroFornecedor=0 volta aos dialogos antigos naquele aparelho. Sem o pacote, cai aqui.
  function reactSupplierFormsEnabled(openerName) {
    return localStorage.getItem("gestor-servicos-react-cadastro-fornecedor") !== "0"
      && typeof window[openerName] === "function";
  }

  function openSupplier(item) {
    if (reactSupplierFormsEnabled("openReactSupplierForm")) {
      window.openReactSupplierForm(item || null);
      return;
    }
    const form = byId("supplierForm");
    form.reset();
    form.elements.id.value = item?.id || "";
    form.elements.name.value = item?.name || "";
    form.elements.phone.value = item?.phone || "";
    form.elements.whatsappDestination.value = item?.whatsappDestination || "individual";
    form.elements.whatsappGroupName.value = item?.whatsappGroupName || "";
    form.elements.document.value = item?.document || "";
    form.elements.notes.value = item?.notes || "";
    form.elements.isDefault.checked = Boolean(item?.isDefault);
    byId("supplierDialogTitle").textContent = item ? "Editar fornecedor" : "Novo fornecedor";
    supplierWizard.activate(window.matchMedia("(max-width: 1024px)").matches);
    byId("supplierDialog").showModal();
    if (!supplierWizard.isActive()) setTimeout(() => form.elements.name.focus(), 0);
  }

  function renderSupplierWizardSummary() {
    const form = byId("supplierForm");
    const target = byId("supplierWizardSummary");
    if (!target) return;
    const rows = [
      ["Nome", form.elements.name.value || "-"],
      form.elements.phone.value ? ["WhatsApp", form.elements.phone.value] : null,
      ["Destino das solicitações", form.elements.whatsappDestination.value === "group" ? "Grupo do WhatsApp" : "Número individual"],
      form.elements.whatsappGroupName.value ? ["Nome do grupo", form.elements.whatsappGroupName.value] : null,
      form.elements.document.value ? ["CPF ou CNPJ", form.elements.document.value] : null,
      form.elements.notes.value ? ["Observações", form.elements.notes.value] : null,
      ["Fornecedor padrão", form.elements.isDefault.checked ? "Sim" : "Não"]
    ].filter(Boolean);
    target.innerHTML = rows
      .map(([label, value]) => `<div class="wizard-summary-row"><span class="wizard-summary-label">${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`)
      .join("");
  }

  const supplierWizard = createDialogWizard({
    dialogId: "supplierDialog",
    formId: "supplierForm",
    navId: "supplierWizardNav",
    progressFillId: "supplierWizardProgressFill",
    progressLabelId: "supplierWizardProgressLabel",
    stepCount: 8,
    onReachLastStep: renderSupplierWizardSummary,
    validateStep: (step, form) => {
      if (step === 1 && !form.elements.name.value.trim()) {
        showAppAlert("Informe o nome do fornecedor.", { type: "warning" });
        form.elements.name.focus();
        return false;
      }
      return true;
    }
  });

  function openSupplierService(item, presetSupplierId = "") {
    if (reactSupplierFormsEnabled("openReactSupplierServiceForm")) {
      window.openReactSupplierServiceForm(item || null, presetSupplierId || "");
      return;
    }
    const form = byId("supplierServiceForm");
    form.reset();
    fillSelects();
    form.elements.id.value = item?.id || "";
    form.elements.supplierId.value = item?.supplierId || presetSupplierId || defaultSupplier()?.id || "";
    form.elements.supplierSearch.value = supplierOptionLabel(supplierById(form.elements.supplierId.value));
    form.elements.code.value = item?.code || "";
    form.elements.name.value = item?.name || "";
    form.elements.cost.value = item ? Number(item.cost).toFixed(2) : "";
    byId("supplierServiceDialogTitle").textContent = item ? "Editar serviço do fornecedor" : "Novo serviço do fornecedor";
    supplierServiceWizard.activate(window.matchMedia("(max-width: 1024px)").matches);
    byId("supplierServiceDialog").showModal();
    if (!supplierServiceWizard.isActive()) setTimeout(() => form.elements.supplierSearch.focus(), 0);
  }

  function renderSupplierServiceWizardSummary() {
    const form = byId("supplierServiceForm");
    const target = byId("supplierServiceWizardSummary");
    if (!target) return;
    const rows = [
      ["Fornecedor", form.elements.supplierSearch.value || "-"],
      form.elements.code.value ? ["Código", form.elements.code.value] : null,
      ["Nome do serviço", form.elements.name.value || "-"],
      ["Valor cobrado", money.format(Number(form.elements.cost.value || 0))]
    ].filter(Boolean);
    target.innerHTML = rows
      .map(([label, value]) => `<div class="wizard-summary-row"><span class="wizard-summary-label">${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`)
      .join("");
  }

  const supplierServiceWizard = createDialogWizard({
    dialogId: "supplierServiceDialog",
    formId: "supplierServiceForm",
    navId: "supplierServiceWizardNav",
    progressFillId: "supplierServiceWizardProgressFill",
    progressLabelId: "supplierServiceWizardProgressLabel",
    stepCount: 5,
    onReachLastStep: renderSupplierServiceWizardSummary,
    pickers: {
      supplierServiceForm: {
        searchField: "supplierSearch",
        idField: "supplierId",
        items: () => pickerSuppliers(),
        onApply: (form) => syncSupplierSearchField(form)
      }
    },
    validateStep: (step, form) => {
      if (step === 1) {
        const supplier = syncSupplierSearchField(form);
        if (!supplier) {
          showAppAlert("Selecione um fornecedor válido da lista.", { type: "warning" });
          document.querySelector('[data-picker-search-target="supplierServiceForm"]')?.classList.remove("hidden");
          form.elements.supplierSearch.focus();
          return false;
        }
      }
      if (step === 3 && !form.elements.name.value.trim()) {
        showAppAlert("Informe o nome do serviço.", { type: "warning" });
        form.elements.name.focus();
        return false;
      }
      if (step === 4 && (form.elements.cost.value === "" || Number(form.elements.cost.value) < 0)) {
        showAppAlert("Informe o valor cobrado pelo fornecedor.", { type: "warning" });
        form.elements.cost.focus();
        return false;
      }
      return true;
    }
  });

  function syncEntryServices(form, selected = "") {
    const supplierId = form.elements.supplierId.value;
    const services = state.supplierServices.filter((item) => item.supplierId === supplierId);
    byId("supplierEntryServiceOptions").innerHTML = services
      .map((item) => `<option value="${escapeHtml(supplierServiceOptionLabel(item))}"></option>`)
      .join("");
    const service = services.find((item) => item.id === selected) || null;
    form.elements.supplierServiceId.value = service?.id || "";
    form.elements.supplierServiceSearch.value = supplierServiceOptionLabel(service);
  }

  function syncSupplierEntryServiceSelection(form) {
    const service = clientSupplierServiceMatch(form.elements.supplierId.value, form.elements.supplierServiceSearch.value);
    form.elements.supplierServiceId.value = service?.id || "";
    if (service) form.elements.amount.value = Number(service.cost).toFixed(2);
  }

  function syncClientEntryServices(selected = "") {
    const form = byId("serviceForm");
    const supplierId = form.elements.supplierId.value;
    const services = state.supplierServices.filter((item) => item.supplierId === supplierId);
    byId("clientSupplierServiceOptions").innerHTML = services
      .map((item) => `<option value="${escapeHtml(supplierServiceOptionLabel(item))}"></option>`)
      .join("");
    const service = services.find((item) => item.id === selected);
    form.elements.supplierServiceId.value = service?.id || "";
    form.elements.supplierServiceSearch.value = supplierServiceOptionLabel(service);
    form.elements.supplierAmount.value = service ? Number(service.cost).toFixed(2) : "";
    setClientSupplierServiceError();
  }

  function syncClientEntryServiceSelection(showError = false) {
    const form = byId("serviceForm");
    const service = clientSupplierServiceMatch(
      form.elements.supplierId.value,
      form.elements.supplierServiceSearch.value
    );
    form.elements.supplierServiceId.value = service?.id || "";
    form.elements.supplierAmount.value = service ? Number(service.cost).toFixed(2) : "";
    if (service) setClientSupplierServiceError();
    else if (showError) setClientSupplierServiceError("Digite o código ou nome e escolha um serviço válido da lista.");
    return Boolean(service);
  }

  function resolveClientSupplierServiceSearchOnEnter() {
    const form = byId("serviceForm");
    const resolved = syncClientEntryServiceSelection(true);
    if (resolved) {
      const service = supplierServiceById(form.elements.supplierServiceId.value);
      if (service) form.elements.supplierServiceSearch.value = supplierServiceOptionLabel(service);
    }
    return resolved;
  }

  function renderClientSupplierServices() {
    byId("clientSupplierServiceList").innerHTML = clientSupplierServiceValues.map((item, index) => {
      const supplier = supplierById(item.supplierId);
      const service = supplierServiceById(item.supplierServiceId);
      return `<div class="client-supplier-service-item">
        <span>${escapeHtml(service?.name || "Serviço")}<small>${escapeHtml(supplier?.name || "Fornecedor")}</small></span>
        <strong>${money.format(item.amount)}</strong>
        ${item.locked
          ? `<span class="locked-service-note" title="Já está em uma conta a pagar e não pode ser removido aqui">Em conta</span>`
          : `<button type="button" data-remove-client-supplier-service="${index}" aria-label="Remover ${escapeHtml(service?.name || "serviço")}">×</button>`}
      </div>`;
    }).join("");
  }

  function addClientSupplierService() {
    const form = byId("serviceForm");
    syncSupplierSearchField(form);
    syncClientEntryServiceSelection(true);
    const supplierId = form.elements.supplierId.value;
    const supplierServiceId = form.elements.supplierServiceId.value;
    const amount = Number(form.elements.supplierAmount.value);
    if (!supplierId) {
      showAppAlert("Selecione o fornecedor.", { type: "warning" });
      form.elements.supplierSearch.focus();
      return false;
    }
    if (!supplierServiceId) {
      form.elements.supplierServiceSearch.focus();
      return false;
    }
    if (!Number.isFinite(amount) || amount < 0) {
      showAppAlert("Informe um custo válido para o fornecedor.", { type: "warning" });
      form.elements.supplierAmount.focus();
      return false;
    }
    if (clientSupplierServiceValues.some((item) =>
      item.supplierId === supplierId && item.supplierServiceId === supplierServiceId)) {
      showAppAlert("Este serviço do fornecedor já foi adicionado.", { type: "warning" });
      form.elements.supplierServiceSearch.focus();
      return false;
    }
    const otherServiceFromSameSupplier = clientSupplierServiceValues.find((item) => item.supplierId === supplierId);
    if (otherServiceFromSameSupplier) {
      const otherService = supplierServiceById(otherServiceFromSameSupplier.supplierServiceId);
      showAppAlert(
        `Este lançamento já tem "${otherService?.name || "outro serviço"}" deste fornecedor. Se a intenção era trocar, remova o anterior na lista abaixo.`,
        { type: "warning" }
      );
    }
    clientSupplierServiceValues.push({ supplierId, supplierServiceId, amount });
    renderClientSupplierServices();
    form.elements.supplierServiceId.value = "";
    form.elements.supplierServiceSearch.value = "";
    form.elements.supplierAmount.value = "";
    setClientSupplierServiceError();
    form.elements.supplierServiceSearch.focus();
    return true;
  }

  function hasClientSupplierServices() {
    return clientSupplierServiceValues.length > 0;
  }

  function currentClientSupplierServiceSelections() {
    return clientSupplierServiceValues.map((item) => ({ ...item }));
  }

  // Preenche a parte de fornecedor do lancamento com os servicos vinculados ao servico do catalogo.
  // Troca de servico: sai so o que veio do vinculo anterior (fromCatalog); o que foi adicionado a mao fica.
  // Itens vindos do vinculo nao passam pelo aviso de "outro servico do mesmo fornecedor" - o vinculo ja define isso.
  function applyCatalogSupplierLinks(supplierServiceIds = []) {
    const form = byId("serviceForm");
    const checkbox = form.elements.hasSupplierService;
    if (checkbox.disabled) return;
    const hadCatalogItems = clientSupplierServiceValues.some((item) => item.fromCatalog);
    clientSupplierServiceValues = clientSupplierServiceValues.filter((item) => !item.fromCatalog);
    supplierServiceIds.forEach((supplierServiceId) => {
      const service = supplierServiceById(supplierServiceId);
      if (!service || service.active === false || !supplierById(service.supplierId)) return;
      if (clientSupplierServiceValues.some((item) => item.supplierServiceId === service.id)) return;
      clientSupplierServiceValues.push({
        supplierId: service.supplierId,
        supplierServiceId: service.id,
        amount: Number(service.cost || 0),
        fromCatalog: true
      });
    });
    if (clientSupplierServiceValues.length) {
      checkbox.checked = true;
      toggleClientSupplierServiceSection(false);
    } else if (hadCatalogItems) {
      checkbox.checked = false;
      toggleClientSupplierServiceSection(true);
    }
    renderClientSupplierServices();
  }

  function toggleClientSupplierServiceSection(hidden) {
    byId("clientSupplierServiceSection")?.classList.toggle("hidden", hidden);
    byId("clientSupplierServiceItemsSection")?.classList.toggle("hidden", hidden);
  }

  // Complementar nao pode ter fornecedor proprio: trava por regra, nao por falta de dados.
  let clientEntryLockedAsSecondary = false;

  function resetClientEntryOptions(disabled = false, existingLinks = []) {
    const form = byId("serviceForm");
    const checkbox = form.elements.hasSupplierService;
    clientEntryLockedAsSecondary = Boolean(disabled);
    clientSupplierServiceValues = existingLinks.map((link) => ({ ...link }));
    renderClientSupplierServices();
    checkbox.checked = Boolean(clientSupplierServiceValues.length);
    toggleClientSupplierServiceSection(!clientSupplierServiceValues.length);
    form.elements.supplierId.value = defaultSupplier()?.id || "";
    form.elements.supplierSearch.value = supplierOptionLabel(defaultSupplier());
    syncClientEntryServices();
    syncClientSupplierAvailability();
  }

  // Recalcula se a caixa "utiliza servico de fornecedor" pode ser marcada.
  // Chamado ao abrir o lancamento e a cada render: se o dialogo abriu antes de
  // fornecedores/servicos chegarem do banco, a caixa destrava quando chegam.
  function syncClientSupplierAvailability() {
    const checkbox = byId("serviceForm")?.elements.hasSupplierService;
    if (!checkbox) return;
    const missingData = !state.suppliers.length || !state.supplierServices.length;
    checkbox.disabled = clientEntryLockedAsSecondary || (missingData && !checkbox.checked);
    byId("clientSupplierServiceHint").textContent = checkbox.disabled && !clientEntryLockedAsSecondary
      ? "Cadastre um fornecedor e pelo menos um serviço para ativar esta opção."
      : "Adicione um ou mais serviços. Cada custo será lançado separadamente por placa/referência.";
  }

  function clientEntrySelection() {
    const form = byId("serviceForm");
    if (!form.elements.hasSupplierService.checked) return null;
    if (!clientSupplierServiceValues.length) {
      return {
        error: "Adicione pelo menos um serviço do fornecedor usando o botão +.",
        field: form.elements.supplierServiceSearch
      };
    }
    return clientSupplierServiceValues.map((item) => ({ ...item }));
  }

  function createForClientEntries(entries, selections) {
    if (!selections?.length || !entries?.length) return [];
    const now = new Date().toISOString();
    const created = [];
    const entriesByReference = entries.filter((entry) => !entry.isSecondary);
    entriesByReference.forEach((entry) => selections.forEach((selection) => {
      const service = supplierServiceById(selection.supplierServiceId);
      if (!service) return;
      const supplierEntry = {
        id: crypto.randomUUID(),
        supplierId: selection.supplierId,
        supplierServiceId: selection.supplierServiceId,
        clientId: entry.clientId,
        clientServiceEntryId: entry.id,
        payableId: null,
        date: entry.date,
        description: service.name,
        reference: entry.reference,
        amount: selection.amount,
        status: "A fazer",
        source: "Cliente",
        notes: `Vinculado a ${entry.description}`,
        lastChangedBy: "Administrador",
        doneAt: null,
        deliveredAt: null,
        createdAt: now,
        updatedAt: now
      };
      state.supplierEntries.push(supplierEntry);
      created.push(supplierEntry);
    }));
    clientSupplierServiceValues = [];
    renderClientSupplierServices();
    saveState();
    return created;
  }

  function supplierRequestMessage(supplier, entries, includeGreeting = false) {
    const lines = entries.map((item) => `• ${item.reference || "Sem referência"} - ${item.description}`).join("\n");
    const greeting = includeGreeting ? `Olá, ${supplier.name}!\n\n` : "";
    return `${greeting}${lines}`;
  }

  function openWhatsApp(url, fallbackUrl) {
    if (!fallbackUrl) {
      window.location.href = url;
      return;
    }
    let handled = false;
    const markHandled = () => { handled = true; };
    window.addEventListener("blur", markHandled, { once: true });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) markHandled();
    }, { once: true });
    window.location.href = url;
    setTimeout(() => { if (!handled) window.open(fallbackUrl, "_blank", "noopener"); }, 1500);
  }

  // Compartilha os servicos marcados com o fornecedor. A janela antiga le as caixas da tela e a
  // React manda os ids marcados; a regra de envio (grupo, telefone, WhatsApp) e a mesma.
  async function shareSupplierRequests(supplierId, selectedIds, includeGreeting) {
    const supplier = supplierById(supplierId);
    const entries = state.supplierEntries.filter((item) => selectedIds.includes(item.id));
    if (!supplier || !entries.length) return showAppAlert("Selecione pelo menos um serviço.", { type: "warning" });
    const text = supplierRequestMessage(supplier, entries, includeGreeting);
    if (supplier.whatsappDestination === "group") {
      const mobileShare = navigator.share && window.matchMedia("(pointer: coarse)").matches;
      if (mobileShare) {
        await navigator.share({ title: supplier.whatsappGroupName || supplier.name, text });
      } else {
        navigator.clipboard.writeText(text).catch(() => {});
        openWhatsApp("whatsapp://send", "https://web.whatsapp.com/");
        showAppAlert(`Mensagem copiada. Escolha o grupo "${supplier.whatsappGroupName || supplier.name}" no aplicativo do WhatsApp e cole a mensagem.`, { type: "success" });
      }
      return;
    }
    const digits = String(supplier.phone || "").replace(/\D/g, "");
    const phone = digits.length === 10 || digits.length === 11 ? `55${digits}` : digits;
    if (!phone) return showAppAlert("Cadastre o WhatsApp deste fornecedor.", { type: "warning" });
    const webFallback = window.matchMedia("(pointer: coarse)").matches
      ? `https://api.whatsapp.com/send?phone=${phone}&text=${encodeURIComponent(text)}`
      : `https://web.whatsapp.com/send?phone=${phone}&text=${encodeURIComponent(text)}`;
    openWhatsApp(`whatsapp://send?phone=${phone}&text=${encodeURIComponent(text)}`, webFallback);
  }

  // Dados do dialogo "Enviar servicos agora?": a janela antiga (HTML) e a React desenham a partir disto.
  function supplierRequestShareData(entries) {
    const grouped = entries.reduce((result, item) => {
      (result[item.supplierId] ||= []).push(item);
      return result;
    }, {});
    return Object.entries(grouped).map(([supplierId, items]) => {
      const supplier = supplierById(supplierId);
      const isGroup = supplier?.whatsappDestination === "group";
      const names = [...new Set(items.map((item) => item.description || ""))];
      return {
        supplierId,
        name: supplier?.name || "Fornecedor",
        isGroup,
        destination: isGroup
          ? `Grupo: ${supplier.whatsappGroupName || "escolher no WhatsApp"}`
          : `WhatsApp: ${supplier?.phone || "não cadastrado"}`,
        groups: names.map((name) => ({
          name: name || "Sem descrição",
          count: items.filter((item) => (item.description || "") === name).length,
        })),
        items: items.map((item) => ({
          id: item.id,
          reference: item.reference || "Sem referência",
          description: item.description || "",
          groupIndex: names.indexOf(item.description || ""),
        })),
      };
    });
  }

  function reactSupplierRequestShareEnabled() {
    return localStorage.getItem("gestor-servicos-react-enviar-fornecedor") !== "0" && typeof window.openReactSupplierRequestShare === "function";
  }

  function offerSupplierRequestShare(entries) {
    if (!entries?.length) return Promise.resolve();
    const cards = supplierRequestShareData(entries);
    if (reactSupplierRequestShareEnabled()) {
      return new Promise((resolve) => window.openReactSupplierRequestShare(cards, resolve));
    }
    byId("supplierRequestShareList").innerHTML = cards.map((card) => {
      const groupToggles = card.groups.length > 1 ? `<div class="supplier-share-groups">
          <span>Marcar por serviço</span>
          ${card.groups.map((group, index) => `<label class="supplier-share-group">
            <input type="checkbox" data-supplier-share-group="${card.supplierId}" data-group-index="${index}" checked>
            <span>${escapeHtml(group.name)} (${group.count})</span>
          </label>`).join("")}
        </div>` : "";
      return `<section class="supplier-request-share-card">
        <div><h3>${escapeHtml(card.name)}</h3><span>${escapeHtml(card.destination)}</span></div>
        ${groupToggles}
        ${card.items.map((item) => `<label class="supplier-share-option">
          <input type="checkbox" value="${item.id}" data-supplier-share-entry="${card.supplierId}" data-group-index="${item.groupIndex}" checked>
          <span><strong>${escapeHtml(item.reference)}</strong><small>${escapeHtml(item.description)}</small></span>
        </label>`).join("")}
        <label class="supplier-share-greeting">
          <input type="checkbox" data-supplier-share-greeting="${card.supplierId}">
          <span>Incluir saudação</span>
        </label>
        <button class="primary" type="button" data-share-new-supplier-entries="${card.supplierId}">
          ${card.isGroup ? "Compartilhar no WhatsApp" : "Enviar pelo WhatsApp"}
        </button>
      </section>`;
    }).join("");
    byId("supplierRequestShareDialog").showModal();
    // Foco no primeiro "Compartilhar" (e nao no X) para o Enter enviar direto.
    byId("supplierRequestShareList").querySelector("[data-share-new-supplier-entries]")?.focus();
    return new Promise((resolve) => { supplierRequestShareResolver = resolve; });
  }

  // Mantem o "marcar por servico" coerente com as marcacoes individuais (todos/nenhum/parcial).
  function syncSupplierShareGroups(card) {
    card.querySelectorAll("[data-supplier-share-group]").forEach((groupField) => {
      const entries = [...card.querySelectorAll(`[data-supplier-share-entry][data-group-index="${groupField.dataset.groupIndex}"]`)];
      const checked = entries.filter((field) => field.checked).length;
      groupField.checked = checked === entries.length;
      groupField.indeterminate = checked > 0 && checked < entries.length;
    });
  }

  function closeSupplierRequestShare() {
    const dialog = byId("supplierRequestShareDialog");
    if (dialog.open) dialog.close();
    const resolve = supplierRequestShareResolver;
    supplierRequestShareResolver = null;
    resolve?.();
  }

  // Referencia trocada num lancamento do fornecedor que veio de um lancamento do cliente:
  // leva a troca para o lancamento do cliente, os complementares dele e os demais servicos
  // de fornecedor do mesmo lancamento (o caminho inverso ja existe no submit do serviceForm).
  function propagateClientEntryReference(clientServiceEntryId, item, now) {
    item.reference = item.reference.toUpperCase();
    const primary = state.services.find((service) => service.id === clientServiceEntryId);
    if (primary) {
      state.services
        .filter((service) => service.id === primary.id || (service.isSecondary && service.primaryEntryId === primary.id))
        .forEach((service) => {
          service.reference = item.reference;
          service.updatedAt = now;
        });
    }
    state.supplierEntries
      .filter((entry) => entry.clientServiceEntryId === clientServiceEntryId && entry.id !== item.id)
      .forEach((entry) => {
        entry.reference = item.reference;
        entry.updatedAt = now;
      });
  }

  // Lancamento do fornecedor em React (src/adminDialogs): ligado por padrao para todos desde
  // 2026-12-22 (desktop = formulario completo, celular/tablet = etapa a etapa);
  // ?newLancamentoFornecedor=0 volta a este dialogo naquele aparelho. Sem o pacote React, cai aqui.
  function reactSupplierEntryEnabled() {
    return localStorage.getItem("gestor-servicos-react-lancamento-fornecedor") !== "0"
      && typeof window.openReactSupplierEntry === "function";
  }

  function openSupplierEntry(item) {
    if (reactSupplierEntryEnabled()) {
      window.openReactSupplierEntry(item || null);
      return;
    }
    const form = byId("supplierEntryForm");
    form.reset();
    fillSelects();
    form.elements.id.value = item?.id || "";
    form.elements.clientServiceEntryId.value = item?.clientServiceEntryId || "";
    form.elements.clientId.value = item?.clientId || "";
    form.elements.supplierId.value = item?.supplierId || defaultSupplier()?.id || "";
    form.elements.supplierSearch.value = supplierOptionLabel(supplierById(form.elements.supplierId.value));
    syncEntryServices(form, item?.supplierServiceId || "");
    form.elements.date.value = item?.date || today();
    form.elements.reference.value = item?.reference || "";
    form.elements.amount.value = item ? Number(item.amount).toFixed(2) : "";
    form.elements.status.value = item?.status || "A fazer";
    form.elements.notes.value = item?.notes || "";
    byId("supplierEntryDialogTitle").textContent = item ? "Editar lançamento do fornecedor" : "Lançamento direto";
    supplierEntryWizard.activate(window.matchMedia("(max-width: 1024px)").matches);
    byId("supplierEntryDialog").showModal();
    if (!supplierEntryWizard.isActive()) setTimeout(() => form.elements.supplierSearch.focus(), 0);
  }

  function renderSupplierEntryWizardSummary() {
    const form = byId("supplierEntryForm");
    const target = byId("supplierEntryWizardSummary");
    if (!target) return;
    const service = supplierServiceById(form.elements.supplierServiceId.value);
    const rows = [
      ["Fornecedor", form.elements.supplierSearch.value || "-"],
      ["Serviço", service ? supplierServiceOptionLabel(service) : form.elements.supplierServiceSearch.value || "-"],
      ["Data", formatDate(form.elements.date.value)],
      form.elements.reference.value ? ["Referência", form.elements.reference.value] : null,
      ["Valor do fornecedor", money.format(Number(form.elements.amount.value || 0))],
      ["Status", form.elements.status.value],
      form.elements.notes.value ? ["Observações", form.elements.notes.value] : null
    ].filter(Boolean);
    target.innerHTML = rows
      .map(([label, value]) => `<div class="wizard-summary-row"><span class="wizard-summary-label">${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`)
      .join("");
  }

  const supplierEntryWizard = createDialogWizard({
    dialogId: "supplierEntryDialog",
    formId: "supplierEntryForm",
    navId: "supplierEntryWizardNav",
    progressFillId: "supplierEntryWizardProgressFill",
    progressLabelId: "supplierEntryWizardProgressLabel",
    stepCount: 8,
    onReachLastStep: renderSupplierEntryWizardSummary,
    pickers: {
      supplierEntrySupplier: {
        searchField: "supplierSearch",
        idField: "supplierId",
        items: () => pickerSuppliers(),
        onApply: (form) => { syncSupplierSearchField(form); supplierEntryWizard.renderPicker("supplierEntryService"); }
      },
      supplierEntryService: {
        searchField: "supplierServiceSearch",
        idField: "supplierServiceId",
        items: (form) => form.elements.supplierId.value ? pickerServicesForSupplier(form.elements.supplierId.value) : [],
        onApply: (form) => syncSupplierEntryServiceSelection(form)
      }
    },
    validateStep: (step, form) => {
      if (step === 1) {
        const supplier = syncSupplierSearchField(form);
        if (!supplier) {
          showAppAlert("Selecione um fornecedor válido da lista.", { type: "warning" });
          document.querySelector('[data-picker-search-target="supplierEntrySupplier"]')?.classList.remove("hidden");
          form.elements.supplierSearch.focus();
          return false;
        }
      }
      if (step === 2) {
        syncSupplierEntryServiceSelection(form);
        if (!form.elements.supplierServiceId.value) {
          showAppAlert("Selecione um serviço válido da lista.", { type: "warning" });
          document.querySelector('[data-picker-search-target="supplierEntryService"]')?.classList.remove("hidden");
          form.elements.supplierServiceSearch.focus();
          return false;
        }
      }
      if (step === 5) {
        if (form.elements.amount.value === "" || Number(form.elements.amount.value) < 0) {
          showAppAlert("Informe o valor do fornecedor.", { type: "warning" });
          form.elements.amount.focus();
          return false;
        }
      }
      return true;
    }
  });

  // "Gerar conta a pagar" em React (src/adminDialogs): ligado por padrao para todos desde 2026-12-22;
  // ?newContaPagar=0 volta ao dialogo antigo naquele aparelho. Sem o pacote React, cai aqui.
  function openPayable() {
    if (localStorage.getItem("gestor-servicos-react-conta-pagar") !== "0" && typeof window.openReactSupplierPayable === "function") {
      window.openReactSupplierPayable();
      return;
    }
    const form = byId("supplierPayableForm");
    form.reset();
    fillSelects();
    const week = currentOperationalWeek();
    form.elements.supplierId.value = defaultSupplier()?.id || "";
    form.elements.supplierSearch.value = supplierOptionLabel(defaultSupplier());
    form.elements.startDate.value = week.startDate;
    form.elements.endDate.value = week.endDate;
    supplierPayableWizard.activate(window.matchMedia("(max-width: 1024px)").matches);
    byId("supplierPayableDialog").showModal();
  }

  function renderSupplierPayableWizardSummary() {
    const form = byId("supplierPayableForm");
    const target = byId("supplierPayableWizardSummary");
    if (!target) return;
    const rows = [
      ["Fornecedor", form.elements.supplierSearch.value || "-"],
      ["Período", `${formatDate(form.elements.startDate.value)} a ${formatDate(form.elements.endDate.value)}`],
      ["Link semanal", form.elements.generatePortalLink.checked ? "Sim" : "Não"],
      ["Lista detalhada", form.elements.showEntries.checked ? "Sim" : "Não"]
    ];
    target.innerHTML = rows
      .map(([label, value]) => `<div class="wizard-summary-row"><span class="wizard-summary-label">${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`)
      .join("");
  }

  const supplierPayableWizard = createDialogWizard({
    dialogId: "supplierPayableDialog",
    formId: "supplierPayableForm",
    navId: "supplierPayableWizardNav",
    progressFillId: "supplierPayableWizardProgressFill",
    progressLabelId: "supplierPayableWizardProgressLabel",
    stepCount: 5,
    lastStepLabel: "Gerar pagamento",
    onReachLastStep: renderSupplierPayableWizardSummary,
    pickers: {
      supplierPayable: {
        searchField: "supplierSearch",
        idField: "supplierId",
        items: () => pickerSuppliers(),
        onApply: (form) => syncSupplierSearchField(form)
      }
    },
    validateStep: (step, form) => {
      if (step === 1) {
        const supplier = syncSupplierSearchField(form);
        if (!supplier) {
          showAppAlert("Selecione um fornecedor válido da lista.", { type: "warning" });
          document.querySelector('[data-picker-search-target="supplierPayable"]')?.classList.remove("hidden");
          form.elements.supplierSearch.focus();
          return false;
        }
      }
      if (step === 2) {
        const entries = state.supplierEntries.filter((item) =>
          item.supplierId === form.elements.supplierId.value && !item.payableId && item.status !== "Cancelado"
          && item.date >= form.elements.startDate.value && item.date <= form.elements.endDate.value);
        if (!entries.length) {
          showAppAlert("Não há lançamentos livres neste período.", { type: "warning" });
          return false;
        }
      }
      return true;
    }
  });

  function renderSupplierPaymentWizardSummary() {
    const form = byId("supplierPaymentForm");
    const target = byId("supplierPaymentWizardSummary");
    if (!target) return;
    const rows = [
      ["Data", formatDate(form.elements.date.value)],
      ["Valor pago", money.format(Number(form.elements.amount.value || 0))],
      ["Forma", form.elements.method.value],
      form.elements.note.value ? ["Observação", form.elements.note.value] : null
    ].filter(Boolean);
    target.innerHTML = rows
      .map(([label, value]) => `<div class="wizard-summary-row"><span class="wizard-summary-label">${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`)
      .join("");
  }

  const supplierPaymentWizard = createDialogWizard({
    dialogId: "supplierPaymentDialog",
    formId: "supplierPaymentForm",
    navId: "supplierPaymentWizardNav",
    progressFillId: "supplierPaymentWizardProgressFill",
    progressLabelId: "supplierPaymentWizardProgressLabel",
    stepCount: 5,
    lastStepLabel: "Confirmar baixa",
    onReachLastStep: renderSupplierPaymentWizardSummary,
    validateStep: (step, form) => {
      if (step === 2) {
        const payable = state.supplierPayables.find((item) => item.id === form.elements.payableId.value);
        const amount = Number(form.elements.amount.value);
        if (!amount || amount <= 0) {
          showAppAlert("Informe o valor pago.", { type: "warning" });
          form.elements.amount.focus();
          return false;
        }
        if (payable && amount > payableOpen(payable) + 0.001) {
          showAppAlert(`O valor máximo é ${money.format(payableOpen(payable))}.`, { type: "warning" });
          form.elements.amount.focus();
          return false;
        }
      }
      return true;
    }
  });

  // Conta a que um pagamento NOVO deste fornecedor sera vinculado (a ultima com saldo) e o aviso
  // exibido no dialogo. Usado pelo dialogo antigo e pelo React (src/adminDialogs).
  function supplierPaymentHintFor(supplierId) {
    if (!supplierId) return { payableId: "", text: "" };
    const payable = supplierLatestOpenPayableFor(supplierId);
    return {
      payableId: payable?.id || "",
      text: payable
        ? `Fornecedor com conta em aberto (${formatDate(payable.startDate)} a ${formatDate(payable.endDate)}). Saldo atual: ${money.format(payableOpen(payable))}. Este pagamento será vinculado a ela.`
        : "Fornecedor sem conta em aberto. Este pagamento ficará como adiantamento para a próxima conta."
    };
  }

  function updateSupplierAdvancePaymentHint(supplier) {
    const form = byId("supplierAdvancePaymentForm");
    const hint = byId("supplierAdvancePaymentHint");
    const result = supplierPaymentHintFor(supplier?.id || "");
    form.elements.payableId.value = result.payableId;
    hint.textContent = result.text;
    hint.classList.toggle("hidden", !result.text);
  }

  function syncSupplierAdvancePaymentSelection(form) {
    const supplier = syncSupplierSearchField(form);
    if (!form.elements.paymentId.value) updateSupplierAdvancePaymentHint(supplier);
    return supplier;
  }

  function openSupplierAdvancePaymentForm(item = null) {
    if (localStorage.getItem("gestor-servicos-react-pagamento-fornecedor") !== "0" && typeof window.openReactSupplierAdvancePayment === "function") {
      window.openReactSupplierAdvancePayment(item || null);
      return;
    }
    const form = byId("supplierAdvancePaymentForm");
    form.reset();
    form.elements.paymentId.value = item?.id || "";
    form.elements.payableId.value = item?.payableId || "";
    form.elements.supplierId.value = item?.supplierId || "";
    form.elements.supplierSearch.value = supplierOptionLabel(supplierById(form.elements.supplierId.value));
    form.elements.date.value = item?.date || today();
    form.elements.amount.value = item ? Number(item.amount).toFixed(2) : "";
    form.elements.method.value = item?.method || "";
    form.elements.note.value = item?.note || "";
    const hint = byId("supplierAdvancePaymentHint");
    if (item) {
      hint.textContent = "";
      hint.classList.add("hidden");
    } else {
      updateSupplierAdvancePaymentHint(null);
    }
    byId("supplierAdvancePaymentDialogTitle").textContent = item ? "Editar pagamento" : "Registrar pagamento";
    supplierAdvancePaymentWizard.activate(window.matchMedia("(max-width: 1024px)").matches);
    byId("supplierAdvancePaymentDialog").showModal();
    if (!supplierAdvancePaymentWizard.isActive()) setTimeout(() => form.elements.supplierSearch.focus(), 0);
  }

  function renderSupplierAdvancePaymentWizardSummary() {
    const form = byId("supplierAdvancePaymentForm");
    const target = byId("supplierAdvancePaymentWizardSummary");
    if (!target) return;
    const rows = [
      ["Fornecedor", form.elements.supplierSearch.value || "-"],
      ["Data", formatDate(form.elements.date.value)],
      ["Valor", money.format(Number(form.elements.amount.value || 0))],
      ["Forma", form.elements.method.value || "Não informada"],
      form.elements.note.value ? ["Observação", form.elements.note.value] : null
    ].filter(Boolean);
    target.innerHTML = rows
      .map(([label, value]) => `<div class="wizard-summary-row"><span class="wizard-summary-label">${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`)
      .join("");
  }

  const supplierAdvancePaymentWizard = createDialogWizard({
    dialogId: "supplierAdvancePaymentDialog",
    formId: "supplierAdvancePaymentForm",
    navId: "supplierAdvancePaymentWizardNav",
    progressFillId: "supplierAdvancePaymentWizardProgressFill",
    progressLabelId: "supplierAdvancePaymentWizardProgressLabel",
    stepCount: 6,
    lastStepLabel: "Registrar pagamento",
    onReachLastStep: renderSupplierAdvancePaymentWizardSummary,
    pickers: {
      supplierAdvancePayment: {
        searchField: "supplierSearch",
        idField: "supplierId",
        items: () => pickerSuppliers(),
        onApply: (form) => syncSupplierAdvancePaymentSelection(form)
      }
    },
    validateStep: (step, form) => {
      if (step === 1) {
        const supplier = syncSupplierAdvancePaymentSelection(form);
        if (!supplier) {
          showAppAlert("Selecione um fornecedor válido da lista.", { type: "warning" });
          document.querySelector('[data-picker-search-target="supplierAdvancePayment"]')?.classList.remove("hidden");
          form.elements.supplierSearch.focus();
          return false;
        }
      }
      if (step === 3) {
        if (form.elements.amount.value === "" || Number(form.elements.amount.value) <= 0) {
          showAppAlert("Informe o valor pago.", { type: "warning" });
          form.elements.amount.focus();
          return false;
        }
      }
      return true;
    }
  });

  function renderSupplierAccessWizardSummary() {
    const form = byId("supplierAccessForm");
    const target = byId("supplierAccessWizardSummary");
    if (!target) return;
    const rows = [
      ["Fornecedor", form.elements.supplierSearch.value || "-"],
      ["Período", `${formatDate(form.elements.startDate.value)} a ${formatDate(form.elements.endDate.value)}`],
      ["Validade", form.elements.validDays.value === "indeterminate" ? "Indeterminado (até ser removido)" : `${form.elements.validDays.value} dias`],
      ["Lançar e alterar", form.elements.canEdit.checked ? "Sim" : "Não"],
      ["Marcar como feito", form.elements.canMarkDone.checked ? "Sim" : "Não"],
      ["Cancelar serviços", form.elements.canCancel.checked ? "Sim" : "Não"],
      ["Observações de vínculo", form.elements.showLinkedNotes.checked ? "Sim" : "Não"],
      ["Lista detalhada", form.elements.showEntries.checked ? "Sim" : "Não"]
    ];
    target.innerHTML = rows
      .map(([label, value]) => `<div class="wizard-summary-row"><span class="wizard-summary-label">${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`)
      .join("");
  }

  const supplierAccessWizard = createDialogWizard({
    dialogId: "supplierAccessDialog",
    formId: "supplierAccessForm",
    navId: "supplierAccessWizardNav",
    progressFillId: "supplierAccessWizardProgressFill",
    progressLabelId: "supplierAccessWizardProgressLabel",
    stepCount: 9,
    lastStepLabel: "Gerar link",
    onReachLastStep: renderSupplierAccessWizardSummary,
    pickers: {
      supplierAccess: {
        searchField: "supplierSearch",
        idField: "supplierId",
        items: () => pickerSuppliers(),
        onApply: (form) => syncSupplierSearchField(form)
      }
    },
    validateStep: (step, form) => {
      if (step === 1) {
        if (!syncSupplierSearchField(form)) {
          showAppAlert("Selecione um fornecedor válido da lista.", { type: "warning" });
          form.elements.supplierSearch.focus();
          return false;
        }
      }
      if (step === 2) {
        if (!form.elements.startDate.value || !form.elements.endDate.value) {
          showAppAlert("Informe o período (data inicial e final).", { type: "warning" });
          return false;
        }
        if (form.elements.endDate.value < form.elements.startDate.value) {
          showAppAlert("A data final deve ser igual ou depois da data inicial.", { type: "warning" });
          return false;
        }
      }
      return true;
    }
  });

  function openAccess() {
    if (localStorage.getItem("gestor-servicos-react-acesso-fornecedor") !== "0" && typeof window.openReactSupplierAccess === "function") {
      window.openReactSupplierAccess();
      return;
    }
    const form = byId("supplierAccessForm");
    form.reset();
    generatedSupplierAccessUrl = "";
    generatedSupplierAccessText = "";
    byId("supplierAccessResult").classList.add("hidden");
    byId("supplierAccessError").classList.add("hidden");
    byId("supplierAccessError").textContent = "";
    byId("supplierAccessLink").textContent = "";
    byId("supplierAccessIdentifier").textContent = "";
    byId("supplierAccessPassword").textContent = "";
    const submitButton = form.querySelector('button[value="default"]');
    submitButton.disabled = false;
    submitButton.textContent = "Gerar link";
    fillSelects();
    const week = currentOperationalWeek();
    form.elements.supplierId.value = defaultSupplier()?.id || "";
    form.elements.supplierSearch.value = supplierOptionLabel(defaultSupplier());
    form.elements.startDate.value = week.startDate;
    form.elements.endDate.value = week.endDate;
    supplierAccessWizard.activate(window.matchMedia("(max-width: 1024px)").matches);
    byId("supplierAccessDialog").showModal();
  }

  async function issueSupplierPortalLink(payload) {
    const session = await window.supabaseClient.auth.getSession();
    const accessToken = session.data.session?.access_token;
    if (!accessToken) throw new Error("Sua sessão administrativa expirou. Entre novamente no sistema.");
    const response = await fetch("/.netlify/functions/issue-supplier-link", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify(payload)
    });
    const responseText = await response.text();
    let result = {};
    try { result = responseText ? JSON.parse(responseText) : {}; } catch {}
    if (!response.ok) throw new Error(result.error || `Não foi possível gerar o link (HTTP ${response.status}).`);
    if (!result.accessCode) throw new Error("O servidor não retornou o código de acesso.");
    return {
      ...result,
      url: `${location.origin}/fornecedor.html?acesso=${encodeURIComponent(result.accessCode)}`
    };
  }

  function supplierReportData(payable) {
    return {
      supplier: supplierById(payable.supplierId),
      entries: state.supplierEntries
        .filter((item) => item.payableId === payable.id)
        .sort((a, b) => a.date.localeCompare(b.date) || String(a.createdAt || "").localeCompare(String(b.createdAt || ""))),
      payments: state.supplierPayments
        .filter((item) => item.payableId === payable.id)
        .sort((a, b) => a.date.localeCompare(b.date) || String(a.createdAt || "").localeCompare(String(b.createdAt || "")))
    };
  }

  // Dados do demonstrativo da conta do fornecedor: a janela antiga (HTML) e a React desenham a partir disto.
  function supplierReportViewData(payableId) {
    const payable = state.supplierPayables.find((item) => item.id === payableId);
    if (!payable) return null;
    const { supplier, entries, payments } = supplierReportData(payable);
    const snapshot = payable.snapshot || {};
    return {
      id: payable.id,
      supplierName: supplier?.name || "",
      document: supplier?.document || "",
      phone: supplier?.phone || "",
      status: payableStatus(payable),
      period: `${formatDate(payable.startDate)} a ${formatDate(payable.endDate)}`,
      amount: payable.amount,
      paid: payablePaid(payable),
      open: payableOpen(payable),
      entryCount: entries.length,
      preferences: supplierPreferencesOf(payable).map((preference) => ({
        method: preference.method,
        holder: preference.holder || "",
        amount: Number(preference.amount || 0),
        pixKey: preference.pixKey || "",
        note: preference.note || "",
        updatedLabel: preference.updatedAt ? new Date(preference.updatedAt).toLocaleString("pt-BR") : "",
      })),
      entries: entries.map((item) => ({
        id: item.id,
        date: formatDate(item.date),
        description: item.description,
        reference: item.reference || "-",
        status: item.status,
        amount: item.amount,
        cancelled: item.status === "Cancelado",
        note: item.status === "Cancelado" ? item.cancellationReason || item.notes || "Cancelado" : item.notes || "-",
      })),
      payments: payments.map((item) => ({
        id: item.id,
        date: formatDate(item.date),
        method: item.method || "Não informada",
        note: item.note || "-",
        amount: item.amount,
      })),
      portal: snapshot.portalUrl ? {
        url: snapshot.portalUrl,
        identifier: snapshot.portalIdentifier || "",
        password: snapshot.portalPassword || "",
        summaryOnly: snapshot.showEntries === false,
      } : null,
    };
  }

  function openSupplierReport(payable) {
    if (!payable) return;
    activeSupplierReportId = payable.id;
    if (reactSupplierReportEnabled()) {
      window.openReactSupplierReport(payable.id);
      return;
    }
    const data = supplierReportViewData(payable.id);
    const entryRows = data.entries.map((item) => `<tr class="${item.cancelled ? "supplier-report-cancelled" : ""}">
      <td>${item.date}</td><td>${escapeHtml(item.description)}</td><td><strong>${escapeHtml(item.reference)}</strong></td>
      <td>${escapeHtml(item.status)}</td><td>${money.format(item.amount)}</td>
      <td>${escapeHtml(item.note)}</td>
    </tr>`).join("");
    const paymentRows = data.payments.map((item) => `<tr><td>${item.date}</td><td>${escapeHtml(item.method)}</td><td>${escapeHtml(item.note)}</td><td>${money.format(item.amount)}</td></tr>`).join("");
    const preferences = data.preferences;
    const preferenceSections = preferences.length
      ? preferences.map((preference, index) => `<section class="supplier-payment-request"><div><span class="eyebrow">Informado pelo fornecedor</span><h3>Solicitação de recebimento${preferences.length > 1 ? ` (${index + 1}/${preferences.length})` : ""}</h3><p>${preference.updatedLabel ? `Atualizado em ${preference.updatedLabel}` : ""}</p></div><span><small>Forma</small><strong>${escapeHtml(preference.method)}</strong></span><span><small>Titular</small><strong>${escapeHtml(preference.holder || "Não informado")}</strong></span><span><small>Valor solicitado</small><strong>${money.format(preference.amount)}</strong></span>${preference.pixKey ? `<span class="supplier-pix-data"><small>Chave PIX</small><strong>${escapeHtml(preference.pixKey)}</strong><button class="table-action" type="button" data-copy-supplier-pix="${escapeHtml(preference.pixKey)}">Copiar PIX</button></span>` : ""}${preference.note ? `<p>${escapeHtml(preference.note)}</p>` : ""}</section>`).join("")
      : `<section class="supplier-payment-request empty-request"><strong>O fornecedor ainda não informou como deseja receber.</strong></section>`;
    const portal = data.portal;
    byId("supplierReportContent").innerHTML = `
      <header class="supplier-report-header"><div><span class="eyebrow">Gestor de Serviços</span><h2>Demonstrativo do fornecedor</h2><p>${escapeHtml(data.supplierName || "Fornecedor")}</p></div><div><strong>${data.status}</strong><span>${data.period}</span></div></header>
      <section class="supplier-report-identification"><span><small>Fornecedor</small><strong>${escapeHtml(data.supplierName || "-")}</strong></span><span><small>Documento</small><strong>${escapeHtml(data.document || "Não informado")}</strong></span><span><small>Contato</small><strong>${escapeHtml(data.phone || "Não informado")}</strong></span></section>
      <section class="supplier-report-summary"><article><span>Total da conta</span><strong>${money.format(data.amount)}</strong></article><article><span>Total pago</span><strong>${money.format(data.paid)}</strong></article><article><span>Saldo</span><strong>${money.format(data.open)}</strong></article><article><span>Lançamentos</span><strong>${data.entryCount}</strong></article></section>
      ${preferenceSections}
      <section class="supplier-report-section"><div class="subsection-heading"><div><span class="eyebrow">Composição</span><h3>Lançamentos incluídos</h3></div></div><div class="catalog-table-wrap"><table class="catalog-table supplier-report-table"><thead><tr><th>Data</th><th>Serviço</th><th>Referência</th><th>Status</th><th>Valor</th><th>Observação</th></tr></thead><tbody>${entryRows || `<tr><td colspan="6">Nenhum lançamento.</td></tr>`}</tbody></table></div></section>
      ${portal ? `<section class="supplier-report-portal"><div><span class="eyebrow">Acesso semanal</span><h3>Link do fornecedor</h3><p>${portal.summaryOnly ? "Somente resumo, cards e gráficos" : "Resumo completo com lista de serviços"}</p></div><div class="tracking-access-credentials"><span><small>Link</small><strong>${escapeHtml(portal.url)}</strong></span>${portal.identifier ? `<span><small>Identificador</small><strong>${escapeHtml(portal.identifier)}</strong></span>` : ""}${portal.password ? `<span><small>Senha</small><strong>${escapeHtml(portal.password)}</strong></span>` : ""}</div><div class="tracking-access-actions"><button class="secondary" type="button" data-copy-supplier-link="${escapeHtml(portal.url)}">Copiar link</button>${portal.identifier ? `<button class="secondary" type="button" data-copy-supplier-link-identifier="${escapeHtml(portal.identifier)}">Copiar identificador</button>` : ""}${portal.password ? `<button class="secondary" type="button" data-copy-supplier-link-password="${escapeHtml(portal.password)}">Copiar senha</button>` : ""}<a href="${escapeHtml(portal.url)}" target="_blank" rel="noopener">Abrir portal</a></div></section>` : ""}
      <section class="supplier-report-section"><div class="subsection-heading"><div><span class="eyebrow">Financeiro</span><h3>Pagamentos realizados</h3></div></div><div class="catalog-table-wrap"><table class="catalog-table supplier-report-table"><thead><tr><th>Data</th><th>Forma</th><th>Observação</th><th>Valor pago</th></tr></thead><tbody>${paymentRows || `<tr><td colspan="4">Nenhum pagamento registrado.</td></tr>`}</tbody><tfoot><tr><th colspan="3">Total pago</th><th>${money.format(data.paid)}</th></tr></tfoot></table></div></section>`;
    byId("supplierReportDialog").showModal();
  }

  function reactSupplierReportEnabled() {
    return localStorage.getItem("gestor-servicos-react-demonstrativo-fornecedor") !== "0" && typeof window.openReactSupplierReport === "function";
  }

  function createSupplierReportPdf(payable) {
    const { supplier, entries, payments } = supplierReportData(payable);
    const safe = (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x20-\x7E]/g, "").replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
    const pages = [];
    let commands = [];
    let y = 0;

    function addPage() {
      if (commands.length) pages.push(commands.join("\n"));
      commands = [
        "0.086 0.31 0.263 rg 0 780 595 62 re f",
        "1 1 1 rg BT /F2 18 Tf 42 812 Td (Gestor de Servicos) Tj ET",
        "1 1 1 rg BT /F1 9 Tf 42 796 Td (Demonstrativo completo do fornecedor) Tj ET"
      ];
      y = 755;
      write(supplier?.name || "Fornecedor", 42, 16, true);
      write(`${formatDate(payable.startDate)} a ${formatDate(payable.endDate)}  |  Status: ${payableStatus(payable)}`, 310, 8);
      y -= 20;
      commands.push(`0.78 0.82 0.80 RG 42 ${y} m 553 ${y} l S`);
      y -= 20;
    }

    function write(value, x, size = 9, bold = false, color = "0.12 0.18 0.16") {
      commands.push(`${color} rg BT /${bold ? "F2" : "F1"} ${size} Tf ${x} ${y} Td (${safe(value)}) Tj ET`);
    }

    function ensureSpace(height = 30) {
      if (y - height < 48) addPage();
    }

    function heading(value) {
      ensureSpace(38);
      commands.push(`0.92 0.95 0.94 rg 42 ${y - 15} 511 24 re f`);
      write(value, 50, 10, true);
      y -= 32;
    }

    addPage();
    write(`Documento: ${supplier?.document || "Não informado"}`, 42, 9);
    write(`Contato: ${supplier?.phone || "Não informado"}`, 310, 9);
    y -= 30;
    write(`Total da conta: ${money.format(payable.amount)}`, 42, 11, true);
    write(`Total pago: ${money.format(payablePaid(payable))}`, 220, 11, true, "0.08 0.45 0.27");
    write(`Saldo: ${money.format(payableOpen(payable))}`, 400, 11, true, "0.75 0.32 0.08");
    y -= 35;

    const preferences = supplierPreferencesOf(payable);
    preferences.forEach((preference, index) => {
      heading(`Solicitação de recebimento do fornecedor${preferences.length > 1 ? ` (${index + 1}/${preferences.length})` : ""}`);
      write(`Forma: ${preference.method || "-"}`, 42, 9, true);
      write(`Valor solicitado: ${money.format(Number(preference.amount || 0))}`, 300, 9, true);
      y -= 16;
      write(`Titular: ${preference.holder || "Não informado"}`, 42, 8);
      write(`Chave PIX: ${preference.pixKey || "-"}`, 300, 8);
      y -= 16;
      write(`Observação: ${String(preference.note || "-").slice(0, 80)}`, 42, 8);
      y -= 24;
    });

    heading(`Lançamentos incluídos (${entries.length})`);
    entries.forEach((item) => {
      ensureSpace(42);
      commands.push(`0.97 0.98 0.97 rg 42 ${y - 24} 511 34 re f`);
      write(formatDate(item.date), 47, 7.5);
      write(String(item.description || "-").slice(0, 38), 105, 8, true);
      write(String(item.reference || "-").slice(0, 18), 300, 8, true, "0.12 0.38 0.68");
      write(item.status, 395, 7.5);
      write(money.format(item.amount), 475, 8, true);
      y -= 14;
      const detail = item.status === "Cancelado" ? `Motivo: ${item.cancellationReason || item.notes || "Não informado"}` : `Obs: ${item.notes || "-"}`;
      write(String(detail).slice(0, 92), 105, 6.8, false, "0.35 0.40 0.38");
      y -= 26;
    });

    heading(`Pagamentos realizados (${payments.length})`);
    if (!payments.length) {
      write("Nenhum pagamento registrado.", 42, 9);
      y -= 24;
    } else {
      payments.forEach((payment) => {
        ensureSpace(32);
        commands.push(`0.96 0.99 0.97 rg 42 ${y - 17} 511 26 re f`);
        write(formatDate(payment.date), 47, 8);
        write(String(payment.method || "Não informada").slice(0, 22), 125, 8, true);
        write(String(payment.note || "Sem observação").slice(0, 42), 260, 7.5);
        write(money.format(payment.amount), 470, 8, true, "0.08 0.45 0.27");
        y -= 31;
      });
    }
    ensureSpace(45);
    y -= 8;
    write(`TOTAL PAGO: ${money.format(payablePaid(payable))}`, 350, 11, true, "0.08 0.45 0.27");
    y -= 18;
    write(`SALDO: ${money.format(payableOpen(payable))}`, 350, 11, true, "0.75 0.32 0.08");
    pages.push(commands.join("\n"));

    const objects = [];
    const pageNumbers = pages.map((_, index) => 5 + index * 2);
    objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
    objects[2] = `<< /Type /Pages /Kids [${pageNumbers.map((number) => `${number} 0 R`).join(" ")}] /Count ${pages.length} >>`;
    objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";
    objects[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>";
    pages.forEach((content, index) => {
      const pageNumber = 5 + index * 2;
      objects[pageNumber] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pageNumber + 1} 0 R >>`;
      objects[pageNumber + 1] = `<< /Length ${content.length} >>\nstream\n${content}\nendstream`;
    });
    let pdf = "%PDF-1.4\n";
    const offsets = [0];
    for (let index = 1; index < objects.length; index += 1) { offsets[index] = pdf.length; pdf += `${index} 0 obj\n${objects[index]}\nendobj\n`; }
    const xref = pdf.length;
    pdf += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
    for (let index = 1; index < objects.length; index += 1) pdf += `${String(offsets[index]).padStart(10, "0")} 00000 n \n`;
    pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
    return new Blob([pdf], { type: "application/pdf" });
  }

  function reportFile(payable) {
    return `fornecedor-${normalized(supplierById(payable.supplierId)?.name).replace(/[^a-z0-9]+/g, "-")}-${payable.endDate}.pdf`;
  }

  function downloadReport(payable) {
    const url = URL.createObjectURL(createSupplierReportPdf(payable));
    const link = document.createElement("a"); link.href = url; link.download = reportFile(payable); link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  async function shareReport(payable) {
    const blob = createSupplierReportPdf(payable);
    const file = new File([blob], reportFile(payable), { type: "application/pdf" });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ title: "Relatório do fornecedor", text: `Relatório de ${formatDate(payable.startDate)} a ${formatDate(payable.endDate)}.`, files: [file] });
      return;
    }
    downloadReport(payable);
    showAppAlert("O PDF foi salvo. Anexe o arquivo na conversa do fornecedor.", { type: "success" });
  }

  byId("supplierForm").querySelector('input[name="document"]').addEventListener("input", (event) => {
    event.target.value = formatCpfCnpjInput(event.target.value);
  });

  // Gravacao do cadastro de fornecedor (dialogo antigo e React em src/adminDialogs). Recebe os campos
  // ja lidos; devolve { ok:false, error, field } ou { ok:true }. Marcar como padrao tira dos outros.
  function saveSupplier(input, { onCommitted } = {}) {
    const text = (name) => String(input[name] ?? "").trim();
    if (!text("name")) return { ok: false, error: "Informe o nome do fornecedor.", field: "name" };
    const existingSupplier = state.suppliers.find((supplier) => supplier.id === input.id);
    const item = {
      id: input.id || crypto.randomUUID(),
      code: existingSupplier?.code || nextAutoCode(state.suppliers),
      name: text("name"),
      phone: text("phone"),
      whatsappDestination: input.whatsappDestination || "individual",
      whatsappGroupName: text("whatsappGroupName"),
      document: text("document"),
      notes: text("notes"),
      isDefault: Boolean(input.isDefault),
      active: true
    };
    if (item.isDefault) state.suppliers.forEach((supplier) => { supplier.isDefault = false; });
    const index = state.suppliers.findIndex((supplier) => supplier.id === item.id);
    const isNewSupplier = index < 0;
    if (index >= 0) state.suppliers[index] = item; else state.suppliers.push(item);
    onCommitted?.();
    saveState();
    showAppAlert(isNewSupplier ? "Fornecedor cadastrado com sucesso." : "Fornecedor atualizado com sucesso.", { type: "success" });
    return { ok: true };
  }

  // Gravacao do servico do fornecedor (dialogo antigo e React). Recebe
  // { id, supplierId, code, name, cost }; devolve { ok:false, error, field } ou { ok:true }.
  function saveSupplierService(input, { onCommitted } = {}) {
    if (!supplierById(input.supplierId)) return { ok: false, error: "Selecione um fornecedor válido da lista.", field: "supplierSearch" };
    if (!String(input.name || "").trim()) return { ok: false, error: "Informe o nome do serviço.", field: "name" };
    if (input.cost === "" || input.cost == null || Number(input.cost) < 0) return { ok: false, error: "Informe o valor cobrado pelo fornecedor.", field: "cost" };
    // Codigo automatico por fornecedor (o codigo e unico dentro de cada um): mantem o existente ou
    // usa o maior codigo numerico daquele fornecedor + 1.
    const existingService = state.supplierServices.find((service) => service.id === input.id);
    const autoCode = String((state.supplierServices || [])
      .filter((service) => service.supplierId === input.supplierId)
      .reduce((max, service) => Math.max(max, Number(service.code) || 0), 0) + 1);
    const item = { id: input.id || crypto.randomUUID(), supplierId: input.supplierId, code: existingService?.code || autoCode, name: String(input.name).trim(), cost: Number(input.cost), active: true };
    const index = state.supplierServices.findIndex((service) => service.id === item.id);
    const isNewSupplierService = index < 0;
    if (index >= 0) state.supplierServices[index] = item; else state.supplierServices.push(item);
    onCommitted?.();
    saveState();
    showAppAlert(isNewSupplierService ? "Serviço do fornecedor cadastrado com sucesso." : "Serviço do fornecedor atualizado com sucesso.", { type: "success" });
    return { ok: true };
  }

  byId("supplierForm").addEventListener("submit", (event) => {
    if (event.submitter?.value === "cancel") return;
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const result = saveSupplier({
      id: data.get("id"), name: data.get("name"), phone: data.get("phone"),
      whatsappDestination: data.get("whatsappDestination"), whatsappGroupName: data.get("whatsappGroupName"),
      document: data.get("document"), notes: data.get("notes"), isDefault: data.get("isDefault") === "on"
    }, { onCommitted: () => form.closest("dialog").close() });
    if (!result.ok) {
      showAppAlert(result.error, { type: "warning" });
      form.elements[result.field]?.focus();
    }
  });

  byId("supplierServiceForm").addEventListener("submit", (event) => {
    if (event.submitter?.value === "cancel") return;
    event.preventDefault();
    const form = event.currentTarget;
    if (!syncSupplierSearchField(form)) {
      showAppAlert("Selecione um fornecedor válido da lista.", { type: "warning" });
      form.elements.supplierSearch.focus();
      return;
    }
    const data = new FormData(form);
    const result = saveSupplierService({
      id: data.get("id"), supplierId: data.get("supplierId"), code: data.get("code"), name: data.get("name"), cost: data.get("cost")
    }, { onCommitted: () => form.closest("dialog").close() });
    if (!result.ok) {
      showAppAlert(result.error, { type: "warning" });
      form.elements[result.field]?.focus();
    }
  });

  // Gravacao do lancamento do fornecedor (dialogo antigo e React em src/adminDialogs). Recebe
  // { id, supplierId, supplierServiceId, clientId, clientServiceEntryId, date, reference, amount,
  // status, notes } ja lidos; devolve { ok:false, error, field } ou { ok:true } depois de tentar
  // sincronizar. onCommitted roda logo depois de gravar no estado (para fechar o dialogo).
  async function saveSupplierEntry(input, { onCommitted } = {}) {
    if (!supplierById(input.supplierId)) return { ok: false, error: "Selecione um fornecedor válido da lista.", field: "supplierSearch" };
    const service = supplierServiceById(input.supplierServiceId);
    if (!service || service.supplierId !== input.supplierId) return { ok: false, error: "Selecione um serviço válido da lista.", field: "supplierServiceSearch" };
    const existing = state.supplierEntries.find((entry) => entry.id === input.id);
    const now = new Date().toISOString();
    const status = input.status;
    const item = { id: input.id || crypto.randomUUID(), supplierId: input.supplierId, supplierServiceId: input.supplierServiceId, clientId: input.clientId || null, clientServiceEntryId: input.clientServiceEntryId || null, payableId: existing?.payableId || null, date: input.date, description: service?.name || "", reference: String(input.reference || "").trim(), amount: Number(input.amount), status, source: existing?.source || (input.clientId ? "Cliente" : "Direto"), notes: String(input.notes || "").trim(), lastChangedBy: "Administrador", doneAt: ["Feito", "Entregue"].includes(status) ? existing?.doneAt || now : null, deliveredAt: status === "Entregue" ? existing?.deliveredAt || now : null, createdAt: existing?.createdAt || now, updatedAt: now };
    if (existing && item.clientServiceEntryId && item.reference !== (existing.reference || "")) {
      propagateClientEntryReference(item.clientServiceEntryId, item, now);
    }
    const index = state.supplierEntries.findIndex((entry) => entry.id === item.id);
    const isNewSupplierEntry = index < 0;
    if (index >= 0) state.supplierEntries[index] = item; else state.supplierEntries.push(item);
    onCommitted?.();
    try {
      await window.persistStateNow();
      showAppAlert(isNewSupplierEntry ? "Lançamento do fornecedor salvo com sucesso." : "Lançamento do fornecedor atualizado com sucesso.", { type: "success" });
    } catch (error) {
      console.error("Falha ao sincronizar o lançamento do fornecedor:", error);
      showAppAlert("O lançamento ficou salvo neste aparelho, mas a sincronização online falhou. O sistema tentará novamente.", { type: "error" });
      saveState();
    }
    return { ok: true };
  }

  byId("supplierEntryForm").addEventListener("submit", async (event) => {
    if (event.submitter?.value === "cancel") return;
    event.preventDefault();
    const form = event.currentTarget;
    if (!syncSupplierSearchField(form)) {
      showAppAlert("Selecione um fornecedor válido da lista.", { type: "warning" });
      form.elements.supplierSearch.focus();
      return;
    }
    syncSupplierEntryServiceSelection(form);
    if (!form.elements.supplierServiceId.value) {
      showAppAlert("Selecione um serviço válido da lista.", { type: "warning" });
      form.elements.supplierServiceSearch.focus();
      return;
    }
    const data = new FormData(form);
    const result = await saveSupplierEntry({
      id: data.get("id"), supplierId: data.get("supplierId"), supplierServiceId: data.get("supplierServiceId"),
      clientId: data.get("clientId"), clientServiceEntryId: data.get("clientServiceEntryId"), date: data.get("date"),
      reference: data.get("reference"), amount: data.get("amount"), status: data.get("status"), notes: data.get("notes")
    }, { onCommitted: () => form.closest("dialog").close() });
    if (!result.ok) {
      showAppAlert(result.error, { type: "warning" });
      form.elements[result.field]?.focus();
    }
  });

  byId("supplierEntryForm").addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.shiftKey || event.target.tagName === "BUTTON") return;
    if (event.target.tagName === "TEXTAREA") return;
    if (supplierEntryWizard.isActive()) return;
    event.preventDefault();
    const form = event.currentTarget;
    const fields = [
      form.elements.supplierSearch,
      form.elements.supplierServiceSearch,
      form.elements.date,
      form.elements.reference,
      form.elements.amount,
      form.elements.status,
      form.elements.notes
    ].filter((field) => field && !field.disabled);
    const index = fields.indexOf(event.target);
    if (index < 0) return;
    const next = fields.slice(index + 1).find((field) => field !== form.elements.date);
    if (next) next.focus();
    else form.requestSubmit(form.querySelector('button[value="default"]'));
  });

  // Gravacao de "Cancelar servico do fornecedor" (dialogo antigo e React). Recebe { entryId, reason };
  // zera o custo, mantem o registro no historico. Devolve { ok:false, error, field } ou { ok:true }.
  function cancelSupplierEntry(input, { onCommitted } = {}) {
    const entry = state.supplierEntries.find((item) => item.id === input.entryId);
    if (!entry || entry.payableId) return { ok: false, error: "Este serviço já está em uma conta a pagar e não pode ser cancelado." };
    const reason = String(input.reason || "").trim();
    if (!reason) return { ok: false, error: "Informe o motivo do cancelamento.", field: "reason" };
    entry.cancellationOriginalAmount = Number(entry.amount);
    entry.cancellationReason = reason;
    entry.amount = 0;
    entry.status = "Cancelado";
    entry.lastChangedBy = "Administrador";
    entry.updatedAt = new Date().toISOString();
    onCommitted?.();
    saveState();
    showAppAlert("Lançamento do fornecedor cancelado com sucesso.", { type: "success" });
    return { ok: true };
  }

  function supplierCancelDescription(entry) {
    return `${entry.description} · ${entry.reference || "Sem referência"} · ${supplierById(entry.supplierId)?.name || ""}`;
  }

  byId("supplierCancelForm").addEventListener("submit", (event) => {
    if (event.submitter?.value === "cancel") return;
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const result = cancelSupplierEntry({ entryId: data.get("entryId"), reason: data.get("reason") }, { onCommitted: () => form.closest("dialog").close() });
    if (!result.ok && result.field) showAppAlert(result.error, { type: "warning" });
  });

  // Gravacao de "Gerar conta a pagar" (dialogo antigo e React em src/adminDialogs). Recebe
  // { supplierId, startDate, endDate, generatePortalLink, showEntries }; devolve
  // { ok:false, error, field } (nada gravado) ou { ok:true }. onCommitted roda ao gravar no estado
  // (para fechar o dialogo); depois grava, gera o link semanal se pedido e abre o relatorio.
  async function generateSupplierPayable(input, { onCommitted } = {}) {
    if (!supplierById(input.supplierId)) return { ok: false, error: "Selecione um fornecedor válido da lista.", field: "supplierSearch" };
    const entries = state.supplierEntries.filter((item) => item.supplierId === input.supplierId && !item.payableId && item.status !== "Cancelado" && item.date >= input.startDate && item.date <= input.endDate);
    if (!entries.length) return { ok: false, error: "Não há lançamentos livres neste período." };
    const payableId = crypto.randomUUID();
    const amount = entries.reduce((sum, item) => sum + Number(item.amount), 0);
    const payable = { id: payableId, supplierId: input.supplierId, startDate: input.startDate, endDate: input.endDate, amount, status: "Aberta", snapshot: { entryCount: entries.length }, createdAt: new Date().toISOString() };
    state.supplierPayables.push(payable);
    allocateSupplierAdvancePayments(payable, supplierAvailableAdvancePayments(payable.supplierId));
    entries.forEach((item) => { item.payableId = payableId; });
    onCommitted?.();
    await window.persistStateNow();
    showAppAlert("Conta do fornecedor gerada com sucesso.", { type: "success" });
    if (input.generatePortalLink) {
      try {
        const issued = await issueSupplierPortalLink({
          supplierId: payable.supplierId,
          startDate: payable.startDate,
          endDate: payable.endDate,
          validDays: 30,
          canEdit: false,
          canMarkDone: false,
          canCancel: false,
          showLinkedNotes: false,
          showEntries: Boolean(input.showEntries),
          replaceExisting: true
        });
        payable.snapshot = {
          ...payable.snapshot,
          portalUrl: issued.url,
          portalIdentifier: issued.identifier,
          portalPassword: issued.password,
          showEntries: Boolean(input.showEntries)
        };
        generatedSupplierAccessUrl = issued.url;
        generatedSupplierAccessText = `Olá, ${issued.supplierName}. Consulte o resumo de ${formatDate(payable.startDate)} a ${formatDate(payable.endDate)}:
${issued.url}

Sem senha: só o resumo, sem valores.
Com senha (acesso completo, incluindo contas a pagar):
Identificador: ${issued.identifier}
Senha: ${issued.password}`;
        await window.persistStateNow();
      } catch (error) {
        console.error(error);
        showAppAlert(`A conta foi gerada, mas o link do fornecedor não pôde ser criado. ${error.message}`, { type: "error" });
      }
    }
    showSupplierTab("payables"); openSupplierReport(payable);
    return { ok: true };
  }

  byId("supplierPayableForm").addEventListener("submit", async (event) => {
    if (event.submitter?.value === "cancel") return;
    event.preventDefault();
    const form = event.currentTarget;
    if (!syncSupplierSearchField(form)) {
      showAppAlert("Selecione um fornecedor válido da lista.", { type: "warning" });
      form.elements.supplierSearch.focus();
      return;
    }
    const data = new FormData(form);
    const result = await generateSupplierPayable({
      supplierId: data.get("supplierId"), startDate: data.get("startDate"), endDate: data.get("endDate"),
      generatePortalLink: data.get("generatePortalLink") === "on", showEntries: data.get("showEntries") === "on"
    }, { onCommitted: () => form.closest("dialog").close() });
    if (!result.ok) showAppAlert(result.error, { type: "warning" });
  });

  // Gravacao de "Dar baixa no fornecedor" (dialogo antigo e React). Recebe
  // { payableId, supplierId, date, amount, method, note }; devolve { ok:false, error, field } ou
  // { ok:true }. Nao passa do saldo da conta; depois de gravar abre o relatorio da conta.
  function saveSupplierPayableBaixa(input, { onCommitted } = {}) {
    const payable = state.supplierPayables.find((item) => item.id === input.payableId);
    if (!payable) return { ok: false, error: "Conta do fornecedor não encontrada." };
    const amount = Number(input.amount);
    if (!amount || amount <= 0) return { ok: false, error: "Informe o valor pago.", field: "amount" };
    if (amount > payableOpen(payable) + 0.001) return { ok: false, error: `O valor máximo é ${money.format(payableOpen(payable))}.`, field: "amount" };
    state.supplierPayments.push({ id: crypto.randomUUID(), supplierId: input.supplierId, payableId: payable.id, date: input.date, amount, method: input.method, note: String(input.note || "").trim(), createdAt: new Date().toISOString() });
    payable.status = payableOpen(payable) <= 0.001 ? "Paga" : "Parcial";
    onCommitted?.(); saveState(); openSupplierReport(payable);
    showAppAlert("Pagamento ao fornecedor registrado com sucesso.", { type: "success" });
    return { ok: true };
  }

  // Valores iniciais da baixa a partir das preferencias de recebimento do fornecedor (Baixa parcial/Quitar).
  function supplierBaixaPrefill(payable, mode) {
    const preferences = supplierPreferencesOf(payable);
    const preferenceTotal = preferences.reduce((sum, item) => sum + Number(item.amount || 0), 0);
    return {
      amount: mode === "full"
        ? payableOpen(payable).toFixed(2)
        : preferenceTotal ? Math.min(preferenceTotal, payableOpen(payable)).toFixed(2) : "",
      method: preferences.length === 1 ? preferences[0].method : "",
      note: preferences.length ? preferences.map((preference) =>
        [`Solicitado pelo fornecedor (${preference.method})`, `Valor: ${money.format(Number(preference.amount || 0))}`, preference.holder && `Titular: ${preference.holder}`, preference.pixKey && `PIX: ${preference.pixKey}`, preference.note].filter(Boolean).join(" | ")
      ).join("\n") : ""
    };
  }

  byId("supplierPaymentForm").addEventListener("submit", (event) => {
    if (event.submitter?.value === "cancel") return;
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const result = saveSupplierPayableBaixa({
      payableId: data.get("payableId"), supplierId: data.get("supplierId"), date: data.get("date"),
      amount: data.get("amount"), method: data.get("method"), note: data.get("note")
    }, { onCommitted: () => form.closest("dialog").close() });
    if (!result.ok) showAppAlert(result.error, { type: "warning" });
  });

  // Gravacao de "Registrar pagamento" ao fornecedor (dialogo antigo e React). Recebe
  // { paymentId, payableId, supplierId, date, amount, method, note }; devolve { ok:false, error, field }
  // ou { ok:true }. Acima do saldo da conta vinculada aplica o devido e gera adiantamento com a sobra.
  function saveSupplierAdvancePayment(input, { onCommitted } = {}) {
    if (!supplierById(input.supplierId)) return { ok: false, error: "Selecione um fornecedor válido da lista.", field: "supplierSearch" };
    const existingPayment = state.supplierPayments.find((item) => item.id === input.paymentId);
    const now = new Date().toISOString();
    const payableId = input.payableId || existingPayment?.payableId || null;
    const amount = Number(input.amount);
    const linkedPayable = state.supplierPayables.find((item) => item.id === payableId);
    let appliedAmount = amount;
    let creditAmount = 0;
    if (linkedPayable) {
      if (input.supplierId !== linkedPayable.supplierId) {
        return { ok: false, error: "O fornecedor do pagamento deve ser o mesmo da conta.", field: "supplierSearch" };
      }
      const available = payableOpen(linkedPayable) + Number(existingPayment?.amount || 0);
      if (amount > available + 0.001) {
        appliedAmount = available;
        creditAmount = amount - available;
      }
    }
    const payment = {
      id: input.paymentId || crypto.randomUUID(),
      supplierId: input.supplierId,
      payableId,
      date: input.date,
      amount: appliedAmount,
      method: input.method,
      note: input.note,
      paymentSource: existingPayment?.paymentSource || "Manual",
      createdAt: existingPayment?.createdAt || now
    };
    const index = state.supplierPayments.findIndex((item) => item.id === payment.id);
    const isNewPayment = index < 0;
    if (index >= 0) state.supplierPayments[index] = payment;
    else state.supplierPayments.push(payment);
    if (creditAmount > 0.001) {
      state.supplierPayments.push({
        id: crypto.randomUUID(),
        supplierId: payment.supplierId,
        payableId: null,
        date: payment.date,
        amount: creditAmount,
        method: payment.method,
        note: `Crédito de ${money.format(creditAmount)} gerado por pagamento acima do saldo da conta`,
        paymentSource: "Credito de pagamento",
        createdAt: now
      });
    }
    onCommitted?.();
    saveState();
    showAppAlert(
      creditAmount > 0.001
        ? `Pagamento cadastrado. ${money.format(appliedAmount)} aplicado à conta e ${money.format(creditAmount)} viraram adiantamento para a próxima conta.`
        : (isNewPayment ? "Pagamento cadastrado com sucesso." : "Pagamento atualizado com sucesso."),
      { type: "success" }
    );
    return { ok: true };
  }

  byId("supplierAdvancePaymentForm").addEventListener("submit", (event) => {
    if (event.submitter?.value === "cancel") return;
    event.preventDefault();
    const form = event.currentTarget;
    syncSupplierAdvancePaymentSelection(form);
    if (!form.elements.supplierId.value) {
      showAppAlert("Selecione um fornecedor válido da lista.", { type: "warning" });
      form.elements.supplierSearch.focus();
      return;
    }
    const data = new FormData(form);
    const result = saveSupplierAdvancePayment({
      paymentId: data.get("paymentId"), payableId: data.get("payableId"), supplierId: data.get("supplierId"),
      date: data.get("date"), amount: data.get("amount"), method: data.get("method"), note: data.get("note")
    }, { onCommitted: () => { form.reset(); form.closest("dialog").close(); } });
    if (!result.ok) showAppAlert(result.error, { type: "warning" });
  });

  // Geracao do link do fornecedor (dialogo antigo e React em src/adminDialogs). Recebe
  // { supplierId, startDate, endDate, validDays, canEdit, canMarkDone, canCancel, showLinkedNotes,
  // showEntries }. Devolve { ok:true, url, text, identifier, password, supplierName } ou { ok:false, error }.
  async function generateSupplierAccess(input) {
    if (!supplierById(input.supplierId)) return { ok: false, error: "Selecione um fornecedor válido da lista.", kind: "warning", field: "supplierSearch" };
    try {
      const session = await window.supabaseClient.auth.getSession();
      const accessToken = session.data.session?.access_token;
      if (!accessToken) throw new Error("Sua sessão administrativa expirou. Entre novamente no sistema.");
      const response = await fetch("/.netlify/functions/issue-supplier-link", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({
          supplierId: input.supplierId,
          startDate: input.startDate,
          endDate: input.endDate,
          validDays: input.validDays,
          canEdit: Boolean(input.canEdit),
          canMarkDone: Boolean(input.canMarkDone),
          canCancel: Boolean(input.canCancel),
          showLinkedNotes: Boolean(input.showLinkedNotes),
          showEntries: Boolean(input.showEntries),
          replaceExisting: true
        })
      });
      const responseText = await response.text();
      let result = {};
      try { result = responseText ? JSON.parse(responseText) : {}; } catch {}
      if (!response.ok) throw new Error(result.error || `Não foi possível gerar o link (HTTP ${response.status}).`);
      if (!result.accessCode) throw new Error("O servidor não retornou o código de acesso.");

      const url = `${location.origin}/fornecedor.html?acesso=${encodeURIComponent(result.accessCode)}`;
      const text = `Olá, ${result.supplierName}. Acompanhe os serviços de ${formatDate(input.startDate)} a ${formatDate(input.endDate)}:\n${url}\n\nSem senha: só os serviços, sem valores.\nCom senha (acesso completo, incluindo contas a pagar):\nIdentificador: ${result.identifier}\nSenha: ${result.password}`;
      generatedSupplierAccessUrl = url;
      generatedSupplierAccessText = text;
      if (accessTabState === "links") renderSupplierLinksPanel();
      return { ok: true, url, text, identifier: result.identifier, password: result.password, supplierName: result.supplierName };
    } catch (error) {
      console.error(error);
      return { ok: false, error: error.message || "Não foi possível gerar o link do fornecedor.", kind: "error" };
    }
  }

  function shareSupplierAccessViaWhatsApp(text) {
    const link = document.createElement("a");
    link.href = `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`;
    link.target = "_blank";
    link.rel = "noopener";
    link.click();
  }

  byId("supplierAccessForm").addEventListener("submit", async (event) => {
    if (event.submitter?.value === "cancel") return;
    event.preventDefault();
    const form = event.currentTarget;
    if (!syncSupplierSearchField(form)) {
      showAppAlert("Selecione um fornecedor válido da lista.", { type: "warning" });
      form.elements.supplierSearch.focus();
      return;
    }
    const submitButton = event.submitter;
    const data = new FormData(form);
    const errorBox = byId("supplierAccessError");
    const resultBox = byId("supplierAccessResult");
    submitButton.disabled = true;
    submitButton.textContent = "Gerando...";
    errorBox.classList.add("hidden");
    resultBox.classList.add("hidden");
    try {
      const result = await generateSupplierAccess({
        supplierId: data.get("supplierId"),
        startDate: data.get("startDate"),
        endDate: data.get("endDate"),
        validDays: data.get("validDays"),
        canEdit: data.get("canEdit") === "on",
        canMarkDone: data.get("canMarkDone") === "on",
        canCancel: data.get("canCancel") === "on",
        showLinkedNotes: data.get("showLinkedNotes") === "on",
        showEntries: data.get("showEntries") === "on"
      });
      if (!result.ok) {
        errorBox.textContent = result.error;
        errorBox.classList.remove("hidden");
        submitButton.textContent = "Tentar novamente";
        return;
      }
      byId("supplierAccessStatus").textContent = `Link de ${result.supplierName} gerado com sucesso`;
      byId("supplierAccessLink").textContent = result.url;
      byId("supplierAccessIdentifier").textContent = result.identifier;
      byId("supplierAccessPassword").textContent = result.password;
      resultBox.classList.remove("hidden");
      submitButton.textContent = "Gerar novo link";
    } finally {
      submitButton.disabled = false;
    }
  });

  function handleSupplierSearchChange(event) {
    if (!event.target.matches('input[name="supplierSearch"]')) return;
    const form = event.target.form;
    // Os dialogos em React tem campos com o mesmo nome, mas cuidam deles sozinhos.
    if (!form?.elements.supplierId) return;
    syncSupplierSearchField(form);
    if (form.id === "serviceForm") syncClientEntryServices();
    if (form.id === "supplierEntryForm") syncEntryServices(form);
  }

  document.addEventListener("change", (event) => {
    handleSupplierSearchChange(event);
    if (event.target.matches("#serviceForm input[name=hasSupplierService]")) {
      if (!event.target.checked) clientSupplierServiceValues = clientSupplierServiceValues.filter((item) => item.id);
      toggleClientSupplierServiceSection(!event.target.checked && !clientSupplierServiceValues.length);
      if (event.target.checked) {
        event.target.form.elements.supplierId.value ||= defaultSupplier()?.id || "";
        event.target.form.elements.supplierSearch.value ||= supplierOptionLabel(supplierById(event.target.form.elements.supplierId.value));
        syncClientEntryServices();
      } else {
        renderClientSupplierServices();
      }
    }
    if (event.target.matches("#supplierEntryForm input[name=supplierServiceSearch]")) syncSupplierEntryServiceSelection(event.target.form);
    if (event.target.matches("#supplierServicesSelectAll")) {
      document.querySelectorAll(".supplier-service-row-check").forEach((field) => { field.checked = event.target.checked; });
      updateSupplierServicesSelectionUI();
    }
    if (event.target.matches(".supplier-service-row-check")) updateSupplierServicesSelectionUI();
  });

  document.addEventListener("input", (event) => {
    handleSupplierSearchChange(event);
    if (event.target.matches("#supplierServicesDialogSearch")) renderSupplierServicesDialogList();
    if (event.target.matches("#serviceForm input[name=supplierServiceSearch]")) {
      setClientSupplierServiceError();
      syncClientEntryServiceSelection();
    }
    if (event.target.matches("#supplierEntryForm input[name=supplierServiceSearch]")) syncSupplierEntryServiceSelection(event.target.form);
  });

  document.addEventListener("blur", (event) => {
    if (!event.target.matches("#serviceForm input[name=supplierServiceSearch]")) return;
    if (event.target.value.trim()) syncClientEntryServiceSelection(true);
  }, true);

  document.addEventListener("click", async (event) => {
    if (event.target.closest("[data-select-supplier-entry], [data-select-all-supplier-entries]")) return;
    const tab = event.target.closest("[data-supplier-tab]"); if (tab) showSupplierTab(tab.dataset.supplierTab);
    const panelTab = event.target.closest("[data-supplier-panel-tab]");
    if (panelTab) showSupplierDashboardTab(panelTab.dataset.supplierPanelTab);
    const tabShortcut = event.target.closest("[data-supplier-tab-shortcut]");
    if (tabShortcut) showSupplierTab(tabShortcut.dataset.supplierTabShortcut);
    const action = event.target.closest("[data-supplier-action]");
    if (action) ({ supplier: () => openSupplier(), service: () => openSupplierService(), entry: () => openSupplierEntry(), payable: openPayable, advancePayment: () => openSupplierAdvancePaymentForm(), access: openAccess }[action.dataset.supplierAction])?.();
    const dashboardPeriodButton = event.target.closest("[data-supplier-dashboard-period]");
    if (dashboardPeriodButton) {
      const mode = dashboardPeriodButton.dataset.supplierDashboardPeriod;
      const period = mode === "month" ? monthPeriod() : currentOperationalWeek();
      byId("supplierDashboardStart").value = period.startDate;
      byId("supplierDashboardEnd").value = period.endDate;
      document.querySelectorAll("[data-supplier-dashboard-period]").forEach((button) => {
        button.classList.toggle("active", button.dataset.supplierDashboardPeriod === mode);
      });
      render();
    }
    const toggleHistory = event.target.closest("[data-toggle-payable-history]");
    if (toggleHistory) {
      const block = document.querySelector(`[data-payable-history="${toggleHistory.dataset.togglePayableHistory}"]`);
      if (block) block.classList.toggle("hidden");
    }
    const openServicesList = event.target.closest("[data-supplier-services]");
    if (openServicesList) openSupplierServicesList(openServicesList.dataset.supplierServices);
    const serviceRow = event.target.closest("[data-service-row]");
    if (serviceRow && !event.target.matches(".supplier-service-row-check")) {
      const checkbox = serviceRow.querySelector(".supplier-service-row-check");
      checkbox.checked = !checkbox.checked;
      updateSupplierServicesSelectionUI();
    }
    const addServiceFromList = event.target.closest("#supplierServicesAddButton");
    if (addServiceFromList) openSupplierService(null, servicesDialogSupplierId);
    const editSelectedService = event.target.closest("#supplierServicesEditSelected");
    if (editSelectedService && editSelectedService.dataset.editSelectedId) {
      openSupplierService(supplierServiceById(editSelectedService.dataset.editSelectedId));
    }
    const deleteSelectedServices = event.target.closest("#supplierServicesDeleteSelected");
    if (deleteSelectedServices) {
      await deleteSupplierServices([...document.querySelectorAll(".supplier-service-row-check:checked")].map((field) => field.value));
    }
    const close = event.target.closest("[data-close-supplier-dialog]"); if (close) close.closest("dialog")?.close();
    const closeRequestShare = event.target.closest("[data-close-supplier-request-share]");
    if (closeRequestShare) closeSupplierRequestShare();
    const shareNewEntries = event.target.closest("[data-share-new-supplier-entries]");
    if (shareNewEntries) {
      try {
        const shareSupplierId = shareNewEntries.dataset.shareNewSupplierEntries;
        await shareSupplierRequests(
          shareSupplierId,
          [...document.querySelectorAll(`[data-supplier-share-entry="${shareSupplierId}"]:checked`)].map((field) => field.value),
          Boolean(document.querySelector(`[data-supplier-share-greeting="${shareSupplierId}"]`)?.checked)
        );
        // Fecha quando todos os fornecedores ja foram enviados; para compartilhar de novo
        // existe o botao nos Detalhes do lancamento (cliente e fornecedor).
        shareNewEntries.textContent = "Compartilhado";
        shareNewEntries.disabled = true;
        const pending = byId("supplierRequestShareList").querySelector("[data-share-new-supplier-entries]:not(:disabled)");
        if (pending) pending.focus();
        else closeSupplierRequestShare();
      } catch (error) {
        if (error?.name !== "AbortError") showAppAlert("Não foi possível abrir o compartilhamento do WhatsApp.", { type: "error" });
      }
    }
    const currentWeekButton = event.target.closest("[data-supplier-current-week]");
    if (currentWeekButton) {
      const week = currentOperationalWeek();
      byId("supplierEntryStart").value = week.startDate;
      byId("supplierEntryEnd").value = week.endDate;
      render();
    }
    const copySupplierAccess = event.target.closest("[data-copy-supplier-access]");
    if (copySupplierAccess) {
      const fieldId = { link: "supplierAccessLink", identifier: "supplierAccessIdentifier", password: "supplierAccessPassword" }[copySupplierAccess.dataset.copySupplierAccess];
      const label = { link: "Link", identifier: "Identificador", password: "Senha" }[copySupplierAccess.dataset.copySupplierAccess];
      const field = byId(fieldId);
      if (field) await copyText(field.textContent, label);
    }
    const copySupplierLink = event.target.closest("[data-copy-supplier-link]");
    if (copySupplierLink) await copyText(copySupplierLink.dataset.copySupplierLink, "Link");
    const copySupplierLinkIdentifier = event.target.closest("[data-copy-supplier-link-identifier]");
    if (copySupplierLinkIdentifier) await copyText(copySupplierLinkIdentifier.dataset.copySupplierLinkIdentifier, "Identificador");
    const copySupplierLinkPassword = event.target.closest("[data-copy-supplier-link-password]");
    if (copySupplierLinkPassword) await copyText(copySupplierLinkPassword.dataset.copySupplierLinkPassword, "Senha");
    const deleteSupplierLink = event.target.closest("[data-delete-supplier-link]");
    if (deleteSupplierLink) {
      if (await showAppConfirm("Excluir este link? O acesso e a senha deixam de funcionar imediatamente.")) {
        deleteSupplierLink.disabled = true;
        try {
          const session = await window.supabaseClient.auth.getSession();
          const accessToken = session.data.session?.access_token;
          if (!accessToken) throw new Error("Sua sessão administrativa expirou.");
          const response = await fetch("/.netlify/functions/admin-supplier-links", {
            method: "DELETE",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
            body: JSON.stringify({ id: deleteSupplierLink.dataset.deleteSupplierLink })
          });
          const result = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(result.error || "Não foi possível excluir o link.");
          showAppAlert("Link excluído.", { type: "success" });
          renderSupplierLinksPanel();
        } catch (error) {
          console.error(error);
          showAppAlert(error.message, { type: "error" });
          deleteSupplierLink.disabled = false;
        }
      }
    }
    const accessTabButton = event.target.closest("[data-supplier-access-tab]");
    if (accessTabButton) showSupplierAccessTab(accessTabButton.dataset.supplierAccessTab);
    const refreshSupplierLinksButton = event.target.closest("[data-refresh-supplier-links]");
    if (refreshSupplierLinksButton) renderSupplierLinksPanel();
    const copyPayablePortal = event.target.closest("[data-copy-payable-portal]");
    if (copyPayablePortal) await copyText(copyPayablePortal.dataset.copyPayablePortal, "Link do fornecedor");
    const copySupplierPix = event.target.closest("[data-copy-supplier-pix]");
    if (copySupplierPix) await copyText(copySupplierPix.dataset.copySupplierPix, "Chave PIX");
    const whatsappSupplierAccess = event.target.closest("[data-whatsapp-supplier-access]");
    if (whatsappSupplierAccess && generatedSupplierAccessText) {
      shareSupplierAccessViaWhatsApp(generatedSupplierAccessText);
    }
    const addClientSupplierServiceButton = event.target.closest("#addSupplierServiceButton");
    if (addClientSupplierServiceButton) addClientSupplierService();
    const removeClientSupplierServiceButton = event.target.closest("[data-remove-client-supplier-service]");
    if (removeClientSupplierServiceButton) {
      const removeIndex = Number(removeClientSupplierServiceButton.dataset.removeClientSupplierService);
      const target = clientSupplierServiceValues[removeIndex];
      if (!target?.id || await showAppConfirm("Remover este serviço de fornecedor já salvo? Ele será excluído ao salvar o lançamento.")) {
        clientSupplierServiceValues.splice(removeIndex, 1);
        if (!clientSupplierServiceValues.length) {
          byId("serviceForm").elements.hasSupplierService.checked = false;
          toggleClientSupplierServiceSection(true);
        }
        renderClientSupplierServices();
      }
    }
    const editSupplier = event.target.closest("[data-edit-supplier]"); if (editSupplier) openSupplier(supplierById(editSupplier.dataset.editSupplier));
    const viewSupplierEntry = event.target.closest("[data-view-supplier-entry]");
    if (viewSupplierEntry) openSupplierEntryQuickView(viewSupplierEntry.dataset.viewSupplierEntry);
    const editEntry = event.target.closest("[data-edit-supplier-entry]"); if (editEntry) openSupplierEntry(state.supplierEntries.find((item) => item.id === editEntry.dataset.editSupplierEntry));
    const entryStatus = event.target.closest("[data-supplier-entry-status]");
    if (entryStatus) {
      const entry = state.supplierEntries.find((item) => item.id === entryStatus.dataset.entryId);
      if (entry?.payableId) showAppAlert("Este serviço já está em uma conta a pagar e não pode ter o status alterado.", { type: "warning" });
      else if (entry && entry.status !== "Cancelado") {
        const nextStatus = entryStatus.dataset.supplierEntryStatus;
        const changedAt = new Date().toISOString();
        entry.status = nextStatus;
        if (["Feito", "Entregue"].includes(nextStatus)) entry.doneAt ||= changedAt;
        if (nextStatus === "Entregue") entry.deliveredAt = changedAt;
        else entry.deliveredAt = null;
        if (nextStatus === "A fazer") entry.doneAt = null;
        entry.lastChangedBy = "Administrador";
        entry.updatedAt = changedAt;
        saveState();
      }
    }
    const cancelEntry = event.target.closest("[data-cancel-supplier-entry]");
    if (cancelEntry) {
      const entry = state.supplierEntries.find((item) => item.id === cancelEntry.dataset.cancelSupplierEntry);
      if (entry?.payableId) showAppAlert("Este serviço já está em uma conta a pagar e não pode ser cancelado.", { type: "warning" });
      else if (entry) {
        // "Cancelar servico do fornecedor" em React (src/adminDialogs): ligado por padrao para todos
        // desde 2026-12-22; ?newCancelarFornecedor=0 volta ao dialogo antigo naquele aparelho.
        if (localStorage.getItem("gestor-servicos-react-cancelar-fornecedor") !== "0" && typeof window.openReactSupplierCancel === "function") {
          window.openReactSupplierCancel(entry);
        } else {
          const form = byId("supplierCancelForm");
          form.reset();
          form.elements.entryId.value = entry.id;
          byId("supplierCancelDescription").textContent = supplierCancelDescription(entry);
          byId("supplierCancelDialog").showModal();
          setTimeout(() => form.elements.reason.focus(), 0);
        }
      }
    }
    const deleteSupplier = event.target.closest("[data-delete-supplier]");
    if (deleteSupplier && !state.supplierEntries.some((item) => item.supplierId === deleteSupplier.dataset.deleteSupplier) && await showAppConfirm("Excluir este fornecedor?")) { state.suppliers = state.suppliers.filter((item) => item.id !== deleteSupplier.dataset.deleteSupplier); saveState(); showAppAlert("Fornecedor excluído com sucesso.", { type: "success" }); }
    else if (deleteSupplier && state.supplierEntries.some((item) => item.supplierId === deleteSupplier.dataset.deleteSupplier)) showAppAlert("Este fornecedor possui movimentações e não pode ser excluído.", { type: "warning" });
    const deleteEntry = event.target.closest("[data-delete-supplier-entry]");
    if (deleteEntry && await showAppConfirm("Excluir este lançamento?")) { state.supplierEntries = state.supplierEntries.filter((item) => item.id !== deleteEntry.dataset.deleteSupplierEntry); saveState(); showAppAlert("Lançamento do fornecedor excluído com sucesso.", { type: "success" }); }
    const pay = event.target.closest("[data-pay-supplier]");
    if (pay) {
      const payable = state.supplierPayables.find((item) => item.id === pay.dataset.paySupplier);
      // "Dar baixa no fornecedor" em React (src/adminDialogs): ligado por padrao para todos desde
      // 2026-12-22; ?newPagamentoFornecedor=0 volta ao dialogo antigo naquele aparelho.
      if (localStorage.getItem("gestor-servicos-react-pagamento-fornecedor") !== "0" && typeof window.openReactSupplierPayment === "function") {
        window.openReactSupplierPayment(payable, pay.dataset.mode || "partial");
      } else {
        const form = byId("supplierPaymentForm"); form.reset(); form.elements.payableId.value = payable.id; form.elements.supplierId.value = payable.supplierId; form.elements.date.value = today();
        const prefill = supplierBaixaPrefill(payable, pay.dataset.mode);
        form.elements.amount.value = prefill.amount;
        if ([...form.elements.method.options].some((option) => option.value === prefill.method)) form.elements.method.value = prefill.method;
        if (prefill.note) form.elements.note.value = prefill.note;
        supplierPaymentWizard.activate(window.matchMedia("(max-width: 1024px)").matches);
        byId("supplierPaymentDialog").showModal();
      }
    }
    const report = event.target.closest("[data-supplier-report]"); if (report) openSupplierReport(state.supplierPayables.find((item) => item.id === report.dataset.supplierReport));
    const share = event.target.closest("[data-supplier-share]"); if (share) await shareReport(state.supplierPayables.find((item) => item.id === share.dataset.supplierShare));
    const downloadOpenReport = event.target.closest("[data-download-supplier-report]");
    if (downloadOpenReport) downloadReport(state.supplierPayables.find((item) => item.id === activeSupplierReportId));
    const shareOpenReport = event.target.closest("[data-share-open-supplier-report]");
    if (shareOpenReport) await shareReport(state.supplierPayables.find((item) => item.id === activeSupplierReportId));
    const cancelPayable = event.target.closest("[data-cancel-supplier-payable]");
    if (cancelPayable && await showAppConfirm("Cancelar esta conta e liberar os lançamentos para outro fechamento?")) {
      const payable = state.supplierPayables.find((item) => item.id === cancelPayable.dataset.cancelSupplierPayable);
      payable.status = "Cancelada";
      state.supplierEntries.forEach((item) => { if (item.payableId === payable.id) item.payableId = null; });
      saveState();
      showAppAlert("Conta do fornecedor cancelada com sucesso.", { type: "success" });
    }
    const deletePayment = event.target.closest("[data-delete-supplier-payment]");
    if (deletePayment && deletePayment.dataset.deleteSupplierPayment) {
      await deleteSupplierPaymentRecord(deletePayment.dataset.deleteSupplierPayment, { onCommitted: () => byId("supplierPaymentDetailDialog")?.close() });
    }
    const supplierPaymentRow = event.target.closest("tr[data-supplier-payment-row]");
    if (supplierPaymentRow) {
      const rowId = supplierPaymentRow.dataset.supplierPaymentRow;
      selectedSupplierPaymentId = selectedSupplierPaymentId === rowId ? null : rowId;
      updateSupplierPaymentSelectionUI();
    }
    const supplierPaymentDetailsButton = event.target.closest("#supplierPaymentDetailsButton");
    if (supplierPaymentDetailsButton && selectedSupplierPaymentId) {
      const payment = state.supplierPayments.find((item) => item.id === selectedSupplierPaymentId);
      if (payment) openSupplierPaymentDetail(payment);
    }
    const supplierPaymentDetailEditButton = event.target.closest("#supplierPaymentDetailEditButton");
    if (supplierPaymentDetailEditButton) {
      const payment = state.supplierPayments.find((item) => item.id === selectedSupplierPaymentId);
      byId("supplierPaymentDetailDialog").close();
      if (payment) openSupplierAdvancePaymentForm(payment);
    }
  });

  ["supplierDashboardStart", "supplierDashboardEnd", "supplierEntryStatusFilter", "supplierEntryStart", "supplierEntryEnd", "supplierEntrySearch", "supplierSearch", "supplierPayableStatusFilter", "supplierPayableStartFilter", "supplierPayableEndFilter", "supplierPayableSearch", "supplierPaymentStartFilter", "supplierPaymentEndFilter", "supplierPaymentSearch", "supplierOnlineStart", "supplierOnlineEnd"].forEach((id) => {
    byId(id).addEventListener(id.includes("Search") ? "input" : "change", render);
  });
  [
    ["supplierDashboardFilterSearch", "supplierDashboardFilter", syncSupplierFilterField],
    ["supplierEntrySupplierFilterSearch", "supplierEntrySupplierFilter", syncSupplierFilterField],
    ["supplierEntryClientFilterSearch", "supplierEntryClientFilter", syncClientFilterField],
    ["supplierPayableSupplierFilterSearch", "supplierPayableSupplierFilter", syncSupplierFilterField],
    ["supplierPaymentSupplierFilterSearch", "supplierPaymentSupplierFilter", syncSupplierFilterField],
    ["supplierOnlineFilterSearch", "supplierOnlineFilter", syncSupplierFilterField],
    ["supplierOnlineClientFilterSearch", "supplierOnlineClientFilter", syncClientFilterField]
  ].forEach(([searchId, hiddenId, syncFn]) => {
    byId(searchId).addEventListener("input", () => {
      syncFn(searchId, hiddenId);
      render();
    });
  });

  const week = currentOperationalWeek();
  byId("supplierDashboardStart").value = week.startDate;
  byId("supplierDashboardEnd").value = week.endDate;
  byId("supplierEntryStart").value = week.startDate;
  byId("supplierEntryEnd").value = week.endDate;
  async function removeClientSupplierServiceById(supplierServiceId) {
    const index = clientSupplierServiceValues.findIndex((item) => item.supplierServiceId === supplierServiceId);
    if (index < 0) return;
    const target = clientSupplierServiceValues[index];
    if (target.id && !(await showAppConfirm("Remover este serviço de fornecedor já salvo? Ele será excluído ao salvar o lançamento."))) return;
    clientSupplierServiceValues.splice(index, 1);
    if (!clientSupplierServiceValues.length) {
      byId("serviceForm").elements.hasSupplierService.checked = false;
      toggleClientSupplierServiceSection(true);
    }
    renderClientSupplierServices();
  }

  function pickerSuppliers() {
    const counts = {};
    (state.supplierEntries || []).forEach((entry) => {
      counts[entry.supplierId] = (counts[entry.supplierId] || 0) + 1;
    });
    return [...state.suppliers]
      .sort((a, b) => (counts[b.id] || 0) - (counts[a.id] || 0))
      .map((item) => ({ id: item.id, label: supplierOptionLabel(item) }));
  }

  function pickerServicesForSupplier(supplierId) {
    const counts = {};
    (state.supplierEntries || []).forEach((entry) => {
      if (entry.supplierId === supplierId) counts[entry.supplierServiceId] = (counts[entry.supplierServiceId] || 0) + 1;
    });
    return state.supplierServices
      .filter((item) => item.supplierId === supplierId)
      .sort((a, b) => (counts[b.id] || 0) - (counts[a.id] || 0))
      .map((item) => ({ id: item.id, label: supplierServiceOptionLabel(item) }));
  }

  window.supplierModule = {
    supplierReportViewData,
    supplierPaymentDetailData,
    deleteSupplierPaymentRecord,
    openSupplierAdvancePaymentForm,
    generateSupplierAccess,
    shareSupplierAccessViaWhatsApp,
    render,
    resetClientEntryOptions,
    clientEntrySelection,
    createForClientEntries,
    offerSupplierRequestShare,
    shareSupplierRequests,
    addClientSupplierService,
    syncClientEntryServiceSelection,
    resolveSupplierSearchOnEnter,
    resolveClientSupplierServiceSearchOnEnter,
    hasClientSupplierServices,
    currentClientSupplierServiceSelections,
    applyCatalogSupplierLinks,
    pickerSuppliers,
    pickerServicesForSupplier,
    removeClientSupplierServiceById,
    // Para o React (src/adminDialogs): gravacao e as mesmas buscas/rotulos do dialogo antigo.
    saveSupplierEntry,
    cancelSupplierEntry,
    supplierCancelDescription,
    saveSupplierPayableBaixa,
    saveSupplierAdvancePayment,
    supplierBaixaPrefill,
    supplierPaymentHintFor,
    generateSupplierPayable,
    saveSupplier,
    saveSupplierService,
    defaultSupplier,
    supplierOptionLabel,
    supplierServiceOptionLabel,
    supplierServiceById,
    deleteSupplierServices,
    openSupplierService,
    findSupplierByText: (value) => itemByExactLabel(state.suppliers, value, supplierOptionLabel) || uniqueSupplierMatch(value) || null,
    findSupplierServiceByText: (supplierId, value) => clientSupplierServiceMatch(supplierId, value) || null,
    payableStatus,
    payableOpen,
    payablePaid,
    supplierPreferencesOf,
    supplierPaymentAllocationState,
    supplierPaymentAllocationLabel,
    openSupplierPaymentDetail,
    supplierEntryStatusDates,
    clientName,
    supplierById,
    originCancelledNote,
    openSupplierEntryQuickView,
    supplierEntryBulkStatusEligible,
    applySupplierEntryStatus,
    SUPPLIER_ENTRY_STATUS_NEXT_TARGETS,
    SUPPLIER_ENTRY_BULK_STATUS_LABELS,
    SUPPLIER_ENTRY_SIMPLE_STATUS_INITIALS
  };
  resetClientEntryOptions();
  byId("supplierRequestShareList").addEventListener("change", (event) => {
    const card = event.target.closest(".supplier-request-share-card");
    if (!card) return;
    const groupField = event.target.closest("[data-supplier-share-group]");
    if (groupField) {
      card.querySelectorAll(`[data-supplier-share-entry][data-group-index="${groupField.dataset.groupIndex}"]`)
        .forEach((field) => { field.checked = groupField.checked; });
    }
    syncSupplierShareGroups(card);
  });
  byId("supplierRequestShareDialog").addEventListener("keydown", (event) => {
    // Botao focado ja responde ao Enter sozinho; nas caixas de marcar, Enter compartilha.
    if (event.key !== "Enter" || event.target.tagName === "BUTTON") return;
    event.preventDefault();
    const card = event.target.closest(".supplier-request-share-card");
    const button = card?.querySelector("[data-share-new-supplier-entries]")
      || byId("supplierRequestShareList").querySelector("[data-share-new-supplier-entries]:not(:disabled)");
    if (button && !button.disabled) button.click();
  });
  byId("supplierRequestShareDialog").addEventListener("cancel", (event) => {
    event.preventDefault();
    closeSupplierRequestShare();
  });
  byId("supplierEntryDisplayToggle").addEventListener("click", () => {
    supplierEntryDisplayMode = supplierEntryDisplayMode === "simple" ? "full" : "simple";
    localStorage.setItem(SUPPLIER_ENTRY_DISPLAY_KEY, supplierEntryDisplayMode);
    renderEntries();
  });
  byId("supplierEntrySelectionToggle").addEventListener("click", () => {
    supplierEntrySelectionMode = !supplierEntrySelectionMode;
    if (!supplierEntrySelectionMode) selectedSupplierEntryIds.clear();
    renderEntries();
  });
  byId("supplierEntryList").addEventListener("change", (event) => {
    const checkbox = event.target.closest("[data-select-supplier-entry]");
    if (checkbox) {
      if (checkbox.checked) selectedSupplierEntryIds.add(checkbox.dataset.selectSupplierEntry);
      else selectedSupplierEntryIds.delete(checkbox.dataset.selectSupplierEntry);
      renderSupplierEntryBulkActionsBar();
      return;
    }
    const selectAll = event.target.closest("[data-select-all-supplier-entries]");
    if (selectAll) {
      byId("supplierEntryList").querySelectorAll("[data-select-supplier-entry]").forEach((el) => {
        el.checked = selectAll.checked;
        if (selectAll.checked) selectedSupplierEntryIds.add(el.dataset.selectSupplierEntry);
        else selectedSupplierEntryIds.delete(el.dataset.selectSupplierEntry);
      });
      renderSupplierEntryBulkActionsBar();
    }
  });
  byId("supplierEntryBulkActions").addEventListener("click", async (event) => {
    if (event.target.closest("[data-bulk-supplier-entry-clear]")) {
      selectedSupplierEntryIds.clear();
      renderEntries();
      return;
    }
    const statusButton = event.target.closest("[data-bulk-supplier-entry-status]");
    if (!statusButton) return;
    const targetStatus = statusButton.dataset.bulkSupplierEntryStatus;
    const selectedEntries = [...selectedSupplierEntryIds].map((id) => state.supplierEntries.find((item) => item.id === id)).filter(Boolean);
    const eligible = selectedEntries.filter((entry) => supplierEntryBulkStatusEligible(entry, targetStatus));
    if (!eligible.length) return;
    const confirmed = await showAppConfirm(`Aplicar "${targetStatus}" a ${eligible.length} lançamento(s) selecionado(s)?`);
    if (!confirmed) return;
    const changedAt = new Date().toISOString();
    eligible.forEach((entry) => applySupplierEntryStatus(entry, targetStatus, changedAt));
    const skipped = selectedEntries.length - eligible.length;
    selectedSupplierEntryIds.clear();
    saveState();
    showAppAlert(`${eligible.length} lançamento(s) atualizado(s).${skipped ? ` ${skipped} ignorado(s) por status incompatível ou já em conta a pagar.` : ""}`, { type: "success" });
  });
  byId("supplierEntryQuickViewShareButton").addEventListener("click", (event) => {
    const entry = state.supplierEntries.find((item) => item.id === event.currentTarget.dataset.entryId);
    if (!entry) return;
    byId("supplierEntryQuickViewDialog").close();
    offerSupplierRequestShare([entry]);
  });
  byId("supplierEntryQuickViewDialog").addEventListener("click", (event) => {
    if (event.target.closest("[data-edit-supplier-entry], [data-cancel-supplier-entry], [data-delete-supplier-entry], [data-supplier-entry-status]")) {
      byId("supplierEntryQuickViewDialog").close();
    }
  });
  render();
})();
