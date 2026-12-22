(function () {
  const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
  const date = (value) => value?.split("-").reverse().join("/") || "";
  const escape = (value) => String(value || "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  })[char]);
  const normalized = (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const accessCode = new URLSearchParams(location.search).get("acesso") || sessionStorage.getItem("supplier-access");
  if (accessCode) {
    sessionStorage.setItem("supplier-access", accessCode);
    history.replaceState({}, "", "/fornecedor.html");
  }
  const SUPPLIER_CHOICE_KEY = "supplier-access-choice";
  const SUPPLIER_IDENTIFIER_KEY = "supplier-access-identifier";
  const SUPPLIER_PASSWORD_KEY = "supplier-access-password";
  const ENTRY_DISPLAY_KEY = "supplier-portal-entry-display";
  // O portal em React (react/fornecedor.js) e o padrao desde 2026-12-22; este arquivo
  // virou reserva. Com o React ligado, os listeners/bootstrap abaixo NAO rodam (senao
  // fariam fetch real por baixo do painel React) - ficam em window.startFornecedorVanilla,
  // que o script no fim do fornecedor.html chama se o pacote React nao carregar.
  // Desligar o React num aparelho: abrir o link com ?newFornecedor=0.
  const fornecedorReactActive = localStorage.getItem("gestor-servicos-react-fornecedor") !== "0";
  const SIMPLE_STATUS_INITIALS = { "A fazer": "AF", "Feito": "F", "Cancelado": "C" };
  let data;
  let search = "";
  let refreshInProgress = false;
  let pendingRestrictedData = null;
  let supplierWeekOffset = 0;
  let entryDisplayMode = localStorage.getItem(ENTRY_DISPLAY_KEY) === "simple" ? "simple" : "full";

  const amountText = (value) => data?.includeFinancial === false ? "Valor sob consulta" : money.format(Number(value || 0));

  const APP_ALERT_KIND = {
    success: { title: "Sucesso" },
    error: { title: "Erro" },
    warning: { title: "Atenção" },
    info: { title: "Aviso" }
  };

  function showAppAlert(message, opts = {}) {
    return new Promise((resolve) => {
      const toast = document.getElementById("appAlertDialog");
      if (!toast) { window.alert(message); resolve(); return; }
      const type = APP_ALERT_KIND[opts.type] ? opts.type : "success";
      const kind = APP_ALERT_KIND[type];
      clearTimeout(showAppAlert.hideTimer);
      clearTimeout(showAppAlert.doneTimer);
      toast.classList.remove("app-alert-success", "app-alert-error", "app-alert-warning", "app-alert-info");
      toast.classList.add(`app-alert-${type}`);
      document.getElementById("appAlertTitle").textContent = opts.title || kind.title;
      document.getElementById("appAlertMessage").textContent = message;
      toast.classList.remove("hidden");
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(showAppAlert.hideTimer);
        clearTimeout(showAppAlert.doneTimer);
        toast.removeEventListener("click", finish);
        toast.classList.remove("visible");
        showAppAlert.doneTimer = setTimeout(() => toast.classList.add("hidden"), 250);
        resolve();
      };
      toast.addEventListener("click", finish);
      requestAnimationFrame(() => toast.classList.add("visible"));
      const duration = Math.min(8000, Math.max(2200, 2200 + String(message || "").length * 35));
      showAppAlert.hideTimer = setTimeout(finish, duration);
    });
  }

  function showAppConfirm(message, opts = {}) {
    return new Promise((resolve) => {
      const dialog = document.getElementById("appConfirmDialog");
      if (!dialog) { resolve(window.confirm(message)); return; }
      document.getElementById("appConfirmTitle").textContent = opts.title || "Confirmar ação";
      document.getElementById("appConfirmMessage").textContent = message;
      const okBtn = document.getElementById("appConfirmOkBtn");
      const cancelBtn = document.getElementById("appConfirmCancelBtn");
      okBtn.textContent = opts.confirmText || "Confirmar";
      cancelBtn.textContent = opts.cancelText || "Cancelar";
      okBtn.className = opts.danger ? "danger-button" : "primary";
      let done = false;
      const finish = (result) => {
        if (done) return;
        done = true;
        okBtn.removeEventListener("click", onOk);
        cancelBtn.removeEventListener("click", onCancel);
        dialog.removeEventListener("close", onClose);
        dialog.removeEventListener("click", onBackdropClick);
        if (dialog.open) dialog.close();
        resolve(result);
      };
      const onOk = () => finish(true);
      const onCancel = () => finish(false);
      const onClose = () => finish(false);
      const onBackdropClick = (event) => { if (event.target === dialog) finish(false); };
      okBtn.addEventListener("click", onOk);
      cancelBtn.addEventListener("click", onCancel);
      dialog.addEventListener("close", onClose);
      dialog.addEventListener("click", onBackdropClick);
      dialog.showModal();
    });
  }

  function todayForPeriod() {
    const today = new Date().toISOString().slice(0, 10);
    if (today < data.period.startDate) return data.period.startDate;
    if (today > data.period.endDate) return data.period.endDate;
    return today;
  }

  async function request(body) {
    const response = await fetch("/.netlify/functions/supplier-portal-save", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, accessCode })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Não foi possível concluir esta ação.");
    return result;
  }

  function storedSupplierCredentials() {
    return {
      identifier: sessionStorage.getItem(SUPPLIER_IDENTIFIER_KEY) || undefined,
      password: sessionStorage.getItem(SUPPLIER_PASSWORD_KEY) || undefined
    };
  }

  async function requestPortalData(credentials = {}) {
    const response = await fetch("/.netlify/functions/supplier-portal-data", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accessCode, weekOffset: supplierWeekOffset, ...credentials })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Não foi possível abrir este acesso.");
    return result;
  }

  function showAccessChoice() {
    document.getElementById("message").classList.add("hidden");
    document.getElementById("content").classList.add("hidden");
    document.getElementById("accessChoice").classList.remove("hidden");
    document.getElementById("accessButtons").classList.remove("hidden");
    document.getElementById("accessPasswordForm").classList.add("hidden");
  }

  function enterRestricted() {
    if (!pendingRestrictedData) return;
    sessionStorage.setItem(SUPPLIER_CHOICE_KEY, "restricted");
    document.getElementById("accessChoice").classList.add("hidden");
    data = pendingRestrictedData;
    pendingRestrictedData = null;
    render();
  }

  async function enterFullAccess(credentials) {
    const result = await requestPortalData({ identifier: credentials.identifier, password: credentials.password });
    if (result.tier === "restricted") throw new Error("Identificador ou senha inválidos.");
    sessionStorage.setItem(SUPPLIER_IDENTIFIER_KEY, credentials.identifier);
    sessionStorage.setItem(SUPPLIER_PASSWORD_KEY, credentials.password);
    sessionStorage.setItem(SUPPLIER_CHOICE_KEY, "full");
    document.getElementById("accessChoice").classList.add("hidden");
    pendingRestrictedData = null;
    data = result;
    render();
  }

  async function load() {
    const storedChoice = sessionStorage.getItem(SUPPLIER_CHOICE_KEY);
    // Na primeira visita (sem escolha guardada) nao aplica a senha guardada ainda,
    // para sempre perguntar "Entrar sem senha / Entrar com senha" antes de liberar o acesso completo.
    const result = await requestPortalData(storedChoice === "full" ? storedSupplierCredentials() : {});
    if (result.linkMode === "gated" && !storedChoice) {
      pendingRestrictedData = result;
      showAccessChoice();
      return;
    }
    if (result.linkMode === "gated") sessionStorage.setItem(SUPPLIER_CHOICE_KEY, result.tier);
    document.getElementById("accessChoice").classList.add("hidden");
    data = result;
    render();
  }

  async function refresh() {
    if (refreshInProgress) return;
    // Mesmo motivo do acompanhamento.js: nao atualiza sozinho com o formulario
    // de senha aberto, senao o refresh reseta a tela de escolha no meio da digitacao.
    if (!document.getElementById("accessPasswordForm").classList.contains("hidden")) return;
    refreshInProgress = true;
    const button = document.getElementById("refreshData");
    button.disabled = true;
    button.textContent = "Atualizando...";
    try {
      await load();
    } catch (error) {
      showAppAlert(error.message || "Não foi possível atualizar os dados.", { type: "error" });
    } finally {
      refreshInProgress = false;
      button.disabled = false;
      button.textContent = "Atualizar";
    }
  }

  async function navigateSupplierWeek(delta) {
    if (refreshInProgress) return;
    supplierWeekOffset += delta;
    refreshInProgress = true;
    try {
      await load();
    } catch (error) {
      supplierWeekOffset -= delta;
      showAppAlert(error.message || "Não foi possível trocar de semana.", { type: "error" });
    } finally {
      refreshInProgress = false;
    }
  }

  function entryMarkup(item) {
    const permissions = data.permissions;
    const canEdit = permissions.canEdit && item.status !== "Cancelado";
    const canMarkDone = permissions.canMarkDone && item.status === "A fazer";
    const canCancel = permissions.canCancel && item.status !== "Cancelado";
    const linkedNote = /^vinculado a\b/i.test(String(item.notes || "").trim());
    const showNote = item.notes && (!linkedNote || permissions.showLinkedNotes);
    return `<article class="entry ${item.status === "Feito" ? "done" : ""} ${item.status === "Cancelado" ? "cancelled" : ""}">
      <time>${date(item.service_date)}</time>
      <div>
        <h3>${escape(item.service_name)}</h3>
        <span class="entry-reference">${escape(item.reference || "Sem referência")}</span>
        ${showNote ? `<span class="meta entry-note">${escape(item.notes)}</span>` : ""}
        ${item.cancellation_reason ? `<span class="meta entry-note"><strong>Motivo:</strong> ${escape(item.cancellation_reason)}</span>` : ""}
        ${item.last_changed_by === "Fornecedor" ? `<span class="changed-label">Alterado pelo fornecedor</span>` : ""}
      </div>
      <div class="entry-value"><strong>${amountText(item.amount)}</strong><span class="status ${normalized(item.status).replace(/\s/g, "-")}">${escape(item.status)}</span></div>
      <div class="entry-actions">
        ${canMarkDone ? `<button class="success" data-mark-done="${item.id}">Marcar como feito</button>` : ""}
        ${canEdit ? `<button data-edit="${item.id}">Editar</button>` : ""}
        ${canCancel ? `<button class="danger" data-cancel="${item.id}">Cancelar</button>` : ""}
      </div>
    </article>`;
  }

  function entrySimpleRowMarkup(item) {
    const statusInitial = SIMPLE_STATUS_INITIALS[item.status] || item.status;
    return `<tr data-quick-view="${item.id}">
      <td>${date(item.service_date)}</td>
      <td><strong>${escape(item.reference || "Sem referência")}</strong></td>
      <td class="supplier-simple-truncate">${escape(item.service_name)}</td>
      <td><span class="status ${normalized(item.status).replace(/\s/g, "-")}">${escape(statusInitial)}</span></td>
      <td class="supplier-simple-amount">${amountText(item.amount)}</td>
    </tr>`;
  }

  function updateEntryDisplayToggleButton() {
    const button = document.getElementById("entryDisplayToggle");
    if (!button) return;
    const isSimple = entryDisplayMode === "simple";
    button.textContent = isSimple ? "Exibir completo" : "Exibir simples";
    button.classList.toggle("active", isSimple);
    button.setAttribute("aria-pressed", String(isSimple));
  }

  function renderEntryList(filtered) {
    if (!filtered.length) return `<div class="empty">Nenhum serviço encontrado.</div>`;
    if (entryDisplayMode !== "simple") return filtered.map(entryMarkup).join("");
    return `<div class="supplier-simple-wrap"><table class="supplier-simple-table">
      <thead><tr><th>Data</th><th>Referência</th><th>Serviço</th><th>Status</th><th>Valor</th></tr></thead>
      <tbody>${filtered.map(entrySimpleRowMarkup).join("")}</tbody>
    </table></div>`;
  }

  function openEntryQuickView(item) {
    document.getElementById("entryQuickViewBody").innerHTML = entryMarkup(item);
    document.getElementById("entryQuickViewDialog").showModal();
  }

  function renderCharts(active, cancelled) {
    const pending = active.filter((item) => item.status === "A fazer").length;
    const done = active.filter((item) => item.status === "Feito").length;
    const total = Math.max(1, pending + done + cancelled.length);
    const pendingEnd = pending / total * 100;
    const doneEnd = (pending + done) / total * 100;
    document.getElementById("statusChart").innerHTML = `
      <div class="donut" style="--pending:${pendingEnd}%;--done:${doneEnd}%"></div>
      <div class="chart-legend">
        <div><span style="--dot:var(--orange)">A fazer</span><strong>${pending}</strong></div>
        <div><span style="--dot:var(--green)">Feitos</span><strong>${done}</strong></div>
        <div><span style="--dot:var(--red)">Cancelados</span><strong>${cancelled.length}</strong></div>
      </div>`;

    const grouped = Object.values(active.reduce((result, item) => {
      result[item.service_name] ||= { name: item.service_name, count: 0 };
      result[item.service_name].count += 1;
      return result;
    }, {})).sort((a, b) => b.count - a.count).slice(0, 6);
    const max = Math.max(1, ...grouped.map((item) => item.count));
    document.getElementById("serviceChart").innerHTML = grouped.length ? grouped.map((item) => `
      <div class="bar-row"><span>${escape(item.name)}</span><div class="bar-track"><div class="bar-fill" style="width:${item.count / max * 100}%"></div></div><strong>${item.count}</strong></div>
    `).join("") : `<div class="empty">Sem dados para o gráfico.</div>`;
  }

  function renderSupplySummary(entries) {
    const grouped = Object.values(entries.filter((item) => item.status !== "Cancelado").reduce((result, item) => {
      result[item.service_name] ||= { name: item.service_name, count: 0, total: 0 };
      result[item.service_name].count += 1;
      result[item.service_name].total += Number(item.amount);
      return result;
    }, {})).sort((a, b) => b.total - a.total);
    const total = grouped.reduce((sum, item) => sum + item.total, 0);
    document.getElementById("supplyGrandTotal").textContent = amountText(total);
    document.getElementById("supplySummary").innerHTML = grouped.length ? grouped.map((item) => `
      <div class="supply-row"><strong>${escape(item.name)}</strong><span>${item.count} serviço(s)</span><strong>${amountText(item.total)}</strong></div>
    `).join("") : `<div class="empty">Nenhum fornecimento no período.</div>`;
  }

  function serviceOptionLabel(item) {
    if (!item) return "";
    const name = item.code ? `${item.code} - ${item.name}` : item.name;
    return `${name} · ${money.format(Number(item.default_cost))}`;
  }

  function serviceMatch(value) {
    const search = normalized(value).trim();
    if (!search) return null;
    const exact = data.services.find((item) =>
      normalized(serviceOptionLabel(item)) === search
      || normalized(item.name) === search
      || normalized(item.code) === search);
    if (exact) return exact;
    const partial = data.services.filter((item) => normalized(serviceOptionLabel(item)).includes(search));
    return partial.length === 1 ? partial[0] : null;
  }

  function syncServiceSelection() {
    const form = document.getElementById("entryForm");
    const previousServiceId = form.elements.serviceId.value;
    const service = serviceMatch(form.elements.serviceSearch.value);
    form.elements.serviceId.value = service?.id || "";
    if (service && form.elements.serviceId.value !== previousServiceId) {
      form.elements.amount.value = Number(service.default_cost).toFixed(2);
    }
    return service;
  }

  function paidForPayable(payableId) {
    return data.payments.filter((item) => item.payable_id === payableId)
      .reduce((sum, item) => sum + Number(item.amount), 0);
  }

  function openForPayable(payable) {
    return Math.max(0, Number(payable.total_due) - paidForPayable(payable.id));
  }

  function syncPixField() {
    const form = document.getElementById("paymentPreferenceForm");
    const pixField = form.querySelector("[data-pix-field]");
    const isPix = form.elements.method.value === "PIX";
    pixField.classList.toggle("hidden", !isPix);
    form.elements.pixKey.required = isPix;
  }

  function supplierPreferencesOf(payable) {
    return payable?.snapshot?.paymentPreferences
      || (payable?.snapshot?.paymentPreference ? [{ id: "legacy", ...payable.snapshot.paymentPreference }] : []);
  }

  function preferenceRowMarkup(preference, payableId) {
    const details = [
      preference.holder && `Titular: ${preference.holder}`,
      preference.pixKey && `PIX: ${preference.pixKey}`,
      preference.note
    ].filter(Boolean).join(" · ");
    return `<div class="preference-row">
      <div><strong>${escape(preference.method)} · ${money.format(Number(preference.amount || 0))}</strong>${details ? `<span>${escape(details)}</span>` : ""}</div>
      <span>${preference.updatedAt ? new Date(preference.updatedAt).toLocaleDateString("pt-BR") : ""}</span>
      <button class="danger" type="button" data-remove-preference="${escape(preference.id)}" data-remove-preference-payable="${escape(payableId)}">Remover</button>
    </div>`;
  }

  function renderPaymentPreference() {
    const panel = document.getElementById("paymentPreferencePanel");
    const payable = data.payables.find((item) => openForPayable(item) > 0.001) || data.payables[0];
    panel.classList.toggle("hidden", !payable);
    if (!payable) return;
    const preferences = supplierPreferencesOf(payable);
    const openAmount = openForPayable(payable);
    const requestedTotal = preferences.reduce((sum, item) => sum + Number(item.amount || 0), 0);
    const remaining = Math.max(0, openAmount - requestedTotal);
    document.getElementById("paymentPreferenceList").innerHTML = preferences
      .map((item) => preferenceRowMarkup(item, payable.id)).join("");
    const form = document.getElementById("paymentPreferenceForm");
    form.elements.payableId.value = payable.id;
    form.elements.method.value = "PIX";
    form.elements.pixKey.value = "";
    form.elements.holder.value = "";
    form.elements.amount.value = remaining > 0.001 ? remaining.toFixed(2) : "";
    form.elements.amount.max = remaining.toFixed(2);
    form.elements.note.value = "";
    form.querySelector('button[type="submit"]').disabled = remaining <= 0.001;
    document.getElementById("paymentPreferenceMessage").textContent = remaining > 0.001
      ? `Saldo ainda disponível para solicitação: ${money.format(remaining)}.`
      : preferences.length ? "Todo o saldo já foi distribuído entre as formas informadas." : "Esta conta já está quitada.";
    syncPixField();
  }

  function render() {
    const permissions = data.permissions || {};
    document.getElementById("message").classList.add("hidden");
    document.getElementById("content").classList.remove("hidden");
    updateEntryDisplayToggleButton();
    document.querySelector("h1").textContent = data.supplier.name;
    supplierWeekOffset = Number.isInteger(data.weekOffset) ? data.weekOffset : 0;
    const periodSuffix = supplierWeekOffset === 0 ? " · Semana atual" : "";
    document.getElementById("period").textContent = `${date(data.period.startDate)} a ${date(data.period.endDate)}${periodSuffix}`;
    document.getElementById("supplierPeriodPrev").disabled = data.canGoBack === false;
    document.getElementById("supplierPeriodNext").disabled = data.canGoForward === false;
    const permissionLabels = [
      data.includeFinancial === false ? "Acesso sem senha (sem financeiro)" : "Acesso completo",
      permissions.canEdit && "Lançamentos",
      permissions.canMarkDone && "Marcar feitos",
      permissions.canCancel && "Cancelamentos",
      permissions.showLinkedNotes && "Vínculos visíveis",
      permissions.showEntries ? "Lista detalhada" : "Somente resumo"
    ].filter(Boolean);
    document.getElementById("permissionSummary").innerHTML = permissionLabels.length
      ? permissionLabels.map((item) => `<span class="permission-pill">${item}</span>`).join("")
      : `<span class="permission-pill">Somente leitura</span>`;

    const active = data.entries.filter((item) => item.status !== "Cancelado");
    const done = active.filter((item) => item.status === "Feito");
    const cancelled = data.entries.filter((item) => item.status === "Cancelado");
    const total = active.reduce((sum, item) => sum + Number(item.amount), 0);
    const paid = data.payments.reduce((sum, item) => sum + Number(item.amount), 0);
    document.getElementById("summary").innerHTML = `
      <article class="summary-total"><span>Serviços</span><strong>${active.length}</strong></article>
      <article class="summary-pending"><span>A fazer</span><strong>${active.filter((item) => item.status === "A fazer").length}</strong></article>
      <article class="summary-done"><span>Feitos</span><strong>${done.length}</strong></article>
      <article class="summary-cancelled"><span>Cancelados</span><strong>${cancelled.length}</strong></article>
      <article class="summary-paid"><span>Total lançado</span><strong>${amountText(total)}</strong></article>`;
    renderCharts(active, cancelled);

    document.getElementById("payablesSection").classList.toggle("hidden", !data.includeFinancial);
    document.getElementById("supplySummarySection").classList.toggle("hidden", !data.includeFinancial);
    if (!data.includeFinancial) document.getElementById("paymentPreferencePanel").classList.add("hidden");

    document.getElementById("openEntryEditor").classList.toggle("hidden", !permissions.canEdit);
    const form = document.getElementById("entryForm");
    document.getElementById("entryServiceOptions").innerHTML = data.services
      .map((item) => `<option value="${escape(serviceOptionLabel(item))}"></option>`)
      .join("");
    form.elements.date.min = data.period.startDate;
    form.elements.date.max = data.period.endDate;
    form.elements.status.closest("label").classList.toggle("hidden", !permissions.canMarkDone);
    if (!form.elements.entryId.value) form.elements.date.value = todayForPeriod();

    const statusOrder = { "A fazer": 0, "Feito": 1, "Cancelado": 2 };
    document.getElementById("supplierEntriesSection").classList.toggle("hidden", !permissions.showEntries);
    const filtered = data.entries.filter((item) =>
      normalized([item.reference, item.service_name].join(" ")).includes(normalized(search))
    ).sort((a, b) => {
      const statusDifference = (statusOrder[a.status] ?? 3) - (statusOrder[b.status] ?? 3);
      if (statusDifference) return statusDifference;
      const dateDifference = String(b.service_date || "").localeCompare(String(a.service_date || ""));
      if (dateDifference) return dateDifference;
      return String(b.updated_at || "").localeCompare(String(a.updated_at || ""));
    });
    document.getElementById("entries").innerHTML = permissions.showEntries ? renderEntryList(filtered) : "";
    document.getElementById("payables").innerHTML = data.payables.length ? data.payables.map((item) => {
      const preferences = supplierPreferencesOf(item);
      const preferenceLabel = preferences.map((preference) => `${preference.method} · ${money.format(Number(preference.amount || 0))}`).join(" + ");
      return `<div class="payable payable-detail"><div><strong>${date(item.period_start)} a ${date(item.period_end)}</strong><span>${escape(openForPayable(item) <= 0.001 ? "Paga" : paidForPayable(item.id) > 0 ? "Parcial" : item.status)}</span>${preferences.length ? `<small>Forma informada: ${escape(preferenceLabel)}</small>` : ""}</div><span>Total<strong>${money.format(Number(item.total_due))}</strong></span><span>Pago<strong>${money.format(paidForPayable(item.id))}</strong></span><span>Saldo<strong>${money.format(openForPayable(item))}</strong></span></div>`;
    }).join("") : `<div class="empty">Nenhum fechamento no período.</div>`;
    renderSupplySummary(data.entries);
    renderPaymentPreference();
  }

  function resetForm() {
    const form = document.getElementById("entryForm");
    form.reset();
    form.elements.entryId.value = "";
    form.elements.date.value = todayForPeriod();
    document.getElementById("editorTitle").textContent = "Lançar serviço";
  }

  function closeEntryDialog() {
    document.getElementById("entryDialog").close();
    resetForm();
  }

  const ENTRY_WIZARD_STEP_COUNT = 7;
  let entryWizardStep = 1;

  function entryWizardShouldSkip(step) {
    if (step === 5) return !(data.permissions || {}).canMarkDone;
    return false;
  }

  function entryWizardFirstField(step) {
    const selector = {
      1: 'input[name="serviceSearch"]', 2: 'input[name="date"]', 3: 'input[name="reference"]',
      4: 'input[name="amount"]', 5: 'select[name="status"]', 6: 'input[name="notes"]'
    }[step];
    return selector ? document.querySelector(`#entryForm ${selector}`) : null;
  }

  function renderEntryWizardSummary() {
    const form = document.getElementById("entryForm");
    const target = document.getElementById("entryWizardSummary");
    if (!target) return;
    const rows = [
      ["Serviço", form.elements.serviceSearch.value || "-"],
      ["Data", date(form.elements.date.value)],
      ["Placa/referência", form.elements.reference.value || "-"],
      ["Valor", money.format(Number(form.elements.amount.value || 0))],
      (data.permissions || {}).canMarkDone ? ["Status", form.elements.status.value] : null,
      form.elements.notes.value ? ["Observações", form.elements.notes.value] : null
    ].filter(Boolean);
    target.innerHTML = rows
      .map(([label, value]) => `<div class="wizard-summary-row"><span>${escape(label)}</span><strong>${escape(value)}</strong></div>`)
      .join("");
  }

  function goToEntryStep(step) {
    const form = document.getElementById("entryForm");
    const direction = step >= entryWizardStep ? 1 : -1;
    let target = Math.min(Math.max(step, 1), ENTRY_WIZARD_STEP_COUNT);
    while (target > 1 && target < ENTRY_WIZARD_STEP_COUNT && entryWizardShouldSkip(target)) target += direction;
    entryWizardStep = Math.min(Math.max(target, 1), ENTRY_WIZARD_STEP_COUNT);
    form.querySelectorAll(".wizard-step").forEach((el) => {
      el.classList.toggle("hidden", Number(el.dataset.step) !== entryWizardStep);
    });
    document.getElementById("entryWizardProgressFill").style.width = `${(entryWizardStep / ENTRY_WIZARD_STEP_COUNT) * 100}%`;
    document.getElementById("entryWizardProgressLabel").textContent = `Passo ${entryWizardStep} de ${ENTRY_WIZARD_STEP_COUNT}`;
    const nav = document.getElementById("entryWizardNav");
    nav.querySelector("[data-wizard-back]").classList.toggle("hidden", entryWizardStep === 1);
    nav.querySelector("[data-wizard-next]").textContent = entryWizardStep === ENTRY_WIZARD_STEP_COUNT ? "Salvar" : "Continuar";
    if (entryWizardStep === ENTRY_WIZARD_STEP_COUNT) renderEntryWizardSummary();
    const focusable = entryWizardFirstField(entryWizardStep);
    setTimeout(() => {
      if (focusable) focusable.focus();
      else nav.querySelector("[data-wizard-next]")?.focus();
    }, 0);
  }

  function validateEntryStep(step) {
    const form = document.getElementById("entryForm");
    if (step === 1 && !syncServiceSelection()) {
      showAppAlert("Selecione um serviço válido da lista.", { type: "warning" });
      form.elements.serviceSearch.focus();
      return false;
    }
    if (step === 2 && !form.elements.date.value) {
      showAppAlert("Informe a data.", { type: "warning" });
      form.elements.date.focus();
      return false;
    }
    if (step === 4 && !form.elements.amount.value) {
      showAppAlert("Informe o valor.", { type: "warning" });
      form.elements.amount.focus();
      return false;
    }
    return true;
  }

  function activateEntryWizard(enabled) {
    const form = document.getElementById("entryForm");
    form.classList.toggle("wizard-mode", enabled);
    document.querySelectorAll("#entryDialog .wizard-only").forEach((el) => el.classList.toggle("hidden", !enabled));
    form.querySelectorAll(".wizard-hide-native").forEach((el) => el.classList.toggle("hidden", enabled));
    if (enabled) goToEntryStep(1);
    else {
      form.querySelectorAll(".wizard-step").forEach((el) => {
        el.classList.toggle("hidden", Number(el.dataset.step) === ENTRY_WIZARD_STEP_COUNT);
      });
    }
  }

  function startVanilla() {
  document.getElementById("entrySearch").addEventListener("input", (event) => {
    search = event.target.value;
    render();
  });
  document.getElementById("entryDisplayToggle").addEventListener("click", () => {
    entryDisplayMode = entryDisplayMode === "simple" ? "full" : "simple";
    localStorage.setItem(ENTRY_DISPLAY_KEY, entryDisplayMode);
    render();
  });
  document.getElementById("entries").addEventListener("click", (event) => {
    const row = event.target.closest("[data-quick-view]");
    if (!row) return;
    const item = data.entries.find((entry) => entry.id === row.dataset.quickView);
    if (item) openEntryQuickView(item);
  });
  document.getElementById("entryQuickViewDialog").addEventListener("click", (event) => {
    if (event.target.closest("[data-close-quick-view]")) document.getElementById("entryQuickViewDialog").close();
    else if (event.target.closest("button[data-mark-done], button[data-edit], button[data-cancel]")) document.getElementById("entryQuickViewDialog").close();
  });
  document.getElementById("refreshData").addEventListener("click", refresh);
  document.getElementById("supplierPeriodPrev").addEventListener("click", () => navigateSupplierWeek(-1));
  document.getElementById("supplierPeriodNext").addEventListener("click", () => navigateSupplierWeek(1));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && !document.querySelector("dialog[open]")) refresh();
  });
  document.getElementById("entryForm").addEventListener("input", (event) => {
    if (event.target.name === "serviceSearch") syncServiceSelection();
  });
  document.getElementById("entryForm").addEventListener("change", (event) => {
    if (event.target.name === "serviceSearch") syncServiceSelection();
  });
  document.getElementById("paymentPreferenceForm").addEventListener("change", (event) => {
    if (event.target.name === "method") syncPixField();
  });
  document.getElementById("paymentPreferenceForm").addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.shiftKey || event.target.tagName === "BUTTON") return;
    event.preventDefault();
    const form = event.currentTarget;
    const fields = Array.from(form.querySelectorAll("input, select, textarea"))
      .filter((field) => !field.disabled && field.type !== "hidden" && field.offsetParent !== null);
    const index = fields.indexOf(event.target);
    if (index < 0) return;
    const next = fields[index + 1];
    if (next) next.focus();
    else form.requestSubmit(form.querySelector('button[type="submit"]'));
  });
  document.getElementById("paymentPreferenceForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = event.submitter;
    const message = document.getElementById("paymentPreferenceMessage");
    button.disabled = true;
    button.textContent = "Salvando...";
    try {
      await request({ action: "payment_preference", ...Object.fromEntries(new FormData(form)) });
      message.textContent = "Forma de recebimento adicionada com segurança.";
      await load();
    } catch (error) {
      message.textContent = error.message;
      button.disabled = false;
    } finally {
      button.textContent = "Adicionar forma de recebimento";
    }
  });
  document.getElementById("paymentPreferenceList").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-remove-preference]");
    if (!button) return;
    if (!(await showAppConfirm("Remover esta forma de recebimento?"))) return;
    button.disabled = true;
    try {
      await request({
        action: "payment_preference_remove",
        payableId: button.dataset.removePreferencePayable,
        preferenceId: button.dataset.removePreference
      });
      await load();
    } catch (error) {
      showAppAlert(error.message, { type: "error" });
      button.disabled = false;
    }
  });
  document.getElementById("entryForm").addEventListener("submit", async (event) => {
    if (event.submitter?.value === "cancel") return;
    event.preventDefault();
    const form = event.currentTarget;
    const button = event.submitter || document.querySelector("#entryWizardNav [data-wizard-next]");
    if (!syncServiceSelection()) {
      showAppAlert("Selecione um serviço válido da lista.", { type: "warning" });
      if (form.classList.contains("wizard-mode")) goToEntryStep(1);
      else form.elements.serviceSearch.focus();
      return;
    }
    const isNewEntry = !form.elements.entryId.value;
    button.disabled = true;
    try {
      await request({ action: "save", ...Object.fromEntries(new FormData(form)) });
      document.getElementById("entryDialog").close();
      resetForm();
      await load();
      showAppAlert(isNewEntry ? "Serviço lançado com sucesso." : "Serviço atualizado com sucesso.", { type: "success" });
    } catch (error) {
      showAppAlert(error.message, { type: "error" });
    } finally {
      button.disabled = false;
    }
  });
  document.getElementById("entryForm").addEventListener("keydown", (event) => {
    if (!document.getElementById("entryForm").classList.contains("wizard-mode")) return;
    if (event.key !== "Enter" || event.shiftKey || event.target.tagName === "BUTTON") return;
    event.preventDefault();
    document.querySelector("#entryWizardNav [data-wizard-next]").click();
  });
  document.getElementById("entryWizardNav").addEventListener("click", (event) => {
    if (event.target.closest("[data-wizard-back]")) {
      if (entryWizardStep <= 1) return;
      goToEntryStep(entryWizardStep - 1);
      return;
    }
    if (event.target.closest("[data-wizard-next]")) {
      if (entryWizardStep >= ENTRY_WIZARD_STEP_COUNT) document.getElementById("entryForm").requestSubmit();
      else if (validateEntryStep(entryWizardStep)) goToEntryStep(entryWizardStep + 1);
    }
  });
  document.getElementById("openEntryEditor").addEventListener("click", () => {
    resetForm();
    activateEntryWizard(true);
    document.getElementById("entryDialog").showModal();
  });
  document.getElementById("cancelEdit").addEventListener("click", closeEntryDialog);
  document.getElementById("entryDialog").addEventListener("close", resetForm);
  document.getElementById("cancelForm").addEventListener("submit", async (event) => {
    if (event.submitter?.value === "cancel") return;
    event.preventDefault();
    const form = event.currentTarget;
    try {
      await request({ action: "cancel", ...Object.fromEntries(new FormData(form)) });
      form.closest("dialog").close();
      await load();
      showAppAlert("Serviço cancelado com sucesso.", { type: "success" });
    } catch (error) {
      showAppAlert(error.message, { type: "error" });
    }
  });
  document.addEventListener("click", async (event) => {
    const editButton = event.target.closest("[data-edit]");
    if (editButton) {
      const item = data.entries.find((entry) => entry.id === editButton.dataset.edit);
      const form = document.getElementById("entryForm");
      form.elements.entryId.value = item.id;
      const service = data.services.find((entry) => entry.id === item.supplier_service_id);
      form.elements.serviceId.value = service?.id || item.supplier_service_id || "";
      form.elements.serviceSearch.value = serviceOptionLabel(service);
      form.elements.date.value = item.service_date;
      form.elements.reference.value = item.reference || "";
      form.elements.amount.value = Number(item.amount).toFixed(2);
      form.elements.status.value = item.status;
      form.elements.notes.value = item.notes || "";
      document.getElementById("editorTitle").textContent = "Editar serviço";
      activateEntryWizard(true);
      document.getElementById("entryDialog").showModal();
    }
    const doneButton = event.target.closest("[data-mark-done]");
    if (doneButton && await showAppConfirm("Confirmar que este serviço foi feito?")) {
      try {
        await request({ action: "mark_done", entryId: doneButton.dataset.markDone });
        await load();
        showAppAlert("Serviço marcado como feito com sucesso.", { type: "success" });
      } catch (error) { showAppAlert(error.message, { type: "error" }); }
    }
    const cancelButton = event.target.closest("[data-cancel]");
    if (cancelButton) {
      const item = data.entries.find((entry) => entry.id === cancelButton.dataset.cancel);
      const form = document.getElementById("cancelForm");
      form.reset();
      form.elements.entryId.value = item.id;
      document.getElementById("cancelDescription").textContent = `${item.service_name} · ${item.reference || "Sem referência"}`;
      document.getElementById("cancelDialog").showModal();
    }
    if (event.target.closest("[data-close-cancel]")) document.getElementById("cancelDialog").close();
  });

  document.getElementById("enterWithoutPasswordButton").addEventListener("click", enterRestricted);
  document.getElementById("showPasswordFormButton").addEventListener("click", () => {
    document.getElementById("accessButtons").classList.add("hidden");
    document.getElementById("accessPasswordForm").classList.remove("hidden");
  });
  document.getElementById("cancelPasswordEntryButton").addEventListener("click", () => {
    document.getElementById("accessPasswordForm").classList.add("hidden");
    document.getElementById("accessButtons").classList.remove("hidden");
  });
  document.getElementById("accessPasswordForm").addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.shiftKey) return;
    if (event.target.name === "identifier") {
      event.preventDefault();
      event.currentTarget.elements.password.focus();
    }
  });
  document.getElementById("accessPasswordForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const errorBox = document.getElementById("accessPasswordError");
    const button = form.querySelector('button[type="submit"]');
    const identifier = form.elements.identifier.value.trim();
    const password = form.elements.password.value;
    errorBox.textContent = "";
    button.disabled = true;
    button.textContent = "Entrando...";
    try {
      await enterFullAccess({ identifier, password });
    } catch (error) {
      errorBox.textContent = error.message;
    } finally {
      button.disabled = false;
      button.textContent = "Entrar";
    }
  });

  load().catch((error) => {
    const message = document.getElementById("message");
    message.textContent = error.message || "Não foi possível abrir este acesso.";
    message.classList.add("error");
  });
  }

  if (fornecedorReactActive) window.startFornecedorVanilla = startVanilla;
  else startVanilla();
})();
