const STORAGE_KEY = "gestor-servicos-v1";
const ALERT_MESSAGES_KEY = "gestor-servicos-alert-messages-v1";
const SOUND_ALERTS_KEY = "gestor-servicos-sound-alerts-v1";
const SYSTEM_SETTINGS_KEY = "gestor-servicos-system-settings-v1";
const PUSH_ENABLED_KEY = "gestor-servicos-push-enabled-v1";
const SERVICE_DISPLAY_KEY = "gestor-servicos-service-display-v1";
const APP_THEMES = ["verde", "azul", "grafite", "dark", "bluedark"];
const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const dateFormat = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" });
const shortDateFormat = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", day: "2-digit", month: "2-digit", year: "2-digit" });
const cardMonthFormat = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", month: "short" });
const SERVICE_SIMPLE_STATUS_INITIALS = { "A fazer": "AF", Pronto: "F", Entregue: "E", Cancelado: "C" };
// Ponte pro modo simples/selecao em massa de Lancamento em React (Fase 7).
window.SERVICE_SIMPLE_STATUS_INITIALS = SERVICE_SIMPLE_STATUS_INITIALS;

const initialState = {
  priceTables: ["Tabela 01", "Tabela 02", "Tabela 03"],
  clients: [
    { id: crypto.randomUUID(), name: "Rodrigo", phone: "(00) 99999-0001", priceGroup: "Tabela 01" },
    { id: crypto.randomUUID(), name: "Davi", phone: "(00) 99999-0002", priceGroup: "Tabela 02" }
  ],
  catalog: [
    {
      id: crypto.randomUUID(),
      name: "Vistoria",
      prices: { "Tabela 01": 10, "Tabela 02": 20, "Tabela 03": 30 }
    }
  ],
  services: [],
  payments: [],
  paymentMethods: [
    { id: crypto.randomUUID(), type: "PIX", name: "PIX principal", details: "Cadastre sua chave PIX", link: "", active: true },
    { id: crypto.randomUUID(), type: "Dinheiro", name: "Pagamento em dinheiro", details: "Combine a entrega diretamente", link: "", active: true },
    { id: crypto.randomUUID(), type: "Cartão de crédito", name: "Cartão de crédito", details: "Link de pagamento será disponibilizado futuramente", link: "", active: false }
  ],
  billings: [],
  suppliers: [],
  supplierServices: [],
  supplierEntries: [],
  supplierPayables: [],
  supplierPayments: [],
  clientRequesters: [],
  serviceRequests: [],
  paymentLinks: [],
  signatureModels: [],
  savedSignatures: [],
  periodSettings: null
};

let state = loadState();
// Ponte read-only pro Dashboard em React (Fase 1 da migracao) - getter fechado
// sobre o binding vivo, seguro contra as reatribuicoes de `state` por referencia.
window.getAppState = () => state;
let deferredInstallPrompt;
let remoteReady = false;
let serviceReferenceValues = [];
let additionalServiceValues = [];
let entryContinuationResolver = null;
let referenceHistoryResolver = null;
let activeDashboardTab = "services";
let dashboardPeriod = null;
let financePeriod = null;
let financePeriodMode = null;
let billingOverdueOnly = false;
let servicePendingOnly = false;
let selectedPaymentId = null;
const serviceGroupsById = new Map();
// Ponte pro modo simples de Lancamento em React (Fase 7) - o React escreve
// direto neste Map depois de calcular seus proprios grupos, pra openServiceQuickView
// e a aplicacao de status em massa funcionarem com o que esta na tela React.
window.serviceGroupsById = serviceGroupsById;
let remoteRefreshInProgress = false;
let remoteLoadInProgress = false;
let lastRemoteRefreshAt = 0;
const AUTO_REFRESH_MIN_GAP_MS = 5 * 60 * 1000;
let realtimeSyncChannel = null;
let realtimeSyncDebounceTimer = null;
let localStateRevision = 0;
let knownPendingRequestIds = null;
let alertMessages = loadAlertMessages();
let soundAlertsEnabled = localStorage.getItem(SOUND_ALERTS_KEY) === "true";
let serviceDisplayMode = localStorage.getItem(SERVICE_DISPLAY_KEY) === "simple" ? "simple" : "full";
let serviceSelectionMode = false;
const selectedServiceIds = new Set();
const SERVICE_STATUS_NEXT_TARGETS = {
  "A fazer": ["Pronto"],
  "Pronto": ["Entregue", "A fazer"],
  "Entregue": ["Pronto"]
};
const SERVICE_BULK_STATUS_LABELS = { "Pronto": "Marcar como Feito", "Entregue": "Marcar como Entregue", "A fazer": "Marcar como A fazer" };
// Ponte pra selecao em massa de Lancamento em React (Fase 7) - evita duplicar
// a regra de transicao de status em TypeScript.
window.SERVICE_STATUS_NEXT_TARGETS = SERVICE_STATUS_NEXT_TARGETS;
window.SERVICE_BULK_STATUS_LABELS = SERVICE_BULK_STATUS_LABELS;
let alertAudioContext = null;
let currentAdminName = "Administrador";
let systemSettings = loadSystemSettings();

function loadState() {
  const stored = localStorage.getItem(STORAGE_KEY);
  if (!stored) return initialState;
  const parsed = JSON.parse(stored);
  return {
    ...initialState,
    ...parsed,
    priceTables: parsed.priceTables || initialState.priceTables,
    catalog: parsed.catalog || initialState.catalog,
    paymentMethods: parsed.paymentMethods || initialState.paymentMethods
  };
}

function loadAlertMessages() {
  try {
    return JSON.parse(localStorage.getItem(ALERT_MESSAGES_KEY)) || [];
  } catch {
    return [];
  }
}

function saveAlertMessages() {
  localStorage.setItem(ALERT_MESSAGES_KEY, JSON.stringify(alertMessages));
}

function loadSystemSettings() {
  try {
    const parsed = JSON.parse(localStorage.getItem(SYSTEM_SETTINGS_KEY)) || {};
    return {
      periodMode: parsed.periodMode === "month" ? "month" : "week",
      weekStartDay: Number.isInteger(Number(parsed.weekStartDay)) ? Number(parsed.weekStartDay) : 0,
      weekEndDay: Number.isInteger(Number(parsed.weekEndDay)) ? Number(parsed.weekEndDay) : 5,
      askEntryContinuation: parsed.askEntryContinuation !== false,
      offerSupplierShare: parsed.offerSupplierShare !== false,
      theme: APP_THEMES.includes(parsed.theme) ? parsed.theme : "verde"
    };
  } catch {
    return { periodMode: "week", weekStartDay: 0, weekEndDay: 5, askEntryContinuation: true, offerSupplierShare: true, theme: "verde" };
  }
}

function saveSystemSettings() {
  localStorage.setItem(SYSTEM_SETTINGS_KEY, JSON.stringify(systemSettings));
}

function applyRemotePeriodSettings(remoteState) {
  const incoming = remoteState.periodSettings;
  if (!incoming) return false;
  const normalized = {
    periodMode: incoming.periodMode === "month" ? "month" : "week",
    weekStartDay: Number.isInteger(Number(incoming.weekStartDay)) ? Number(incoming.weekStartDay) : 0,
    weekEndDay: Number.isInteger(Number(incoming.weekEndDay)) ? Number(incoming.weekEndDay) : 5
  };
  const changed = systemSettings.periodMode !== normalized.periodMode
    || systemSettings.weekStartDay !== normalized.weekStartDay
    || systemSettings.weekEndDay !== normalized.weekEndDay;
  if (!changed) return false;
  systemSettings = { ...systemSettings, ...normalized };
  saveSystemSettings();
  financePeriod = null;
  dashboardPeriod = null;
  return true;
}

function applyTheme() {
  const theme = systemSettings.theme || "verde";
  if (theme === "verde") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  document.querySelectorAll("[data-theme-option]").forEach((button) => {
    button.classList.toggle("active", button.dataset.themeOption === theme);
  });
}

// Copia local do estado (so um cache - a fonte de verdade e o Supabase). O historico
// cresceu alem do limite do localStorage (~5 milhoes de caracteres por site); antes, o
// estouro lancava excecao e derrubava o carregamento e ate o salvamento no banco
// (saveState grava o cache ANTES de mandar pro Supabase). Agora o cache nunca trava:
// se nao couber, apaga a copia antiga (pra nao reabrir com dados velhos) e segue.
function writeLocalStateCache() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (error) {
    try { localStorage.removeItem(STORAGE_KEY); } catch {}
    if (!writeLocalStateCache.warned) {
      writeLocalStateCache.warned = true;
      console.warn("Cache local do estado nao coube no navegador; seguindo so com o banco.", error?.message);
    }
  }
}

function saveState() {
  localStateRevision += 1;
  writeLocalStateCache();
  render();
  if (remoteReady && window.dataStore) {
    window.dataStore.scheduleSave(state, (error) => {
      console.error("Falha ao salvar no Supabase:", error.code, error.message);
      const detail = error?.message ? `\n\nDetalhe: ${error.message}` : "";
      showAppAlert(`Não foi possível sincronizar os dados com o banco.${detail}\n\nOs dados continuam salvos neste aparelho e o sistema tentará novamente na próxima alteração.`, { type: "error" });
    });
  }
}

async function persistStateNow() {
  localStateRevision += 1;
  writeLocalStateCache();
  render();
  if (remoteReady && window.dataStore) {
    await (window.dataStore.saveNow?.(state) || window.dataStore.upsertState(state));
  }
}

function showRemoteLoadError(error) {
  const dialog = document.getElementById("remoteLoadDialog");
  const detail = document.getElementById("remoteLoadDetail");
  if (detail) {
    detail.textContent = error?.message
      ? `Detalhe: ${error.message}`
      : "Não foi possível comunicar com o banco agora.";
  }
  if (dialog && !dialog.open) dialog.showModal();
}

function closeRemoteLoadError() {
  const dialog = document.getElementById("remoteLoadDialog");
  if (dialog?.open) dialog.close();
}

async function initializeRemoteState(force = false) {
  if (!window.dataStore || remoteReady || remoteLoadInProgress) return;
  remoteLoadInProgress = true;
  const retryButton = document.querySelector("[data-retry-remote-load]");
  if (retryButton) {
    retryButton.disabled = true;
    retryButton.textContent = force ? "Tentando..." : "Tentar novamente";
  }
  try {
    const remoteState = await window.dataStore.fetchAll();
    const hasRemoteData = remoteState.priceTables.length
      || remoteState.clients.length
      || remoteState.catalog.length;

    if (hasRemoteData) {
      state = remoteState;
      writeLocalStateCache();
    } else {
      await window.dataStore.upsertState(state);
    }
    applyRemotePeriodSettings(state);

    const rolloversMigrated = normalizeBillingRollovers();
    updateBillingStatuses();
    writeLocalStateCache();
    remoteReady = true;
    lastRemoteRefreshAt = Date.now();
    initializeRealtimeSync();
    closeRemoteLoadError();
    knownPendingRequestIds = new Set((state.serviceRequests || []).filter((item) => item.status === "Novo").map((item) => item.id));
    render();
    applyNotificationDeepLink();
    if (rolloversMigrated) {
      try {
        await window.dataStore.upsertState(state);
      } catch (migrationError) {
        console.error("Falha ao persistir a consolidação de cobranças:", migrationError);
      }
    }
  } catch (error) {
    console.error("Falha ao carregar dados do Supabase:", error.code, error.message);
    showRemoteLoadError(error);
  } finally {
    remoteLoadInProgress = false;
    if (retryButton) {
      retryButton.disabled = false;
      retryButton.textContent = "Tentar novamente";
    }
  }
}

async function refreshRemoteState(force = false, silent = false) {
  if (remoteRefreshInProgress || !remoteReady || !window.dataStore) return false;
  if (document.querySelector("dialog[open]")) {
    if (force && !silent) showToast("Feche a janela aberta antes de atualizar.");
    return false;
  }
  if (!force && Date.now() - lastRemoteRefreshAt < AUTO_REFRESH_MIN_GAP_MS) return false;
  if (window.dataStore.hasUnsyncedChanges?.() || window.dataStore.hasPendingSave?.()) {
    await window.dataStore.flushSave?.();
    return false;
  }
  remoteRefreshInProgress = true;
  const revisionAtStart = localStateRevision;
  try {
    const remoteState = await window.dataStore.fetchAll();
    if (
      revisionAtStart !== localStateRevision
      || window.dataStore.hasUnsyncedChanges?.()
      || window.dataStore.hasPendingSave?.()
    ) return false;
    notifyNewClientRequests(remoteState);
    state = remoteState;
    writeLocalStateCache();
    applyRemotePeriodSettings(state);
    lastRemoteRefreshAt = Date.now();
    render();
    return true;
  } catch (error) {
    console.error("Falha ao atualizar dados do Supabase:", error.code, error.message);
    if (force && !silent) showAppAlert("Não foi possível atualizar agora. Tente novamente em instantes.", { type: "error" });
    return false;
  } finally {
    remoteRefreshInProgress = false;
  }
}

function scheduleRealtimeSyncRefresh() {
  clearTimeout(realtimeSyncDebounceTimer);
  realtimeSyncDebounceTimer = setTimeout(() => {
    refreshRemoteState(true, true);
  }, 2500);
}

// Tabelas monitoradas ficam nos triggers de public.notify_admin_sync() (ver
// migration realtime-broadcast-admin-sync) — aqui so escuta o aviso, sem
// precisar saber quais tabelas sao (mesma lista de window.dataStore.fetchAll).
function initializeRealtimeSync() {
  if (realtimeSyncChannel || !window.supabaseClient) return;
  const channel = window.supabaseClient.channel("admin-realtime-sync");
  channel.on("broadcast", { event: "admin_sync" }, scheduleRealtimeSyncRefresh);
  channel.subscribe();
  realtimeSyncChannel = channel;
}

function notifyNewClientRequests(nextState) {
  const pending = (nextState.serviceRequests || []).filter((item) => item.status === "Novo");
  const pendingIds = new Set(pending.map((item) => item.id));
  if (!knownPendingRequestIds) {
    knownPendingRequestIds = pendingIds;
    return;
  }
  const newItems = pending.filter((item) => !knownPendingRequestIds.has(item.id));
  knownPendingRequestIds = pendingIds;
  if (newItems.length) {
    showToast(`${newItems.length} novo(s) pedido(s) recebido(s) de cliente.`);
    notifyAttention();
  }
}

function updateSoundAlertButton() {
  const button = document.getElementById("soundAlertButton");
  if (!button) return;
  button.textContent = "";
  button.setAttribute("aria-label", soundAlertsEnabled ? "Desativar som dos alertas" : "Ativar som dos alertas");
  button.classList.toggle("active", soundAlertsEnabled);
  button.setAttribute("aria-pressed", String(soundAlertsEnabled));
  button.title = soundAlertsEnabled ? "Alertas sonoros ativos neste aparelho" : "Ativar alerta sonoro neste aparelho";
}

async function enableAlertAudio() {
  alertAudioContext ||= new (window.AudioContext || window.webkitAudioContext)();
  if (alertAudioContext.state === "suspended") await alertAudioContext.resume();
}

function playAlertTone() {
  if (!soundAlertsEnabled || !("AudioContext" in window || "webkitAudioContext" in window)) return;
  try {
    enableAlertAudio().then(() => {
      const oscillator = alertAudioContext.createOscillator();
      const gain = alertAudioContext.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, alertAudioContext.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.12, alertAudioContext.currentTime + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, alertAudioContext.currentTime + 0.45);
      oscillator.connect(gain);
      gain.connect(alertAudioContext.destination);
      oscillator.start();
      oscillator.stop(alertAudioContext.currentTime + 0.5);
    }).catch(() => {});
  } catch {}
}

function notifyAttention() {
  if (navigator.vibrate) navigator.vibrate([180, 80, 180]);
  playAlertTone();
}

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  return Uint8Array.from([...rawData].map((char) => char.charCodeAt(0)));
}

async function pushAuthHeaders() {
  const { data } = await window.supabaseClient.auth.getSession();
  const accessToken = data.session?.access_token;
  if (!accessToken) throw new Error("Sua sessão administrativa expirou.");
  return { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` };
}

function pushSupported() {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

async function pushToggleState() {
  if (!pushSupported()) {
    return { supported: false, disabled: true, label: "Notificações push não suportadas neste navegador", status: "" };
  }
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription();
  if (subscription) {
    localStorage.setItem(PUSH_ENABLED_KEY, "true");
    return { supported: true, disabled: false, label: "Desativar notificações push neste aparelho", status: "Ativas neste aparelho." };
  }
  return { supported: true, disabled: false, label: "Ativar notificações push neste aparelho", status: "" };
}

async function togglePushNotifications() {
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription();
  if (subscription) await disablePushNotifications();
  else await enablePushNotifications();
}

async function updatePushToggleButton() {
  const button = document.getElementById("settingsPushToggle");
  const status = document.getElementById("settingsPushStatus");
  if (!button) return;
  const state = await pushToggleState();
  button.disabled = state.disabled;
  button.textContent = state.label;
  if (status) status.textContent = state.status;
}

async function enablePushNotifications() {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    showAppAlert("Permissão de notificação não concedida.", { type: "warning" });
    return;
  }
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(window.APP_CONFIG.vapidPublicKey)
  });
  const headers = await pushAuthHeaders();
  const response = await fetch("/.netlify/functions/push-subscribe", {
    method: "POST",
    headers,
    body: JSON.stringify({ ...subscription.toJSON(), deviceLabel: navigator.userAgent.slice(0, 120) })
  });
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.error || "Não foi possível ativar as notificações push.");
  }
  localStorage.setItem(PUSH_ENABLED_KEY, "true");
  showAppAlert("Notificações push ativadas neste aparelho.", { type: "success" });
}

async function disablePushNotifications() {
  localStorage.setItem(PUSH_ENABLED_KEY, "false");
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) return;
  const endpoint = subscription.endpoint;
  await subscription.unsubscribe();
  try {
    const headers = await pushAuthHeaders();
    await fetch("/.netlify/functions/push-unsubscribe", { method: "POST", headers, body: JSON.stringify({ endpoint }) });
  } catch {
    /* segue mesmo se a limpeza no servidor falhar; a inscricao local ja foi cancelada */
  }
  showAppAlert("Notificações push desativadas neste aparelho.", { type: "success" });
}

async function refreshPushSubscriptionIfEnabled() {
  if (!pushSupported() || Notification.permission !== "granted") return;
  if (localStorage.getItem(PUSH_ENABLED_KEY) !== "true") return;
  try {
    const registration = await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(window.APP_CONFIG.vapidPublicKey)
      });
    }
    const headers = await pushAuthHeaders();
    await fetch("/.netlify/functions/push-subscribe", {
      method: "POST",
      headers,
      body: JSON.stringify({ ...subscription.toJSON(), deviceLabel: navigator.userAgent.slice(0, 120) })
    });
    await updatePushToggleButton();
  } catch (error) {
    console.error("Falha ao renovar inscrição push:", error.message);
  }
}

function showToast(message) {
  const toast = document.getElementById("appToast");
  if (!toast) return;
  toast.textContent = message;
  toast.classList.remove("hidden");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.add("hidden"), 6000);
}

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
window.showAppAlert = showAppAlert;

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
window.showAppConfirm = showAppConfirm;

window.persistStateNow = persistStateNow;

function clientById(id) {
  return state.clients.find((client) => client.id === id);
}

function normalizeRequesterName(value) {
  return String(value || "").trim().replace(/\s+/g, " ").toLocaleLowerCase("pt-BR");
}

function requestersForClient(clientId) {
  return (state.clientRequesters || [])
    .filter((item) => item.clientId === clientId && item.active !== false)
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}

function requesterExists(clientId, name) {
  const normalized = normalizeRequesterName(name);
  return Boolean(normalized && requestersForClient(clientId).some((item) => item.normalizedName === normalized));
}

function addClientRequester(clientId, name) {
  const cleanName = String(name || "").trim().replace(/\s+/g, " ");
  const normalizedName = normalizeRequesterName(cleanName);
  if (!clientId || !normalizedName) return { ok: false, message: "Informe o solicitante." };
  if (requesterExists(clientId, cleanName)) return { ok: false, message: "Este solicitante já está cadastrado para este cliente." };
  state.clientRequesters ||= [];
  state.clientRequesters.push({
    id: crypto.randomUUID(),
    code: nextAutoCode(state.clientRequesters),
    clientId,
    name: cleanName,
    normalizedName,
    active: true
  });
  return { ok: true, name: cleanName };
}

// Divida antiga real do cliente: soma o saldo em aberto das cobrancas anteriores ainda nao quitadas.
// Usa o valor JA GRAVADO de cada cobranca (nao recalcula servicos antigos), entao edicoes/cancelamentos
// feitos DEPOIS que um servico ja foi cobrado (e talvez pago) nunca corrompem o valor de cobrancas futuras.
function openPriorBalanceFor(clientId) {
  return state.billings
    .filter((billing) => billing.clientId === clientId)
    .filter((billing) => {
      const status = billingCurrentStatus(billing);
      return status !== "Cancelada" && status !== "Consolidada";
    })
    .reduce((sum, billing) => sum + billingOpenAmount(billing), 0);
}

function availableAdvancePayments(clientId) {
  const today = localDateKey(new Date());
  return state.payments.filter((item) =>
    !item.billingId
    && item.clientId === clientId
    && item.date <= today
  );
}

// A cobranca valida de um cliente e sempre a ultima gerada (maior createdAt) que ainda tem saldo.
function latestOpenBillingFor(clientId) {
  return state.billings
    .filter((billing) => billing.clientId === clientId)
    .filter((billing) => {
      const status = billingCurrentStatus(billing);
      return status !== "Cancelada" && status !== "Consolidada" && billingOpenAmount(billing) > 0.001;
    })
    .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")))[0] || null;
}

function unbilledConsumptionFor(clientId) {
  const period = currentOperationalWeek();
  const alreadyBilled = state.billings.some((billing) =>
    billing.clientId === clientId
    && billing.status !== "Cancelada"
    && billing.startDate <= period.endDate
    && billing.endDate >= period.startDate);
  if (alreadyBilled) return 0;
  return state.services
    .filter((item) => item.clientId === clientId && item.status !== "Cancelado"
      && item.date >= period.startDate && item.date <= period.endDate)
    .reduce((sum, item) => sum + Number(item.amount), 0);
}

// Saldo atual real do cliente "agora": saldo ainda aberto das cobrancas ja geradas
// (openPriorBalanceFor, usa o valor JA GRAVADO de cada cobranca) + consumo do periodo
// atual que ainda nao virou cobranca - credito de pagamento adiantado ainda nao usado.
// Substitui o antigo balanceFor(), que recalculava o historico INTEIRO de servicos/pagamentos
// a cada chamada - se um servico ja cobrado (e pago) fosse editado/cancelado/excluido depois,
// sumia do recalculo mas o pagamento continuava contado, gerando saldo errado (geralmente
// aparentando credito que nao existe). Mesmo principio ja usado por previousBalanceFor()
// (Resumo por cliente) e openPriorBalanceFor() (geracao de cobranca).
function clientCurrentBalance(clientId) {
  const openBillings = openPriorBalanceFor(clientId);
  const unbilled = unbilledConsumptionFor(clientId);
  const advanceCredit = availableAdvancePayments(clientId).reduce((sum, item) => sum + Number(item.amount), 0);
  return openBillings + unbilled - advanceCredit;
}

function serviceStatusLabel(status) {
  return status === "Pronto" ? "Feito" : status;
}

function adminDisplayName() {
  return currentAdminName || "Administrador";
}

function originCancelledNote(item) {
  const note = String(item?.notes || "");
  const primary = item?.isSecondary
    ? state.services.find((service) => service.id === item.primaryEntryId)
    : null;
  const reason = note.match(/cancelad[ao] por:\s*(.+)$/i)?.[1]
    || note.match(/origem cancelada motivo:\s*(.+)$/i)?.[1]
    || item?.cancellationReason
    || primary?.cancellationReason
    || "";
  if (!reason) return "";
  const originName = note.match(/^(.+?) cancelad[ao] por:/i)?.[1]
    || primary?.description
    || "Serviço de origem";
  return `${originName} cancelado por ${reason}`;
}

function deliveredLabel(item) {
  if (!item?.deliveredAt) return "";
  const source = item.deliverySource || "Administrador";
  return `Confirmado pelo ${source}`;
}

function serviceStatusDates(item) {
  const parts = [];
  if (item?.createdAt) parts.push(`Lançado em ${new Date(item.createdAt).toLocaleString("pt-BR")}`);
  if (item?.doneAt) parts.push(`Feito em ${new Date(item.doneAt).toLocaleString("pt-BR")}`);
  if (item?.deliveredAt) parts.push(`Entregue em ${new Date(item.deliveredAt).toLocaleString("pt-BR")}`);
  return parts.join(" · ");
}

function randomDeliveryCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
}

function deliveryConfirmationMessage(item) {
  const client = clientById(item.clientId);
  return `Olá, ${client?.name || ""}. O serviço "${item.description}"${item.reference ? ` (${item.reference})` : ""} foi concluído. Para confirmar o recebimento, responda: RECEBIDO ${item.deliveryCode}`;
}

function serviceAgeHours(item) {
  const startedAt = item.createdAt || `${item.date}T00:00:00`;
  const timestamp = new Date(startedAt).getTime();
  return Number.isFinite(timestamp) ? Math.max(0, (Date.now() - timestamp) / 3600000) : 0;
}

function isOverdueService(item) {
  return (item.status === "A fazer" || item.status === "Pronto") && serviceAgeHours(item) >= 24;
}

// Classe de cor da linha nas listas simples (cliente e fornecedor): A fazer preto em
// negrito, Feito azul, Entregue verde, Cancelado laranja e atrasado vermelho
// (o atraso vence a cor do status). Estilo em styles.css (.status-row-*).
function serviceStatusRowClass(item) {
  if (isOverdueService(item)) return "status-row status-row-atrasado";
  const key = { "A fazer": "afazer", "Pronto": "feito", "Feito": "feito", "Entregue": "entregue", "Cancelado": "cancelado" }[item.status];
  return key ? `status-row status-row-${key}` : "status-row";
}

// Diferente de isOverdueService (atraso por horas, qualquer semana): aqui o criterio e
// ter ficado pra tras de uma virada de periodo (semana/mes) - servico ainda nao entregue
// cuja data e anterior ao periodo operacional atual, mesmo que tenha poucas horas.
function isServicePendingBacklog(item, cutoffDate) {
  return !item.isSecondary
    && (item.status === "A fazer" || item.status === "Pronto")
    && item.date < cutoffDate;
}

function formatServiceAge(item) {
  const hours = Math.floor(serviceAgeHours(item));
  if (hours < 24) return `${hours}h aguardando`;
  const days = Math.floor(hours / 24);
  return `${days} dia${days === 1 ? "" : "s"} aguardando`;
}

function paymentWasAfterBilling(payment, billing) {
  if (payment.billingId !== billing.id) return false;
  const paymentCreated = new Date(payment.createdAt || `${payment.date}T23:59:59`).getTime();
  const billingCreated = new Date(billing.createdAt).getTime();
  return paymentCreated > billingCreated;
}

function billingPaidAmount(billing) {
  return state.payments
    .filter((payment) => billing.calculationVersion >= 2
      ? payment.billingId === billing.id
      : paymentWasAfterBilling(payment, billing))
    .reduce((sum, payment) => sum + Number(payment.amount), 0);
}

function billingPayments(billing) {
  return state.payments.filter((payment) => payment.billingId === billing.id);
}

function billingPaymentSummary(billing) {
  const payments = billingPayments(billing);
  if (!payments.length) return "Nenhum pagamento vinculado";
  return payments.map((payment) => `${formatDate(payment.date)} - ${money.format(payment.amount)}`).join("; ");
}

function paymentIsCredit(payment) {
  return !payment.billingId && payment.paymentSource === "Credito de pagamento";
}

function paymentAllocationState(payment) {
  if (!payment.billingId) return paymentIsCredit(payment) ? "credit" : "loose";
  const billing = state.billings.find((item) => item.id === payment.billingId);
  if (!billing) return "loose";
  return billingCurrentStatus(billing) === "Paga" ? "linked-paid" : "linked-open";
}

function paymentAllocationLabel(payment) {
  const allocationState = paymentAllocationState(payment);
  if (allocationState === "credit") return "Crédito disponível para o próximo fechamento";
  if (allocationState === "loose") return "Pagamento parcial, ainda sem cobrança vinculada";
  const billing = state.billings.find((item) => item.id === payment.billingId);
  const numberSuffix = billing?.billingNumber ? ` #${billing.billingNumber}` : "";
  return allocationState === "linked-paid"
    ? `Quitação da cobrança${numberSuffix}`
    : `Vinculado à cobrança${numberSuffix} (parcial)`;
}

function rawBillingOpenAmount(billing) {
  return Math.max(0, Number(billing.amount) - billingPaidAmount(billing));
}

function billingRolloverTarget(billing) {
  return billing?.rolledIntoBillingId
    ? state.billings.find((item) => item.id === billing.rolledIntoBillingId)
    : null;
}

function consolidatePreviousBillings(billing) {
  const targetAmount = Math.max(0, Number(billing.previousBalance || 0));
  if (targetAmount <= 0.001 || billing.rolledBillingIds?.length) return [];

  let remaining = targetAmount;
  const selected = state.billings
    .filter((item) =>
      item.id !== billing.id
      && item.clientId === billing.clientId
      && item.status !== "Cancelada"
      && !item.rolledIntoBillingId
      && String(item.createdAt || "") < String(billing.createdAt || "")
      && rawBillingOpenAmount(item) > 0.001
    )
    .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")))
    .filter((item) => {
      const openAmount = rawBillingOpenAmount(item);
      if (openAmount > remaining + 0.01) return false;
      remaining -= openAmount;
      return true;
    });

  if (!selected.length) return [];

  const rolledAt = billing.createdAt || new Date().toISOString();
  selected.forEach((item) => {
    item.rolledIntoBillingId = billing.id;
    item.rolledAt = rolledAt;
    item.status = "Consolidada";
    item.statusReason = `Saldo transferido para a cobrança de ${formatDate(billing.startDate)} a ${formatDate(billing.endDate)}`;
  });
  billing.rolledBillingIds = selected.map((item) => item.id);
  billing.rolledBalance = selected.reduce((sum, item) => sum + rawBillingOpenAmount(item), 0);
  return selected;
}

function releaseRolledBillings(billing) {
  const rolledIds = new Set(billing?.rolledBillingIds || []);
  state.billings.forEach((item) => {
    if (item.rolledIntoBillingId === billing?.id || rolledIds.has(item.id)) {
      delete item.rolledIntoBillingId;
      delete item.rolledAt;
      item.status = billingCurrentStatus(item);
      const paid = billingPaidAmount(item);
      item.statusReason = item.status === "Paga"
        ? `Quitada por ${billingPayments(item).length} pagamento(s) vinculado(s)`
        : paid > 0 ? "Pagamento parcial vinculado ao período" : "Aguardando pagamento";
    }
  });
  if (billing) {
    billing.rolledBillingIds = [];
    billing.rolledBalance = 0;
  }
}

function normalizeBillingRollovers() {
  let changed = false;
  [...state.billings]
    .filter((billing) => billing.status !== "Cancelada")
    .sort((a, b) => String(a.createdAt || "").localeCompare(String(b.createdAt || "")))
    .forEach((billing) => {
      if (billing.rolledBillingIds?.length) {
        billing.rolledBillingIds.forEach((id) => {
          const source = state.billings.find((item) => item.id === id);
          if (source && !source.rolledIntoBillingId) {
            source.rolledIntoBillingId = billing.id;
            changed = true;
          }
        });
      } else {
        if (consolidatePreviousBillings(billing).length) changed = true;
      }
    });
  return changed;
}

function billingOpenAmount(billing) {
  if (billing?.rolledIntoBillingId || billing?.status === "Cancelada") return 0;
  return rawBillingOpenAmount(billing);
}

function billingPaymentMethodsFor(billing) {
  const snapshotMethods = Array.isArray(billing.paymentMethods) ? billing.paymentMethods : [];
  if (snapshotMethods.length) return snapshotMethods;
  const ids = billing.paymentMethodIds || [];
  return ids.length ? state.paymentMethods.filter((method) => ids.includes(method.id)) : state.paymentMethods;
}

function billingHasCardPaymentMethod(billing) {
  return billingPaymentMethodsFor(billing).some((method) => String(method.type || "").toUpperCase().includes("CARTÃO"));
}

function billingCurrentStatus(billing) {
  if (billing.rolledIntoBillingId) return "Consolidada";
  if (billing.status === "Cancelada") return "Cancelada";
  const paid = billingPaidAmount(billing);
  if (paid <= 0) return "Aberta";
  return billingOpenAmount(billing) <= 0 ? "Paga" : "Parcial";
}

function billingStatusLabel(billing) {
  const status = billingCurrentStatus(billing);
  return status === "Paga" ? "Quitada" : status;
}

function nextBillingNumber() {
  const highest = state.billings.reduce((max, item) => Math.max(max, Number(item.billingNumber) || 0), 0);
  return highest + 1;
}

// Codigo automatico dos cadastros (clientes, fornecedores, solicitantes, formas de pagamento):
// maior codigo numerico ja usado na lista + 1. O banco tem a mesma regra num trigger (migration
// 20261224120000), que cobre o que for criado fora do painel (ex.: solicitante cadastrado pelo portal).
function nextAutoCode(list) {
  return (list || []).reduce((max, item) => Math.max(max, Number(item.code) || 0), 0) + 1;
}

function billingNumberLabel(billing) {
  return billing?.billingNumber ? `Cobrança #${billing.billingNumber}` : "";
}

function allocateAdvancePayments(billing, availablePayments) {
  let remainingDue = Number(billing.amount || 0);
  const allocatedIds = [];
  let creditGenerated = 0;
  const now = new Date().toISOString();

  availablePayments
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt))
    .forEach((payment) => {
      const originalAmount = Number(payment.amount || 0);
      const appliedAmount = Math.min(originalAmount, Math.max(0, remainingDue));
      const creditAmount = originalAmount - appliedAmount;
      if (appliedAmount > 0) {
        payment.amount = appliedAmount;
        payment.billingId = billing.id;
        payment.note = payment.note || "Pagamento antecipado aplicado ao fechamento";
        payment.updatedAt = now;
        allocatedIds.push(payment.id);
        remainingDue -= appliedAmount;
      }
      if (creditAmount > 0) {
        const credit = appliedAmount > 0 ? {
          ...payment,
          id: crypto.randomUUID(),
          billingId: null,
          amount: creditAmount,
          createdAt: now,
          updatedAt: now
        } : payment;
        credit.billingId = null;
        credit.note = `Crédito de ${money.format(creditAmount)} gerado no fechamento de ${formatDate(billing.startDate)} a ${formatDate(billing.endDate)}${payment.note ? ` - ${payment.note}` : ""}`;
        credit.paymentSource = "Credito de pagamento";
        credit.updatedAt = now;
        if (appliedAmount > 0) state.payments.push(credit);
        creditGenerated += creditAmount;
      }
    });

  billing.paymentIds = allocatedIds;
  billing.paymentsTotal = Number(billing.amount || 0) - Math.max(0, remainingDue);
  billing.creditGenerated = creditGenerated;
  billing.statusReason = remainingDue <= 0
    ? `Quitada por ${allocatedIds.length} pagamento(s) vinculado(s)`
    : allocatedIds.length ? "Pagamento parcial vinculado ao período" : "Aguardando pagamento";
}

function billingAgeDays(billing) {
  return Math.max(0, Math.floor((Date.now() - new Date(billing.createdAt).getTime()) / 86400000));
}

const BILLING_FREQUENCY_LABELS = { semanal: "Semanal", quinzenal: "Quinzenal", mensal: "Mensal" };

function billingFrequencyLabel(frequency) {
  return BILLING_FREQUENCY_LABELS[frequency] || BILLING_FREQUENCY_LABELS.semanal;
}

function daysPastBillingPeriod(billing) {
  const end = new Date(`${billing.endDate}T00:00:00`);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.floor((today.getTime() - end.getTime()) / 86400000);
}

function isBillingOverdue(billing) {
  return billingOpenAmount(billing) > 0 && daysPastBillingPeriod(billing) > 0;
}

function billingCardStatusClass(billing) {
  const status = billingCurrentStatus(billing);
  if (status === "Consolidada") return "billing-consolidated";
  if (status === "Cancelada") return "";
  if (status === "Paga") return "billing-paid";
  if (isBillingOverdue(billing)) return "billing-overdue-card";
  return "billing-pending";
}

function recentDateKeys(days) {
  return Array.from({ length: days }, (_, index) => {
    const date = new Date();
    date.setHours(12, 0, 0, 0);
    date.setDate(date.getDate() - (days - index - 1));
    return date.toISOString().slice(0, 10);
  });
}

function localDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function currentOperationalWeek(reference = new Date()) {
  const startDay = Number(systemSettings.weekStartDay ?? 0);
  const endDay = Number(systemSettings.weekEndDay ?? 5);
  const start = new Date(reference);
  start.setHours(12, 0, 0, 0);
  const daysFromStart = (start.getDay() - startDay + 7) % 7;
  start.setDate(start.getDate() - daysFromStart);
  const end = new Date(start);
  const weekLength = (endDay - startDay + 7) % 7;
  end.setDate(start.getDate() + weekLength);
  return { startDate: localDateKey(start), endDate: localDateKey(end) };
}

function monthPeriod(reference = new Date()) {
  const start = new Date(reference.getFullYear(), reference.getMonth(), 1, 12);
  const end = new Date(reference.getFullYear(), reference.getMonth() + 1, 0, 12);
  return { startDate: localDateKey(start), endDate: localDateKey(end) };
}

function defaultFinancePeriodMode() {
  return systemSettings.periodMode === "month" ? "month" : "week";
}

function defaultPeriod() {
  return defaultFinancePeriodMode() === "month" ? monthPeriod() : currentOperationalWeek();
}

function previousFinancePeriod(period, mode) {
  const reference = new Date(`${period.startDate}T12:00:00`);
  if (mode === "month") {
    reference.setMonth(reference.getMonth() - 1);
    return monthPeriod(reference);
  }
  reference.setDate(reference.getDate() - 1);
  return currentOperationalWeek(reference);
}

function ensureFinancePeriod() {
  if (!financePeriod) {
    financePeriodMode = defaultFinancePeriodMode();
    financePeriod = defaultPeriod();
  }
  return financePeriod;
}

function syncFinancePeriodControls() {
  const period = ensureFinancePeriod();
  ["payment", "billing", "financeSummary", "supplierPayable", "supplierPayment"].forEach((prefix) => {
    const start = document.getElementById(`${prefix}StartFilter`);
    const end = document.getElementById(`${prefix}EndFilter`);
    const label = document.getElementById(`${prefix}PeriodLabel`);
    if (start) start.value = period.startDate;
    if (end) end.value = period.endDate;
    if (label) label.textContent = periodLabel(period);
  });
  document.querySelectorAll("[data-finance-period]").forEach((button) => {
    button.classList.toggle("active", button.dataset.financePeriod === financePeriodMode);
  });
}

function setFinancePeriod(period, mode = "custom") {
  financePeriod = period;
  financePeriodMode = mode;
  syncFinancePeriodControls();
}

function shiftFinancePeriod(direction) {
  const current = ensureFinancePeriod();
  const reference = new Date(`${current.startDate}T12:00:00`);
  if (financePeriodMode === "month") {
    reference.setMonth(reference.getMonth() + direction);
    setFinancePeriod(monthPeriod(reference), "month");
  } else {
    reference.setDate(reference.getDate() + direction * 7);
    setFinancePeriod(currentOperationalWeek(reference), "week");
  }
}

function setFinancePeriodFromInputs(prefix) {
  const start = document.getElementById(`${prefix}StartFilter`).value;
  const end = document.getElementById(`${prefix}EndFilter`).value;
  if (!start || !end || start > end) return;
  setFinancePeriod({ startDate: start, endDate: end }, "custom");
}

function refreshFinanceViews() {
  renderPayments();
  renderBillings();
  renderFinanceSummary();
  window.supplierModule?.render();
}

function dateKeysBetween(startDate, endDate, maximum = 31) {
  const result = [];
  const date = new Date(`${startDate}T12:00:00`);
  const end = new Date(`${endDate}T12:00:00`);
  while (date <= end && result.length < maximum) {
    result.push(localDateKey(date));
    date.setDate(date.getDate() + 1);
  }
  return result;
}

function inPeriod(date, period) {
  return date >= period.startDate && date <= period.endDate;
}

function periodLabel(period) {
  return `${formatDate(period.startDate)} a ${formatDate(period.endDate)}`;
}

function updateBillingStatuses() {
  state.billings.forEach((billing) => {
    if (billing.status === "Cancelada") return;
    billing.status = billingCurrentStatus(billing);
    if (billing.status === "Consolidada") {
      const target = billingRolloverTarget(billing);
      billing.statusReason = target
        ? `Saldo transferido para a cobrança de ${formatDate(target.startDate)} a ${formatDate(target.endDate)}`
        : "Saldo transferido para uma cobrança posterior";
      return;
    }
    if (billing.calculationVersion >= 2) {
      const paid = billingPaidAmount(billing);
      billing.statusReason = billing.status === "Paga"
        ? `Quitada por ${billingPayments(billing).length} pagamento(s) vinculado(s)`
        : paid > 0 ? "Pagamento parcial vinculado ao período" : "Aguardando pagamento";
    }
  });
}

function currentBillings() {
  const latestByClient = new Map();
  [...state.billings]
    .filter((billing) => billing.status !== "Cancelada")
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .forEach((billing) => {
      if (!latestByClient.has(billing.clientId)) latestByClient.set(billing.clientId, billing);
    });
  return [...latestByClient.values()];
}

function dashboardNotifications() {
  const overdueServices = state.services
    .filter(isOverdueService)
    .sort((a, b) => serviceAgeHours(b) - serviceAgeHours(a));
  const overdueBillings = currentBillings()
    .filter(isBillingOverdue)
    .sort((a, b) => billingAgeDays(b) - billingAgeDays(a));
  return { overdueServices, overdueBillings };
}

function setMobileMenuOpen(open) {
  document.body.classList.toggle("mobile-menu-open", open);
  const button = document.getElementById("mobileMenuButton");
  if (!button) return;
  button.setAttribute("aria-expanded", String(open));
  button.setAttribute("aria-label", open ? "Fechar menu" : "Abrir menu");
  const icon = button.querySelector("span");
  if (icon) icon.textContent = open ? "×" : "☰";
}

function showView(viewId) {
  setMobileMenuOpen(false);
  document.querySelectorAll(".view, .tab, .mobile-bottom-nav-button").forEach((element) => element.classList.remove("active"));
  document.getElementById(viewId).classList.add("active");
  const clientViews = ["clients", "catalog", "services", "requests"];
  const financeViews = ["payments", "paymentMethods", "billing", "financeSummary"];
  const mainView = clientViews.includes(viewId) ? "services" : financeViews.includes(viewId) ? "payments" : viewId;
  document.querySelectorAll(`[data-view="${mainView}"]`).forEach((element) => element.classList.add("active"));
  document.querySelectorAll("[data-client-view]").forEach((button) => {
    const target = button.dataset.clientView;
    button.classList.toggle("active", target === viewId);
  });
  document.querySelectorAll(".finance-area-tabs [data-client-view]").forEach((button) => {
    const target = button.dataset.clientView;
    button.classList.toggle("active", target === viewId);
  });
}

function applyNotificationDeepLink() {
  if (!remoteReady) return;
  const raw = location.hash.replace(/^#/, "");
  if (!raw) return;
  const separatorIndex = raw.indexOf(":");
  const target = separatorIndex === -1 ? raw : raw.slice(0, separatorIndex);
  const detailId = separatorIndex === -1 ? null : raw.slice(separatorIndex + 1);
  if (!target || !document.getElementById(target)) return;
  showView(target);
  if (detailId && target === "services") openServiceQuickView(detailId);
  history.replaceState(null, "", location.pathname + location.search);
}

function emptyMarkup() {
  return document.getElementById("emptyTemplate").innerHTML;
}

function searchableText(...values) {
  return values.join(" ")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function matchesSearch(search, ...values) {
  return !search || searchableText(...values).includes(searchableText(search));
}

function clientOptionLabel(client) {
  return client?.name || "";
}

function catalogOptionLabel(item) {
  return item?.code ? `${item.code} - ${item.name}` : item?.name || "";
}

function catalogPriceForClient(catalogItem, client) {
  return Number(catalogItem?.prices?.[client?.priceGroup] || 0);
}

function itemByExactLabel(items, value, labelBuilder) {
  const normalized = searchableText(value);
  return items.find((item) => searchableText(labelBuilder(item)) === normalized)
    || items.find((item) => searchableText(item.name) === normalized)
    || items.find((item) => item.code && searchableText(item.code) === normalized);
}

function uniqueClientMatch(value) {
  const exact = itemByExactLabel(state.clients, value, clientOptionLabel);
  if (exact) return exact;
  const matches = state.clients.filter((client) => matchesSearch(value, client.name));
  return matches.length === 1 ? matches[0] : null;
}

function supplierOptionLabel(supplier) {
  return supplier?.name || "";
}

function uniqueSupplierMatch(value) {
  const exact = itemByExactLabel(state.suppliers, value, supplierOptionLabel);
  if (exact) return exact;
  const matches = state.suppliers.filter((supplier) => matchesSearch(value, supplier.name));
  return matches.length === 1 ? matches[0] : null;
}

function formatDate(value) {
  return value ? value.split("-").reverse().join("/") : "-";
}

// Mascara progressiva de CPF/CNPJ enquanto digita: ate 11 digitos vira CPF
// (000.000.000-00), a partir do 12o digito vira CNPJ (00.000.000/0000-00).
// Sempre recalcula a partir dos digitos puros (ignora o que ja estava
// formatado), entao funciona tanto digitando quanto colando o numero.
function formatCpfCnpjInput(value) {
  const digits = String(value || "").replace(/\D/g, "").slice(0, 14);
  if (digits.length <= 11) {
    return digits
      .replace(/(\d{3})(\d)/, "$1.$2")
      .replace(/(\d{3})(\d)/, "$1.$2")
      .replace(/(\d{3})(\d{1,2})$/, "$1-$2");
  }
  return digits
    .replace(/(\d{2})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d)/, "$1/$2")
    .replace(/(\d{4})(\d{1,2})$/, "$1-$2");
}

function renderSelects() {
  const clientDatalistOptions = [...state.clients]
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))
    .map((client) => `<option value="${escapeHtml(clientOptionLabel(client))}"></option>`)
    .join("");
  document.getElementById("serviceClientOptions").innerHTML = clientDatalistOptions;
  document.getElementById("serviceClientFilterOptions").innerHTML = clientDatalistOptions;
  updateServiceRequesterOptions();
  document.getElementById("serviceCatalogOptions").innerHTML = [...state.catalog]
    .sort((a, b) => (Number(a.code) || 999999) - (Number(b.code) || 999999)
      || a.name.localeCompare(b.name, "pt-BR"))
    .map((item) => `<option value="${escapeHtml(catalogOptionLabel(item))}"></option>`)
    .join("");

  const priceGroupSelect = document.querySelector('#clientForm select[name="priceGroup"]');
  const selectedPriceGroup = priceGroupSelect.value;
  priceGroupSelect.innerHTML = `<option value="">Selecione</option>${state.priceTables
    .map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`)
    .join("")}`;
  priceGroupSelect.value = selectedPriceGroup;

  const paymentMethodSelect = document.querySelector('#paymentForm select[name="method"]');
  const selectedPaymentMethod = paymentMethodSelect.value;
  paymentMethodSelect.innerHTML = `<option value="">Não informada</option>${state.paymentMethods
    .filter((method) => method.active)
    .map((method) => `<option value="${escapeHtml(method.name)}">${escapeHtml(method.name)}</option>`)
    .join("")}`;
  paymentMethodSelect.value = selectedPaymentMethod;
}

function updateServiceRequesterOptions() {
  const form = document.getElementById("serviceForm");
  const datalist = document.getElementById("serviceRequesterOptions");
  if (!form || !datalist) return;
  const clientId = form.elements.clientId.value;
  datalist.innerHTML = requestersForClient(clientId)
    .map((item) => `<option value="${escapeHtml(item.name)}"></option>`)
    .join("");
}

function toggleServiceRequesterSection() {
  const form = document.getElementById("serviceForm");
  const enabled = Boolean(form.elements.hasRequester?.checked);
  document.getElementById("serviceRequesterSection")?.classList.toggle("hidden", !enabled);
  if (!enabled) form.elements.requestedBy.value = "";
}

function renderCatalog() {
  const target = document.getElementById("catalogTable");
  const search = document.getElementById("catalogSearch").value.trim();
  const items = state.catalog.filter((item) => matchesSearch(search, item.code, item.name));
  const header = state.priceTables.map((name) => `<th>${escapeHtml(name)}</th>`).join("");
  const rows = items.length ? items
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))
    .map((item) => `
      <tr>
        <td>${item.code ? `<span class="catalog-code-badge">${escapeHtml(item.code)}</span>` : ""}<strong class="catalog-service-name">${escapeHtml(item.name)}</strong></td>
        ${state.priceTables.map((name) => `<td>${money.format(item.prices[name] || 0)}</td>`).join("")}
        <td><div class="row-actions">
          <button class="table-action" data-edit-catalog="${item.id}">Editar</button>
          <button class="table-action danger" data-delete-catalog="${item.id}">Excluir</button>
        </div></td>
      </tr>`)
    .join("") : `<tr><td colspan="${state.priceTables.length + 2}">${emptyMarkup()}</td></tr>`;
  target.innerHTML = `<div class="catalog-table-wrap"><table class="catalog-table">
    <thead><tr><th>Serviço</th>${header}<th>Ações</th></tr></thead>
    <tbody>${rows}</tbody>
  </table></div>`;
}

function renderPriceTables() {
  const target = document.getElementById("priceTableList");
  const search = document.getElementById("priceTableSearch").value.trim();
  const items = state.priceTables.filter((name) => matchesSearch(search, name));
  target.innerHTML = items.length ? items.map((name) => {
    const clients = state.clients.filter((client) => client.priceGroup === name).length;
    return `<article class="price-table-card ${clients ? "price-table-card-active" : ""}">
      <h3>${escapeHtml(name)}</h3>
      <span class="price-table-card-count">${clients} cliente(s) usando esta tabela</span>
      <div class="card-actions">
        <button class="table-action" data-edit-table="${escapeHtml(name)}">Editar</button>
        <button class="table-action danger" data-delete-table="${escapeHtml(name)}">Excluir</button>
      </div>
    </article>`;
  }).join("") : emptyMarkup();
}

function renderDashboard() {
  const serviceTotal = state.services.filter((item) => item.status !== "Cancelado")
    .reduce((sum, item) => sum + item.amount, 0);
  const paymentTotal = state.payments.reduce((sum, item) => sum + item.amount, 0);
  document.getElementById("totalOpen").textContent = money.format(serviceTotal - paymentTotal);
  document.getElementById("clientCount").textContent = state.clients.length;
  document.getElementById("serviceTotal").textContent = money.format(serviceTotal);
  document.getElementById("paymentTotal").textContent = money.format(paymentTotal);
  const pending = state.services.filter((item) => item.status === "A fazer" && !item.isSecondary);
  const overdue = state.services.filter((item) => !item.isSecondary && isOverdueService(item));
  const alertPanel = document.getElementById("serviceAlertPanel");
  alertPanel.classList.toggle("has-alerts", overdue.length > 0);
  alertPanel.innerHTML = `
    <div class="panel-title">
      <div><span class="eyebrow">Alertas operacionais</span><h2>Serviços pendentes</h2></div>
      <button class="table-action" data-open-view="services">Ver lançamentos</button>
    </div>
    <div class="alert-summary">
      <article><span>A fazer</span><strong>${pending.length}</strong></article>
      <article class="${overdue.length ? "alert-danger" : ""}"><span>Acima de 24h</span><strong>${overdue.length}</strong></article>
    </div>
    ${overdue.length ? `<div class="alert-list">${overdue.slice(0, 5).map((item) => `
      <div><strong>${escapeHtml(clientById(item.clientId)?.name || "")}: ${escapeHtml(item.description)}</strong><span>${escapeHtml(item.reference || "Sem referência")} · ${formatServiceAge(item)}</span></div>`).join("")}</div>` : `<p class="meta">Nenhum serviço ultrapassou 24 horas.</p>`}`;

  const billings = currentBillings().map((billing) => ({
    ...billing,
    openAmount: billingOpenAmount(billing),
    ageDays: billingAgeDays(billing),
    overdueDays: daysPastBillingPeriod(billing),
    currentStatus: billingCurrentStatus(billing)
  }));
  const openBillings = billings.filter((billing) => billing.openAmount > 0);
  const overdueBillings = openBillings.filter(isBillingOverdue);
  const openTotal = openBillings.reduce((sum, billing) => sum + billing.openAmount, 0);
  const overdueTotal = overdueBillings.reduce((sum, billing) => sum + billing.openAmount, 0);
  const billingAlertPanel = document.getElementById("billingAlertPanel");
  billingAlertPanel.classList.toggle("has-alerts", overdueBillings.length > 0);
  billingAlertPanel.innerHTML = `
    <div class="panel-title">
      <div><span class="eyebrow">Alertas financeiros</span><h2>Cobranças em aberto</h2></div>
      <button class="table-action" data-payment-dashboard-filter="open">Ver cobranças</button>
    </div>
    <div class="alert-summary finance-alert-summary">
      <article><span>Em aberto</span><strong>${money.format(openTotal)}</strong><small>${openBillings.length} cliente(s)</small></article>
      <article class="${overdueBillings.length ? "alert-danger" : ""}"><span>Em atraso</span><strong>${money.format(overdueTotal)}</strong><small>${overdueBillings.length} cobrança(s)</small></article>
    </div>
    ${overdueBillings.length ? `<div class="alert-list">${overdueBillings.slice(0, 5).map((billing) => `
      <div><strong>${escapeHtml(clientById(billing.clientId)?.name || "")}</strong><span>${money.format(billing.openAmount)} · ${billing.overdueDays} dia(s) de atraso</span></div>`).join("")}</div>
      <button class="table-action alert-link" data-payment-dashboard-filter="overdue">Ver todas as atrasadas</button>`
    : `<p class="meta">Nenhuma cobrança está em atraso.</p>`}`;

  const dateKeys = recentDateKeys(7);
  const dailyPayments = dateKeys.map((date) => ({
    date,
    amount: state.payments
      .filter((payment) => payment.date === date)
      .reduce((sum, payment) => sum + Number(payment.amount), 0)
  }));
  const recentTotal = dailyPayments.reduce((sum, day) => sum + day.amount, 0);
  const dailyMaximum = Math.max(...dailyPayments.map((day) => day.amount), 1);
  document.getElementById("recentPaymentTotal").textContent = money.format(recentTotal);
  document.getElementById("paymentChart").innerHTML = dailyPayments.map((day) => {
    const height = day.amount ? Math.max(8, Math.round((day.amount / dailyMaximum) * 100)) : 2;
    const label = new Intl.DateTimeFormat("pt-BR", { weekday: "short" })
      .format(new Date(`${day.date}T12:00:00`))
      .replace(".", "");
    return `<div class="bar-column" title="${formatDate(day.date)}: ${money.format(day.amount)}">
      <span>${day.amount ? money.format(day.amount) : "—"}</span>
      <div class="bar-track"><i style="height:${height}%"></i></div>
      <strong>${label}</strong>
    </div>`;
  }).join("");

  const paidCount = billings.filter((billing) => billing.currentStatus === "Paga").length;
  const partialCount = billings.filter((billing) => billing.currentStatus === "Parcial").length;
  const openCount = billings.filter((billing) => billing.currentStatus === "Aberta").length;
  const billingCount = paidCount + partialCount + openCount;
  const paidDegrees = billingCount ? (paidCount / billingCount) * 360 : 0;
  const partialDegrees = billingCount ? (partialCount / billingCount) * 360 : 0;
  document.getElementById("billingStatusChart").innerHTML = `
    <div class="donut-chart" style="--paid:${paidDegrees}deg;--partial:${paidDegrees + partialDegrees}deg">
      <div><strong>${billingCount}</strong><span>cobranças</span></div>
    </div>
    <div class="chart-legend">
      <button data-payment-dashboard-filter="paid"><i class="legend-paid"></i><span>Pagas</span><strong>${paidCount}</strong></button>
      <button data-payment-dashboard-filter="open"><i class="legend-partial"></i><span>Parciais</span><strong>${partialCount}</strong></button>
      <button data-payment-dashboard-filter="open"><i class="legend-open"></i><span>Em aberto</span><strong>${openCount}</strong></button>
    </div>`;
  const list = document.getElementById("accountList");
  list.innerHTML = state.clients.length ? state.clients.map((client) => {
    const balance = clientCurrentBalance(client.id);
    const count = state.services.filter((item) => item.clientId === client.id && !item.isSecondary).length;
    return `<div class="account-row">
      <div><strong>${escapeHtml(client.name)}</strong><span class="meta">${escapeHtml(client.priceGroup)}</span></div>
      <span class="meta">${count} serviço(s)</span>
      <strong class="amount ${balance < 0 ? "negative" : ""}">${money.format(balance)}</strong>
    </div>`;
  }).join("") : emptyMarkup();
}

function servicesFor(range) {
  return state.services.filter((item) => item.status !== "Cancelado" && inPeriod(item.date, range));
}

// A payment linked to a billing belongs to that billing's operational period.
// This prevents a late payment from looking like credit in a later week.
function paymentsAppliedFor(range) {
  return state.payments.filter((item) => {
    if (!item.billingId) return inPeriod(item.date, range);
    const billing = state.billings.find((entry) => entry.id === item.billingId);
    return Boolean(billing && billing.status !== "Cancelada" && inPeriod(billing.endDate, range));
  });
}

function paymentsReceivedFor(range) {
  return state.payments.filter((item) => inPeriod(item.date, range));
}

// Cobranca conta no periodo em que foi GERADA (createdAt), nao no fim do periodo que ela cobre:
// uma cobranca de 13-19/12 gerada em 18/12 nao e um "fechamento" da semana de 19-25/12.
function billingGeneratedDate(billing) {
  if (billing.createdAt) {
    const created = new Date(billing.createdAt);
    if (!Number.isNaN(created.getTime())) return localDateKey(created);
  }
  return billing.endDate;
}

function billingsFor(range) {
  return state.billings.filter((item) => item.status !== "Cancelada" && inPeriod(billingGeneratedDate(item), range));
}

function supplierEntriesFor(range) {
  return state.supplierEntries.filter((item) => item.status !== "Cancelado" && inPeriod(item.date, range));
}

function serviceMetrics(range) {
  const services = servicesFor(range);
  const primaryServices = services.filter((item) => !item.isSecondary);
  const supplierEntries = supplierEntriesFor(range);
  return {
    services,
    primaryServices,
    supplierEntries,
    pending: primaryServices.filter((item) => item.status === "A fazer"),
    done: primaryServices.filter((item) => item.status === "Pronto"),
    delivered: primaryServices.filter((item) => item.status === "Entregue"),
    primaryTotal: primaryServices.reduce((sum, item) => sum + Number(item.amount), 0),
    supplierTotal: supplierEntries.reduce((sum, item) => sum + Number(item.amount), 0),
    total: services.reduce((sum, item) => sum + Number(item.amount), 0)
  };
}

function financeMetrics(range) {
  const servicesTotal = servicesFor(range).reduce((sum, item) => sum + Number(item.amount), 0);
  const paymentTotal = paymentsReceivedFor(range).reduce((sum, item) => sum + Number(item.amount), 0);
  const appliedPaymentTotal = paymentsAppliedFor(range).reduce((sum, item) => sum + Number(item.amount), 0);
  return {
    servicesTotal,
    paymentTotal,
    appliedPaymentTotal,
    // Saldo do periodo = servicos lancados no periodo - pagamentos recebidos no periodo (pela data do pagamento),
    // os mesmos numeros dos cards "Servicos lancados" e "Pagamentos". Antes descontava pagamentos de cobrancas
    // cujo fim caia no periodo, trazendo recebimentos de semanas anteriores (ex.: -R$ 20.710 em 19-25/12).
    balance: servicesTotal - paymentTotal,
    billings: billingsFor(range)
  };
}

function renderDashboardV2() {
  dashboardPeriod ||= defaultPeriod();
  const week = currentOperationalWeek();
  const period = dashboardPeriod;
  const isOperationalWeek = period.startDate === week.startDate && period.endDate === week.endDate;
  document.getElementById("dashboardStartDate").value = period.startDate;
  document.getElementById("dashboardEndDate").value = period.endDate;
  document.getElementById("dashboardServicesCards").classList.toggle("hidden", activeDashboardTab !== "services");
  document.getElementById("dashboardServicesCharts").classList.toggle("hidden", activeDashboardTab !== "services");
  document.getElementById("dashboardFinanceCards").classList.toggle("hidden", activeDashboardTab !== "finance");
  document.getElementById("dashboardFinanceCharts").classList.toggle("hidden", activeDashboardTab !== "finance");
  document.getElementById("dashboardFinanceSummary").classList.toggle("hidden", activeDashboardTab !== "finance");
  document.querySelectorAll("[data-dashboard-week-block]").forEach((element) => {
    element.classList.toggle("hidden", !isOperationalWeek);
  });
  document.querySelectorAll("[data-dashboard-period-block]").forEach((element) => {
    element.classList.toggle("hidden", isOperationalWeek);
  });
  document.querySelectorAll("[data-dashboard-tab]").forEach((button) => {
    button.classList.toggle("active", button.dataset.dashboardTab === activeDashboardTab);
  });

  const serviceCards = (metrics) => {
    const card = (label, items, className, statusValue) => `
      <article class="metric-card dashboard-status-card ${className}" data-service-status-shortcut="${statusValue}" role="button" tabindex="0" title="Ver estes lançamentos">
        <span>${label}</span><strong>${items.length}</strong>
        <small>${money.format(items.reduce((sum, item) => sum + Number(item.amount), 0))}</small>
      </article>`;
    return `${card("A fazer", metrics.pending, "metric-pending", "A fazer")}
      ${card("Feitos", metrics.done, "metric-done", "Pronto")}
      ${card("Entregues", metrics.delivered, "metric-delivered", "Entregue")}
      <article class="metric-card metric-supplier" data-open-view="suppliers" role="button" tabindex="0" title="Ver fornecedores"><span>Serviços Fornecedores</span><strong>${metrics.supplierEntries.length}</strong><small>${money.format(metrics.supplierTotal)}</small></article>
      <article class="metric-card metric-main" data-service-status-shortcut="" role="button" tabindex="0" title="Ver lançamentos"><span>Total de serviços</span><strong>${metrics.primaryServices.length}</strong><small>${money.format(metrics.primaryTotal)}</small></article>`;
  };

  const weekServices = serviceMetrics(week);
  const periodServices = serviceMetrics(period);
  document.getElementById("serviceWeekLabel").textContent = periodLabel(week);
  document.getElementById("servicePeriodLabel").textContent = periodLabel(period);
  document.getElementById("serviceWeekCards").innerHTML = serviceCards(weekServices);
  document.getElementById("servicePeriodCards").innerHTML = serviceCards(periodServices);

  const statusTotal = periodServices.primaryServices.length || 1;
  const pendingDegrees = periodServices.pending.length / statusTotal * 360;
  const doneDegrees = periodServices.done.length / statusTotal * 360;
  document.getElementById("serviceStatusDashboardChart").innerHTML = `
    <div class="donut-chart service-donut" style="--pending:${pendingDegrees}deg;--done:${pendingDegrees + doneDegrees}deg">
      <div><strong>${periodServices.primaryServices.length}</strong><span>serviços</span></div>
    </div>
    <div class="chart-legend">
      <button><i class="legend-service-pending"></i><span>A fazer</span><strong>${periodServices.pending.length}</strong></button>
      <button><i class="legend-service-done"></i><span>Feitos</span><strong>${periodServices.done.length}</strong></button>
      <button><i class="legend-service-delivered"></i><span>Entregues</span><strong>${periodServices.delivered.length}</strong></button>
    </div>`;

  const volumeDates = dateKeysBetween(period.startDate, period.endDate, 31);
  const dailyVolumes = volumeDates.map((date) => ({
    date,
    count: periodServices.primaryServices.filter((item) => item.date === date).length
  }));
  const volumeMaximum = Math.max(...dailyVolumes.map((item) => item.count), 1);
  document.getElementById("serviceVolumeChart").innerHTML = dailyVolumes.map((item) => `
    <div class="horizontal-bar" title="${formatDate(item.date)}: ${item.count} serviço(s)">
      <span>${item.date.slice(8, 10)}</span>
      <div><i style="width:${item.count ? Math.max(5, item.count / volumeMaximum * 100) : 1}%"></i></div>
      <strong>${item.count}</strong>
    </div>`).join("") || `<p class="meta">Nenhum serviço no período.</p>`;

  const clientVolumes = state.clients.map((client) => {
    const services = periodServices.services.filter((item) => item.clientId === client.id);
    const primaryServices = services.filter((item) => !item.isSecondary);
    return {
      client,
      count: primaryServices.length,
      amount: services.reduce((sum, item) => sum + Number(item.amount), 0)
    };
  }).filter((item) => item.count).sort((a, b) => b.count - a.count || b.amount - a.amount);
  const maximumClientVolume = Math.max(...clientVolumes.map((item) => item.count), 1);
  document.getElementById("serviceClientRanking").innerHTML = clientVolumes.length
    ? clientVolumes.map((item, index) => `
      <article class="ranking-row">
        <span class="ranking-position">${index + 1}</span>
        <div><strong>${escapeHtml(item.client.name)}</strong><div class="ranking-track"><i style="width:${item.count / maximumClientVolume * 100}%"></i></div></div>
        <span>${item.count} serviço(s)</span><strong>${money.format(item.amount)}</strong>
      </article>`).join("")
    : `<p class="meta">Nenhum serviço no período selecionado.</p>`;

  const pending = state.services.filter((item) => item.status === "A fazer" && !item.isSecondary);
  const overdue = state.services.filter((item) => !item.isSecondary && isOverdueService(item));
  const serviceAlertPanel = document.getElementById("serviceAlertPanel");
  serviceAlertPanel.classList.toggle("has-alerts", overdue.length > 0);
  serviceAlertPanel.innerHTML = `
    <div class="panel-title"><div><span class="eyebrow">Alertas operacionais</span><h2>Serviços pendentes</h2></div><button class="table-action" data-open-view="services">Ver lançamentos</button></div>
    <div class="alert-summary"><article><span>A fazer</span><strong>${pending.length}</strong></article><article class="${overdue.length ? "alert-danger" : ""}"><span>Acima de 24h</span><strong>${overdue.length}</strong></article></div>
    ${overdue.length ? `<div class="alert-list">${overdue.slice(0, 5).map((item) => `<div><strong>${escapeHtml(clientById(item.clientId)?.name || "")}: ${escapeHtml(item.description)}</strong><span>${escapeHtml(item.reference || "Sem referência")} · ${formatServiceAge(item)}</span></div>`).join("")}</div>` : `<p class="meta">Nenhum serviço ultrapassou 24 horas.</p>`}`;

  const financeCards = (metrics) => `
    <article class="metric-card metric-main" data-open-view="payments" role="button" tabindex="0" title="Abrir Pagamentos"><span>Saldo do período</span><strong>${money.format(metrics.balance)}</strong><small>Serviços menos baixas deste período</small></article>
    <article class="metric-card" data-open-view="services" role="button" tabindex="0" title="Abrir Lançamentos"><span>Serviços lançados</span><strong>${money.format(metrics.servicesTotal)}</strong><small>Produção no período</small></article>
    <article class="metric-card" data-open-view="payments" role="button" tabindex="0" title="Abrir Pagamentos"><span>Pagamentos</span><strong>${money.format(metrics.paymentTotal)}</strong><small>Recebimentos no período</small></article>
    <article class="metric-card" data-open-view="billing" role="button" tabindex="0" title="Abrir Cobranças"><span>Cobranças geradas</span><strong>${metrics.billings.length}</strong><small>Fechamentos no período</small></article>`;
  document.getElementById("financeWeekLabel").textContent = periodLabel(week);
  document.getElementById("financePeriodLabel").textContent = periodLabel(period);
  document.getElementById("financeWeekCards").innerHTML = financeCards(financeMetrics(week));
  document.getElementById("financePeriodCards").innerHTML = financeCards(financeMetrics(period));

  const paymentDates = dateKeysBetween(period.startDate, period.endDate, 31);
  const dailyPayments = paymentDates.map((date) => ({
    date,
    amount: paymentsReceivedFor(period).filter((payment) => payment.date === date)
      .reduce((sum, payment) => sum + Number(payment.amount), 0)
  }));
  const recentTotal = dailyPayments.reduce((sum, item) => sum + item.amount, 0);
  const paymentMaximum = Math.max(...dailyPayments.map((item) => item.amount), 1);
  document.getElementById("recentPaymentTotal").textContent = money.format(recentTotal);
  document.getElementById("paymentChart").style.setProperty("--bar-count", String(Math.max(dailyPayments.length, 1)));
  document.getElementById("paymentChart").innerHTML = dailyPayments.map((item) => {
    const height = item.amount ? Math.max(8, item.amount / paymentMaximum * 100) : 2;
    return `<div class="bar-column" title="${formatDate(item.date)}: ${money.format(item.amount)}"><span>${item.amount ? money.format(item.amount) : "—"}</span><div class="bar-track"><i style="height:${height}%"></i></div><strong>${item.date.slice(8, 10)}</strong></div>`;
  }).join("");

  const periodBillings = billingsFor(period).map((billing) => ({
    ...billing,
    currentStatus: billingCurrentStatus(billing),
    openAmount: billingOpenAmount(billing)
  }));
  const paidCount = periodBillings.filter((item) => item.currentStatus === "Paga").length;
  const partialCount = periodBillings.filter((item) => item.currentStatus === "Parcial").length;
  const openCount = periodBillings.filter((item) => item.currentStatus === "Aberta").length;
  const billingCount = paidCount + partialCount + openCount || 1;
  const paidDegrees = paidCount / billingCount * 360;
  const partialDegrees = partialCount / billingCount * 360;
  document.getElementById("billingStatusChart").innerHTML = `
    <div class="donut-chart" style="--paid:${paidDegrees}deg;--partial:${paidDegrees + partialDegrees}deg"><div><strong>${periodBillings.length}</strong><span>cobranças</span></div></div>
    <div class="chart-legend"><button data-payment-dashboard-filter="paid"><i class="legend-paid"></i><span>Pagas</span><strong>${paidCount}</strong></button><button data-payment-dashboard-filter="open"><i class="legend-partial"></i><span>Parciais</span><strong>${partialCount}</strong></button><button data-payment-dashboard-filter="open"><i class="legend-open"></i><span>Em aberto</span><strong>${openCount}</strong></button></div>`;

  const openBillings = currentBillings().map((billing) => ({ ...billing, openAmount: billingOpenAmount(billing), ageDays: billingAgeDays(billing) }))
    .filter((billing) => billing.openAmount > 0);
  const overdueBillings = openBillings.filter(isBillingOverdue);
  const billingAlertPanel = document.getElementById("billingAlertPanel");
  billingAlertPanel.classList.toggle("has-alerts", overdueBillings.length > 0);
  billingAlertPanel.innerHTML = `
    <div class="panel-title"><div><span class="eyebrow">Alertas financeiros</span><h2>Cobranças em aberto</h2></div><button class="table-action" data-payment-dashboard-filter="open">Ver pagamentos</button></div>
    <div class="alert-summary finance-alert-summary"><article><span>Em aberto</span><strong>${money.format(openBillings.reduce((sum, item) => sum + item.openAmount, 0))}</strong><small>${openBillings.length} cobrança(s)</small></article><article class="${overdueBillings.length ? "alert-danger" : ""}"><span>Em atraso</span><strong>${money.format(overdueBillings.reduce((sum, item) => sum + item.openAmount, 0))}</strong><small>${overdueBillings.length} cobrança(s)</small></article></div>`;

  // Mesma conta do Resumo por cliente (saldo anterior + consumo - pago no periodo): antes era
  // so consumo - pagamentos "aplicados", que mostrava credito falso quando o cliente pagava
  // dentro do periodo uma cobranca anterior/que atravessa o inicio do periodo.
  const periodAccounts = state.clients.map((client) => {
    const previousAmount = previousBalanceFor(client.id, period.startDate);
    const serviceAmount = periodServices.services.filter((item) => item.clientId === client.id)
      .reduce((sum, item) => sum + Number(item.amount), 0);
    const paymentAmount = paymentsReceivedFor(period).filter((item) => item.clientId === client.id)
      .reduce((sum, item) => sum + Number(item.amount), 0);
    return { client, previousAmount, serviceAmount, paymentAmount, balance: previousAmount + serviceAmount - paymentAmount };
  }).filter((item) => item.previousAmount || item.serviceAmount || item.paymentAmount).sort((a, b) => b.balance - a.balance);
  document.getElementById("accountList").innerHTML = periodAccounts.length ? periodAccounts.map((item) => `
    <div class="account-row"><div><strong>${escapeHtml(item.client.name)}</strong><span class="meta">${escapeHtml(item.client.priceGroup)}</span></div><span class="meta">Anterior ${money.format(item.previousAmount)} · consumo ${money.format(item.serviceAmount)} / pago ${money.format(item.paymentAmount)}</span><strong class="amount ${item.balance < 0 ? "negative" : ""}">${money.format(item.balance)}</strong></div>`).join("") : emptyMarkup();

  renderDashboardAttention();
  renderDashboardFinanceSummary();
}

function renderDashboardAttention() {
  const strip = document.getElementById("dashboardAttention");
  if (!strip) return;
  const overdueBillings = currentBillings().filter(isBillingOverdue);
  const overdueTotal = overdueBillings.reduce((sum, billing) => sum + billingOpenAmount(billing), 0);
  const lateServices = state.services.filter(isOverdueService);
  const newRequests = (state.serviceRequests || []).filter((item) => item.status === "Novo");
  const chips = [];
  if (overdueBillings.length) {
    chips.push(`<button type="button" class="attention-chip attention-danger" data-attention="overdue-billings">
      <strong>${overdueBillings.length}</strong> cobrança(s) atrasada(s) · ${money.format(overdueTotal)}</button>`);
  }
  if (lateServices.length) {
    chips.push(`<button type="button" class="attention-chip attention-warning" data-attention="overdue-services">
      <strong>${lateServices.length}</strong> serviço(s) há mais de 24h</button>`);
  }
  if (newRequests.length) {
    chips.push(`<button type="button" class="attention-chip attention-info" data-attention="new-requests">
      <strong>${newRequests.length}</strong> pedido(s) novo(s) de cliente</button>`);
  }
  strip.classList.toggle("hidden", !chips.length);
  strip.innerHTML = chips.length ? `<span class="attention-strip-label">Precisa de atenção</span>${chips.join("")}` : "";
}

function renderDashboardFinanceSummary() {
  const strip = document.getElementById("dashboardFinanceSummary");
  if (!strip) return;
  const openBillings = currentBillings().filter((billing) => billingOpenAmount(billing) > 0);
  const openTotal = openBillings.reduce((sum, billing) => sum + billingOpenAmount(billing), 0);
  const overdueTotal = openBillings.filter(isBillingOverdue).reduce((sum, billing) => sum + billingOpenAmount(billing), 0);
  const today = localDateKey(new Date());
  const receivedToday = state.payments
    .filter((payment) => payment.date === today)
    .reduce((sum, payment) => sum + Number(payment.amount), 0);
  strip.innerHTML = `
    <button type="button" data-payment-dashboard-filter="open" title="Abrir cobranças"><span>Em aberto</span><strong>${money.format(openTotal)}</strong></button>
    <button type="button" class="${overdueTotal > 0 ? "summary-danger" : ""}" data-attention="overdue-billings" title="Ver cobranças atrasadas"><span>Atrasado</span><strong>${money.format(overdueTotal)}</strong></button>
    <button type="button" class="summary-received" data-open-view="payments" title="Abrir Pagamentos"><span>Recebido hoje</span><strong>${money.format(receivedToday)}</strong></button>`;
}

function alertKey(item) {
  return `${item.type}:${item.id}`;
}

function activeAlertItems() {
  const { overdueServices, overdueBillings } = dashboardNotifications();
  const pendingRequests = (state.serviceRequests || []).filter((item) => item.status === "Novo");
  return [
    ...overdueServices.map((service) => ({
      id: service.id,
      type: "service",
      title: `${clientById(service.clientId)?.name || "Cliente"}: ${service.description}`,
      detail: `${formatServiceAge(service)} - ${service.reference || "Sem referência"}`
    })),
    ...overdueBillings.map((billing) => ({
      id: billing.id,
      type: "billing",
      title: `Cobrança de ${clientById(billing.clientId)?.name || "Cliente"}`,
      detail: `${money.format(billingOpenAmount(billing))} - ${daysPastBillingPeriod(billing)} dia(s) de atraso`
    })),
    ...pendingRequests.slice(0, 20).map((request) => ({
      id: request.id,
      type: "request",
      title: `Pedido de ${clientById(request.clientId)?.name || "Cliente"}`,
      detail: `${request.references?.length || 0} referência(s) - ${request.serviceName || "Serviço"}`
    }))
  ];
}

function archivedAlertByKey(key) {
  return alertMessages.find((item) => item.key === key);
}

function archiveAlert(item) {
  const key = alertKey(item);
  if (!archivedAlertByKey(key)) {
    alertMessages.unshift({
      key,
      type: item.type,
      title: item.title,
      detail: item.detail,
      archivedAt: new Date().toISOString()
    });
    saveAlertMessages();
  }
}

// Dados da Central de alertas (a tela antiga e a versao React leem daqui).
function notificationPanelData() {
  const alerts = activeAlertItems();
  const visibleAlerts = alerts.filter((item) => !archivedAlertByKey(alertKey(item)));
  const today = new Date().toISOString().slice(0, 10);
  const receivedToday = state.payments
    .filter((payment) => payment.date === today)
    .reduce((sum, payment) => sum + Number(payment.amount), 0);
  const openTotal = currentBillings()
    .reduce((sum, billing) => sum + billingOpenAmount(billing), 0);
  const archived = alertMessages.filter((item) => !item.deletedAt).slice(0, 30);
  return {
    receivedToday,
    openTotal,
    alerts: visibleAlerts.map((item) => ({ key: alertKey(item), type: item.type, title: item.title, detail: item.detail })),
    archived: archived.map((item) => ({ key: item.key, title: item.title, detail: item.detail, archivedAt: item.archivedAt }))
  };
}

function markAlertRead(key) {
  const item = activeAlertItems().find((alert) => alertKey(alert) === key);
  if (item) archiveAlert(item);
  renderNotifications();
}

function deleteAlertMessage(key) {
  const message = alertMessages.find((item) => item.key === key);
  if (message) message.deletedAt = new Date().toISOString();
  saveAlertMessages();
  renderNotifications();
}

// Leva para a tela do alerta (o chamador fecha a janela antes).
function openAlertTarget(type) {
  if (type === "service") {
    document.getElementById("serviceStatusFilter").value = "A fazer";
    showView("services");
    renderServices();
  } else if (type === "request") {
    document.getElementById("requestStatusFilter").value = "Novo";
    showView("requests");
    renderServiceRequests();
  } else {
    billingOverdueOnly = true;
    document.getElementById("billingOverdueStartFilter").value = "";
    document.getElementById("billingOverdueEndFilter").value = "";
    showView("billing");
    renderBillings();
  }
}

function renderNotifications() {
  const alerts = activeAlertItems();
  const visibleAlerts = alerts.filter((item) => !archivedAlertByKey(alertKey(item)));
  const alertCount = visibleAlerts.length;
  const { receivedToday, openTotal } = notificationPanelData();
  const count = document.getElementById("notificationCount");
  count.textContent = alertCount > 99 ? "99+" : String(alertCount);
  count.classList.toggle("hidden", alertCount === 0);
  document.getElementById("notificationButton").classList.toggle("has-alerts", alertCount > 0);
  document.getElementById("notificationDailySummary").innerHTML = `
    <article><span>Recebido hoje</span><strong>${money.format(receivedToday)}</strong></article>
    <article><span>Total em aberto</span><strong>${money.format(openTotal)}</strong></article>`;

  document.getElementById("notificationList").innerHTML = visibleAlerts.length ? visibleAlerts.map((item) => `
    <article class="notification-item notification-${item.type}">
      <i></i>
      <span><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.detail)}</small></span>
      <div class="notification-actions">
        <button class="table-action" data-notification-target="${item.type}">Ver</button>
        <button class="table-action" data-read-alert="${escapeHtml(alertKey(item))}">Marcar como lida</button>
      </div>
    </article>`).join("") : `
    <div class="notification-empty">
      <strong>Tudo em dia.</strong>
      <span>Nao ha alertas pendentes.</span>
    </div>`;

  const archivedMessages = alertMessages.filter((item) => !item.deletedAt);
  document.getElementById("notificationArchive").innerHTML = archivedMessages.length ? archivedMessages.slice(0, 30).map((item) => `
    <article class="notification-archive-item">
      <span><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.detail)} - ${new Date(item.archivedAt).toLocaleString("pt-BR")}</small></span>
      <button class="table-action danger" data-delete-alert-message="${escapeHtml(item.key)}">Excluir</button>
    </article>`).join("") : `
    <div class="notification-empty"><strong>Sem mensagens arquivadas.</strong></div>`;
}

function renderClients() {
  const target = document.getElementById("clientList");
  const search = document.getElementById("clientSearch").value.trim();
  const items = state.clients.filter((client) =>
    matchesSearch(search, client.name, client.phone, client.priceGroup, client.document, client.email, client.city));
  target.innerHTML = items.length ? items.map((client) => {
    const balance = clientCurrentBalance(client.id);
    const clientOverdue = state.billings.some((billing) => billing.clientId === client.id && isBillingOverdue(billing));
    return `
    <article class="client-card ${clientOverdue ? "client-overdue" : ""}">
      <header class="client-card-head">
        <h3>${escapeHtml(client.name)}</h3>
        ${clientOverdue ? `<span class="client-overdue-badge">Cobrança atrasada</span>` : ""}
      </header>
      <div class="client-card-contact">
        <p class="meta">${escapeHtml(client.phone)}</p>
        ${client.document ? `<p class="meta">${escapeHtml(client.document)}</p>` : ""}
        ${client.email ? `<p class="meta">${escapeHtml(client.email)}</p>` : ""}
        ${client.city || client.state ? `<p class="meta">${escapeHtml([client.city, client.state].filter(Boolean).join(" - "))}</p>` : ""}
      </div>
      <div class="client-card-tags">
        <span class="client-card-tag client-card-tag-price">${escapeHtml(client.priceGroup)}</span>
        <span class="client-card-tag client-card-tag-frequency">${billingFrequencyLabel(client.billingFrequency)}</span>
      </div>
      <div class="client-card-balance">
        <span>Saldo atual</span>
        <strong class="${balance > 0 ? "client-balance-due" : "client-balance-clear"}">${money.format(balance)}</strong>
      </div>
      <div class="card-actions">
        <button class="table-action" data-edit-client="${client.id}">Editar</button>
        <button class="table-action" data-manage-client-requesters="${client.id}">Gerenciar solicitantes</button>
        <button class="table-action danger" data-delete-client="${client.id}">Excluir</button>
      </div>
    </article>`;
  }).join("") : emptyMarkup();
}

function serviceCardDateParts(dateStr) {
  const date = new Date(`${dateStr}T00:00:00Z`);
  return {
    day: String(date.getUTCDate()).padStart(2, "0"),
    month: cardMonthFormat.format(date).replace(".", "")
  };
}

function serviceItemMarkup(item, linked = false, complementary = []) {
  const { day, month } = serviceCardDateParts(item.date);
  const statusClass = item.status.toLowerCase().replace(" ", "-");
  const log = serviceStatusDates(item);
  const hasComplementary = !linked && complementary.length > 0;
  const tags = [
    item.requestedBy ? `<span class="service-card-tag">Solicitante: ${escapeHtml(item.requestedBy)}</span>` : "",
    item.isSecondary ? `<span class="secondary-service-label">Serviço complementar</span>` : "",
    isOverdueService(item) ? `<span class="overdue-label">${formatServiceAge(item)}</span>` : "",
    item.confirmationRequestedAt && item.status === "Pronto" ? `<span class="confirmation-label">Confirmação solicitada</span>` : "",
    item.deliveredAt ? `<span class="delivered-label">${escapeHtml(deliveredLabel(item))}</span>` : "",
    originCancelledNote(item) ? `<span class="origin-cancelled-label">${escapeHtml(originCancelledNote(item))}</span>` : "",
    hasComplementary ? `<button type="button" class="service-card-comp-toggle" data-toggle-complementary="${item.id}" aria-expanded="false"><span class="comp-toggle-arrow">▸</span>${complementary.length} serviço${complementary.length > 1 ? "s" : ""} complementar${complementary.length > 1 ? "es" : ""}</button>` : ""
  ].filter(Boolean).join("");
  return `
    <article class="timeline-item ${linked ? "linked-service-entry" : ""} ${isOverdueService(item) ? "service-overdue" : ""} ${item.isSecondary ? "secondary-service" : ""}">
      <header class="service-card-head">
        <div class="service-card-date"><strong>${day}</strong><span>${escapeHtml(month)}</span></div>
        <div class="service-card-title">
          <h3 class="service-card-description"><span class="status status-${statusClass} service-card-status-pill service-card-status-inline">${escapeHtml(serviceStatusLabel(item.status))}</span>${escapeHtml(item.description)}</h3>
          <span class="service-card-reference ref-${statusClass}">${escapeHtml(item.reference || "Sem referência")}</span>
        </div>
      </header>
      <div class="service-card-details">
        <div class="service-card-body">
          <span class="service-card-client">${escapeHtml(clientById(item.clientId)?.name || "Sem cliente")}</span>
          <strong class="service-card-amount">${money.format(item.amount)}</strong>
          <span class="status status-${statusClass} service-card-status-pill service-card-status-desktop">${escapeHtml(serviceStatusLabel(item.status))}</span>
        </div>
        ${tags ? `<div class="service-card-tags">${tags}</div>` : ""}
        ${item.status === "Cancelado" ? `<p class="cancellation-reason"><strong>Motivo:</strong> ${escapeHtml(item.cancellationReason || "Não informado")}${item.cancellationOriginalAmount !== null && item.cancellationOriginalAmount !== undefined ? ` · Valor anterior: ${money.format(item.cancellationOriginalAmount)}` : ""}</p>` : ""}
        ${log ? `<p class="service-status-dates service-card-log">${escapeHtml(log)}</p>` : ""}
      </div>
      <div class="service-actions">
        <div class="status-actions">
          ${item.status === "A fazer" ? `<button class="table-action success" data-service-status="Pronto" data-entry-id="${item.id}">Marcar feito</button>` : ""}
          ${item.status === "Pronto" ? `<button class="table-action" data-request-delivery="${item.id}">Solicitar confirmação</button>` : ""}
          ${item.status === "Pronto" ? `<button class="table-action success" data-service-status="Entregue" data-entry-id="${item.id}">Marcar entregue</button>` : ""}
          ${item.status === "Pronto" ? `<button class="table-action" data-service-status="A fazer" data-entry-id="${item.id}">Voltar para A fazer</button>` : ""}
          ${item.status === "Entregue" ? `<button class="table-action" data-service-status="Pronto" data-entry-id="${item.id}">Voltar para Feito</button>` : ""}
        </div>
        <button class="mobile-service-more" type="button" data-toggle-service-actions="${item.id}" aria-expanded="false">Mais opções</button>
        <div class="row-actions">
          ${item.status !== "Cancelado" ? `<button class="table-action" data-edit-entry="${item.id}">Editar</button><button class="table-action danger" data-cancel-entry="${item.id}">Cancelar</button>` : ""}
          <button class="table-action danger" data-delete-entry="${item.id}">Excluir</button>
        </div>
      </div>
      ${hasComplementary ? `<div class="service-card-complementary hidden" data-complementary-for="${item.id}">${complementary.map((entry) => serviceItemMarkup(entry, true)).join("")}</div>` : ""}
    </article>`;
}

function openServiceQuickView(primaryId) {
  const primary = state.services.find((item) => item.id === primaryId);
  if (!primary) return;
  const group = serviceGroupsById.get(primaryId);
  const ordered = group?.ordered || [primary];
  document.getElementById("serviceQuickViewContent").innerHTML = ordered.length > 1
    ? `<section class="linked-service-group">${ordered.map((item) => serviceItemMarkup(item, true)).join("")}</section>`
    : serviceItemMarkup(ordered[0]);
  // Compartilhar de novo com o fornecedor: servicos de fornecedor ativos ligados a este
  // lancamento (principal e complementares).
  const orderedIds = new Set(ordered.map((item) => item.id));
  const linkedSupplierEntries = state.supplierEntries
    .filter((entry) => orderedIds.has(entry.clientServiceEntryId) && entry.status !== "Cancelado");
  const shareButton = document.getElementById("serviceQuickViewShareButton");
  shareButton.dataset.entryIds = linkedSupplierEntries.map((entry) => entry.id).join(",");
  shareButton.classList.toggle("hidden", !linkedSupplierEntries.length);
  document.getElementById("serviceQuickViewDialog").showModal();
}

function renderServices() {
  updateServiceDisplayToggleButton();
  updateServiceSelectionToggleButton();
  const clientFilter = document.getElementById("serviceClientFilter").value;
  const clientNameFilter = document.getElementById("serviceClientNameFilter").value.trim();
  const statusFilter = document.getElementById("serviceStatusFilter").value;
  const startDate = document.getElementById("serviceStartDate").value;
  const endDate = document.getElementById("serviceEndDate").value;
  const search = document.getElementById("serviceSearch").value.trim();
  const searchAcrossHistory = Boolean(search) && state.services.some((item) =>
    matchesSearch(search, item.reference));
  const pendingCutoff = defaultPeriod().startDate;
  const pendingCount = state.services.filter((item) => isServicePendingBacklog(item, pendingCutoff)).length;
  const pendingTab = document.getElementById("servicePendingTab");
  if (pendingTab) {
    document.getElementById("servicePendingCount").textContent = pendingCount;
    pendingTab.classList.toggle("active", servicePendingOnly);
    pendingTab.classList.toggle("has-overdue", pendingCount > 0);
  }
  document.getElementById("serviceStartDate").classList.toggle("hidden", servicePendingOnly);
  document.getElementById("serviceEndDate").classList.toggle("hidden", servicePendingOnly);
  document.getElementById("serviceStatusFilter").classList.toggle("hidden", servicePendingOnly);
  document.getElementById("serviceEntryPeriodLabel").textContent = servicePendingOnly
    ? "Pendências de semanas/meses anteriores"
    : searchAcrossHistory
    ? "Busca por referência em todo o histórico"
    : startDate && endDate
    ? `${formatDate(startDate)} a ${formatDate(endDate)}`
    : "Todos os períodos";
  const groupKey = (item) => item.serviceGroupId
    ? `${item.serviceGroupId}:${item.reference || ""}`
    : item.id;
  const generallyEligible = state.services
    .filter((item) => !clientFilter || item.clientId === clientFilter)
    .filter((item) => !clientNameFilter || matchesSearch(clientNameFilter, clientById(item.clientId)?.name))
    .filter((item) => servicePendingOnly || searchAcrossHistory || !startDate || item.date >= startDate)
    .filter((item) => servicePendingOnly || searchAcrossHistory || !endDate || item.date <= endDate);
  const matchingItems = generallyEligible
    .filter((item) => servicePendingOnly ? isServicePendingBacklog(item, pendingCutoff) : !statusFilter || item.status === statusFilter)
    .filter((item) => matchesSearch(
      search,
      item.description,
      item.reference,
      item.requestedBy,
      clientById(item.clientId)?.name,
      serviceStatusLabel(item.status)
    ));
  const matchingGroupKeys = new Set(matchingItems.map(groupKey));
  const matchingPrimaryCount = matchingItems.filter((item) => !item.isSecondary).length;
  const resultsCountLabel = document.getElementById("serviceResultsCount");
  if (resultsCountLabel) {
    resultsCountLabel.textContent = matchingPrimaryCount
      ? `${matchingPrimaryCount} lançamento(s) encontrado(s)`
      : "Nenhum lançamento encontrado";
  }
  const groupedItems = Object.values(generallyEligible.reduce((groups, item) => {
    const key = groupKey(item);
    if (!matchingGroupKeys.has(key)) return groups;
    (groups[key] ||= []).push(item);
    return groups;
  }, {})).map((group) => {
    const primary = group.find((item) => !item.isSecondary) || group[0];
    const complementary = group.filter((item) => item.id !== primary.id);
    const ordered = primary.status === "Cancelado" && complementary.some((item) => item.status !== "Cancelado")
      ? [...complementary, primary]
      : [primary, ...complementary];
    return { primary, complementary, ordered };
  }).sort((a, b) => {
    if (servicePendingOnly) {
      return a.primary.date.localeCompare(b.primary.date)
        || String(a.primary.createdAt || "").localeCompare(String(b.primary.createdAt || ""));
    }
    const statusOrder = { "A fazer": 0, Pronto: 1, Entregue: 2, Cancelado: 3 };
    const statusDifference = (statusOrder[a.primary.status] ?? 4) - (statusOrder[b.primary.status] ?? 4);
    return statusDifference || b.primary.date.localeCompare(a.primary.date)
      || String(b.primary.createdAt || "").localeCompare(String(a.primary.createdAt || ""));
  });

  serviceGroupsById.clear();
  groupedItems.forEach((group) => serviceGroupsById.set(group.primary.id, group));

  const selectionActive = serviceSelectionMode && serviceDisplayMode === "simple";
  const visibleGroupIds = new Set(groupedItems.map((group) => group.primary.id));
  [...selectedServiceIds].forEach((id) => { if (!visibleGroupIds.has(id)) selectedServiceIds.delete(id); });

  const serviceSimpleRowMarkup = ({ primary, complementary }) => {
    const total = [primary, ...complementary].reduce((sum, item) => sum + Number(item.amount), 0);
    const fullServiceLabel = `${primary.description}${complementary.length ? ` + ${complementary.length} complementar(es)` : ""}`;
    const statusClass = primary.status.toLowerCase().replace(" ", "-");
    const statusLabel = serviceStatusLabel(primary.status);
    const statusInitial = SERVICE_SIMPLE_STATUS_INITIALS[primary.status] || statusLabel;
    return `<tr class="${isOverdueService(primary) ? "service-overdue " : ""}${serviceStatusRowClass(primary)}" data-view-entry-group="${primary.id}">
      <td>${shortDateFormat.format(new Date(`${primary.date}T00:00:00Z`))}</td>
      <td><strong class="ref-${statusClass}">${escapeHtml(primary.reference || "Sem referência")}</strong></td>
      <td class="service-simple-client">${escapeHtml(clientById(primary.clientId)?.name || "")}</td>
      <td class="service-simple-truncate">${escapeHtml(fullServiceLabel)}</td>
      <td><span class="status status-${statusClass} service-simple-full">${escapeHtml(statusLabel)}</span><span class="status status-${statusClass} service-simple-compact">${escapeHtml(statusInitial)}</span></td>
      <td class="service-simple-amount">${money.format(total)}</td>
      ${selectionActive ? `<td><input type="checkbox" data-select-entry="${primary.id}" ${selectedServiceIds.has(primary.id) ? "checked" : ""} aria-label="Selecionar"></td>` : ""}
    </tr>`;
  };

  document.getElementById("serviceList").innerHTML = !groupedItems.length
    ? emptyMarkup()
    : serviceDisplayMode === "simple"
    ? `<div class="service-simple-wrap"><table class="service-simple-table">
        <thead><tr><th>Data</th><th><span class="service-simple-full">Referência</span><span class="service-simple-compact">REF</span></th><th>Cliente</th><th>Serviço</th><th>Status</th><th>Valor</th>${selectionActive ? `<th><input type="checkbox" data-select-all-entries aria-label="Selecionar todos"></th>` : ""}</tr></thead>
        <tbody>${groupedItems.map(serviceSimpleRowMarkup).join("")}</tbody>
      </table></div>`
    : groupedItems.map(({ ordered }) => serviceItemMarkup(ordered[0], false, ordered.slice(1))).join("");
  renderServiceBulkActionsBar();
}

function renderServiceBulkActionsBar() {
  const bar = document.getElementById("serviceBulkActions");
  if (!bar) return;
  if (!serviceSelectionMode || serviceDisplayMode !== "simple" || !selectedServiceIds.size) {
    bar.classList.add("hidden");
    bar.innerHTML = "";
    return;
  }
  const selectedPrimaries = [...selectedServiceIds].map((id) => serviceGroupsById.get(id)?.primary).filter(Boolean);
  const availableTargets = new Set();
  selectedPrimaries.forEach((primary) => {
    (SERVICE_STATUS_NEXT_TARGETS[primary.status] || []).forEach((target) => availableTargets.add(target));
  });
  bar.classList.remove("hidden");
  bar.innerHTML = `
    <span>${selectedPrimaries.length} selecionado(s)</span>
    <div class="bulk-actions-buttons">
      ${[...availableTargets].map((target) => `<button type="button" class="table-action success" data-bulk-service-status="${target}">${SERVICE_BULK_STATUS_LABELS[target]}</button>`).join("")}
      <button type="button" class="table-action" data-bulk-service-clear>Cancelar seleção</button>
    </div>`;
}

function updateServiceDisplayToggleButton() {
  const button = document.getElementById("serviceDisplayToggle");
  if (!button) return;
  const isSimple = serviceDisplayMode === "simple";
  button.textContent = isSimple ? "Exibir completo" : "Exibir simples";
  button.classList.toggle("active", isSimple);
  button.setAttribute("aria-pressed", String(isSimple));
}

function updateServiceSelectionToggleButton() {
  const button = document.getElementById("serviceSelectionToggle");
  if (!button) return;
  const isSimple = serviceDisplayMode === "simple";
  button.classList.toggle("hidden", !isSimple);
  if (!isSimple && serviceSelectionMode) { serviceSelectionMode = false; selectedServiceIds.clear(); }
  button.textContent = serviceSelectionMode ? "Cancelar seleção" : "Selecionar";
  button.classList.toggle("active", serviceSelectionMode);
  button.setAttribute("aria-pressed", String(serviceSelectionMode));
}

function renderServiceRequests() {
  const requests = state.serviceRequests || [];
  const search = document.getElementById("requestSearch")?.value.trim() || "";
  const status = document.getElementById("requestStatusFilter")?.value || "Novo";
  const filtered = requests
    .filter((item) => !status || item.status === status)
    .filter((item) => matchesSearch(
      search,
      clientById(item.clientId)?.name,
      item.serviceName,
      item.requestedBy,
      item.notes,
      ...(item.references || [])
    ))
    .sort((a, b) => {
      const statusOrder = { Novo: 0, Importado: 1, Cancelado: 2 };
      return (statusOrder[a.status] ?? 9) - (statusOrder[b.status] ?? 9)
        || String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
    });
  const pending = requests.filter((item) => item.status === "Novo");
  const imported = requests.filter((item) => item.status === "Importado");
  const totalReferences = pending.reduce((sum, item) => sum + (item.references?.length || 0), 0);
  const pendingAmount = pending.reduce((sum, item) => sum + Number(item.amount || 0) * Math.max(1, item.references?.length || 1), 0);
  document.getElementById("requestSummary").innerHTML = `
    <article class="metric-card request-card-new"><span>Pedidos novos</span><strong>${pending.length}</strong><small>${totalReferences} referência(s)</small></article>
    <article class="metric-card request-card-value"><span>Valor estimado</span><strong>${money.format(pendingAmount)}</strong><small>Pedidos ainda não importados</small></article>
    <article class="metric-card request-card-imported"><span>Importados</span><strong>${imported.length}</strong><small>Já viraram lançamento</small></article>
    <article class="metric-card metric-main"><span>Total recebido</span><strong>${requests.length}</strong><small>Histórico de pedidos</small></article>`;
  document.getElementById("requestList").innerHTML = filtered.length ? filtered.map((request) => {
    const references = request.references || [];
    const status = String(request.status || "Novo");
    const statusKey = status === "Importado" ? "entregue" : status === "Cancelado" ? "cancelado" : "a-fazer";
    return `<article class="request-card request-${status.toLowerCase()}">
      <div class="request-card-head">
        <div><span class="eyebrow">${formatDate(request.requestedDate)}</span><h3>${escapeHtml(clientById(request.clientId)?.name || "Cliente")}</h3></div>
        <span class="request-status request-status-${statusKey}">${escapeHtml(status)}</span>
      </div>
      <strong class="request-service-name">${escapeHtml(request.serviceName || "Serviço")}</strong>
      <div class="request-reference-list">${references.length ? references.map((reference) => `<span class="ref-${statusKey}">${escapeHtml(reference)}</span>`).join("") : `<span class="ref-${statusKey}">Sem referência</span>`}</div>
      <p class="meta">Solicitante: ${escapeHtml(request.requestedBy || "Não informado")}</p>
      ${request.notes ? `<p class="request-notes">${escapeHtml(request.notes)}</p>` : ""}
      <div class="request-amount-row"><span>Valor unitário</span><strong class="request-amount-value">${money.format(Number(request.amount || 0))}</strong></div>
      <div class="card-actions">
        ${request.status === "Novo"
    ? `<button class="table-action success" data-import-client-request="${request.id}">Importar para lan\u00E7amento</button><button class="table-action danger" data-cancel-client-request="${request.id}">Cancelar pedido</button>`
    : `<button class="table-action danger" data-delete-client-request="${request.id}">Excluir do historico</button>`}
      </div>
    </article>`;
  }).join("") : emptyMarkup();
}

function renderPaymentLinksPending() {
  const container = document.getElementById("paymentLinksPending");
  if (!container) return;
  const pending = (state.paymentLinks || [])
    .filter((item) => item.status === "pending")
    .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
  if (!pending.length) {
    container.classList.add("hidden");
    container.innerHTML = "";
    return;
  }
  container.classList.remove("hidden");
  const rows = pending.map((item) => `
    <div class="payment-link-pending-row">
      <span>${escapeHtml(clientById(item.clientId)?.name || "Cliente")}</span>
      <strong>${money.format(item.amount)}</strong>
      <span class="meta">${item.createdAt ? new Date(item.createdAt).toLocaleString("pt-BR") : ""}</span>
      <div class="payment-link-pending-actions">
        ${item.initPoint ? `<button class="table-action" type="button" data-copy-pending-payment-link="${escapeHtml(item.initPoint)}">Copiar link</button>` : ""}
        <button class="table-action danger" type="button" data-cancel-pending-payment-link="${item.id}">Excluir</button>
      </div>
    </div>`).join("");
  container.innerHTML = `
    <div class="payment-link-pending-heading">🔗 ${pending.length} pagamento${pending.length > 1 ? "s" : ""} por link pendente${pending.length > 1 ? "s" : ""}</div>
    <div class="payment-link-pending-list">${rows}</div>`;
}

function renderPayments() {
  renderPaymentLinksPending();
  const period = ensureFinancePeriod();
  const clientFilter = document.getElementById("paymentClientFilter").value;
  const startFilter = document.getElementById("paymentStartFilter").value;
  const endFilter = document.getElementById("paymentEndFilter").value;
  const search = document.getElementById("paymentSearch").value.trim();

  const filteredClient = clientFilter ? clientById(clientFilter) : null;
  const clientSuffix = filteredClient ? ` · ${escapeHtml(filteredClient.name)}` : "";

  const sumPaymentsIn = (rangeStart, rangeEnd) => state.payments
    .filter((payment) => payment.date >= rangeStart && payment.date <= rangeEnd)
    .filter((payment) => !clientFilter || payment.clientId === clientFilter)
    .reduce((sum, payment) => sum + Number(payment.amount), 0);

  const previousPeriod = previousFinancePeriod(period, financePeriodMode);
  const today = localDateKey(new Date());
  const receivedPrevious = sumPaymentsIn(previousPeriod.startDate, previousPeriod.endDate);
  const receivedToday = sumPaymentsIn(today, today);
  const receivedCurrent = sumPaymentsIn(period.startDate, period.endDate);

  document.getElementById("paymentSummary").innerHTML = `
    <article class="metric-card finance-received-card"><span>Recebido no período anterior</span><strong>${money.format(receivedPrevious)}</strong><small>${periodLabel(previousPeriod)}${clientSuffix}</small></article>
    <article class="metric-card finance-received-card"><span>Recebido hoje</span><strong>${money.format(receivedToday)}</strong><small>${formatDate(today)}${clientSuffix}</small></article>
    <article class="metric-card finance-received-card"><span>Recebido no período</span><strong>${money.format(receivedCurrent)}</strong><small>${periodLabel(period)}${clientSuffix}</small></article>`;

  const items = state.payments
    .filter((item) => !clientFilter || item.clientId === clientFilter)
    .filter((item) => !startFilter || item.date >= startFilter)
    .filter((item) => !endFilter || item.date <= endFilter)
    .filter((item) => matchesSearch(search, clientById(item.clientId)?.name, item.note))
    .sort((a, b) => b.date.localeCompare(a.date) || String(b.createdAt || "").localeCompare(String(a.createdAt || "")));

  function paymentRowMarkup(item) {
    return `
    <tr data-payment-row="${item.id}" data-allocation="${paymentAllocationState(item)}" class="${item.id === selectedPaymentId ? "selected-row" : ""}">
      <td>${dateFormat.format(new Date(`${item.date}T00:00:00Z`))}</td>
      <td class="payment-history-client">${escapeHtml(clientById(item.clientId)?.name || "")}</td>
      <td class="amount">${money.format(item.amount)}</td>
    </tr>`;
  }

  const previousScrollTop = document.querySelector("#paymentList .catalog-table-wrap")?.scrollTop || 0;
  document.getElementById("paymentList").innerHTML = items.length
    ? `<div class="catalog-table-wrap"><table class="catalog-table payment-history-table">
        <thead><tr><th>Data</th><th>Cliente</th><th>Valor</th></tr></thead>
        <tbody>${items.map(paymentRowMarkup).join("")}</tbody>
      </table></div>`
    : emptyMarkup();
  const newWrap = document.querySelector("#paymentList .catalog-table-wrap");
  if (newWrap) newWrap.scrollTop = previousScrollTop;

  updatePaymentSelectionUI();
}

function updatePaymentSelectionUI() {
  const rows = document.querySelectorAll("#paymentList tr[data-payment-row]");
  let stillVisible = false;
  rows.forEach((row) => {
    const isSelected = row.dataset.paymentRow === selectedPaymentId;
    row.classList.toggle("selected-row", isSelected);
    if (isSelected) stillVisible = true;
  });
  if (!stillVisible) selectedPaymentId = null;
  document.getElementById("paymentDetailsButton").classList.toggle("hidden", !selectedPaymentId);
}

// Dados do "Detalhes do pagamento" (a janela antiga e a React leem daqui).
function paymentDetailData(payment) {
  const client = clientById(payment.clientId);
  const allocationState = paymentAllocationState(payment);
  const billing = payment.billingId ? state.billings.find((item) => item.id === payment.billingId) : null;
  const unbilled = unbilledConsumptionFor(payment.clientId);

  const rows = [
    { label: "Data", value: formatDate(payment.date) },
    { label: "Forma de pagamento", value: payment.method || "Não informada" },
    { label: "Origem", value: payment.paymentSource === "Credito de pagamento" ? "Crédito de pagamento" : (payment.paymentSource || "Manual") },
    { label: "Observação", value: payment.note || "-" },
    { label: "Situação", value: paymentAllocationLabel(payment), pill: true }
  ];
  if (billing) {
    rows.push({ label: billingNumberLabel(billing) || "Cobrança", value: `Período ${formatDate(billing.startDate)} a ${formatDate(billing.endDate)}` });
    rows.push({ label: "Saldo atual da cobrança", value: money.format(billingOpenAmount(billing)) });
  }
  rows.push({ label: "Consumo do período atual ainda não faturado", value: money.format(unbilled) });
  return {
    eyebrow: "Pagamento de",
    name: client?.name || "",
    amount: money.format(payment.amount),
    allocationState,
    rows,
    editable: !payment.billingId
  };
}

function paymentDetailBodyHtml(data) {
  return `
    <div class="payment-detail-header">
      <div><span class="eyebrow">${data.eyebrow}</span><h3>${escapeHtml(data.name)}</h3></div>
      <strong class="payment-detail-amount payment-detail-amount-${data.allocationState}">${data.amount}</strong>
    </div>
    <div class="payment-detail-summary">
      ${data.rows.map((row) => `<div class="payment-detail-summary-row"><span class="payment-detail-summary-row-label">${escapeHtml(row.label)}</span><strong>${row.pill ? `<span class="payment-status-pill payment-status-${data.allocationState}">${escapeHtml(row.value)}</span>` : escapeHtml(row.value)}</strong></div>`).join("")}
    </div>`;
}

function renderPaymentDetailBody(payment) {
  return paymentDetailBodyHtml(paymentDetailData(payment));
}

// Exclui o pagamento (pergunta antes). onCommitted roda logo apos apagar, antes de gravar.
async function deletePaymentRecord(payment, { onCommitted } = {}) {
  if (!payment || !(await showAppConfirm("Excluir este pagamento?"))) return false;
  state.payments = state.payments.filter((item) => item.id !== payment.id);
  selectedPaymentId = null;
  updateBillingStatuses();
  onCommitted?.();
  saveState();
  showAppAlert("Pagamento excluído com sucesso.", { type: "success" });
  return true;
}

function openPaymentDetail(payment) {
  // A lista React de Pagamentos abre este dialog direto (sem passar pela selecao de linha do
  // vanilla), entao os botoes Editar/Excluir - que leem selectedPaymentId - ficavam sem efeito.
  selectedPaymentId = payment.id;
  if (reactDialogEnabled("gestor-servicos-react-detalhe-pagamento", "openReactPaymentDetail")) {
    window.openReactPaymentDetail("client", payment);
    return;
  }
  document.getElementById("paymentDetailBody").innerHTML = renderPaymentDetailBody(payment);
  const editable = !payment.billingId;
  document.getElementById("paymentDetailEditButton").classList.toggle("hidden", !editable);
  document.getElementById("paymentDetailEditNote").classList.toggle("hidden", editable);
  document.getElementById("paymentDetailDialog").showModal();
}

function renderPaymentMethods() {
  const target = document.getElementById("paymentMethodList");
  const search = document.getElementById("paymentMethodSearch").value.trim();
  const statusFilter = document.getElementById("paymentMethodStatusFilter").value;
  const items = state.paymentMethods
    .filter((method) => !statusFilter || (statusFilter === "active" ? method.active : !method.active))
    .filter((method) => matchesSearch(search, method.type, method.name, method.details, method.link));
  target.innerHTML = items.length ? items.map((method) => `
    <article class="payment-method-card">
      <span class="method-type">${escapeHtml(method.type)}</span>
      <h3>${escapeHtml(method.name)}</h3>
      <p class="meta">${escapeHtml(method.details || "Sem instruções cadastradas")}</p>
      ${method.link ? `<p class="meta">${escapeHtml(method.link)}</p>` : ""}
      <span class="badge">${method.active ? "Ativa" : "Inativa"}</span>
      <div class="card-actions">
        <button class="table-action" data-edit-method="${method.id}">Editar</button>
        <button class="table-action danger" data-delete-method="${method.id}">Excluir</button>
      </div>
    </article>`).join("") : emptyMarkup();
}

function renderBillings() {
  ensureFinancePeriod();
  const clientFilter = document.getElementById("billingClientFilter").value;
  const statusFilter = document.getElementById("billingStatusFilter").value;
  const startFilter = billingOverdueOnly
    ? document.getElementById("billingOverdueStartFilter").value
    : document.getElementById("billingStartFilter").value;
  const endFilter = billingOverdueOnly
    ? document.getElementById("billingOverdueEndFilter").value
    : document.getElementById("billingEndFilter").value;
  const search = document.getElementById("billingSearch").value.trim();

  const overdueCount = currentBillings().filter(isBillingOverdue).length;
  document.getElementById("billingOverdueCount").textContent = overdueCount;
  document.getElementById("billingOverdueTab").classList.toggle("active", billingOverdueOnly);
  document.getElementById("billingOverdueTab").classList.toggle("has-overdue", overdueCount > 0);
  document.querySelectorAll("#billing [data-finance-period]").forEach((button) => {
    button.classList.toggle("active", !billingOverdueOnly && button.dataset.financePeriod === financePeriodMode);
  });
  document.getElementById("billingStartFilter").classList.toggle("hidden", billingOverdueOnly);
  document.getElementById("billingEndFilter").classList.toggle("hidden", billingOverdueOnly);
  document.getElementById("billingOverdueStartFilter").classList.toggle("hidden", !billingOverdueOnly);
  document.getElementById("billingOverdueEndFilter").classList.toggle("hidden", !billingOverdueOnly);
  document.getElementById("billingOverdueClearDates").classList.toggle("hidden", !billingOverdueOnly);
  document.getElementById("billingStatusFilter").classList.toggle("hidden", billingOverdueOnly);
  const deleteClientButton = document.getElementById("billingDeleteClientButton");
  const clientBillingCount = clientFilter ? state.billings.filter((item) => item.clientId === clientFilter).length : 0;
  deleteClientButton.classList.toggle("hidden", !clientFilter || !clientBillingCount);
  deleteClientButton.textContent = `Excluir ${clientBillingCount} cobrança(s) deste cliente`;
  deleteClientButton.dataset.clientId = clientFilter || "";
  const accessBillingByClient = new Map();
  state.billings
    .filter((billing) => billing.status !== "Cancelada")
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .forEach((billing) => accessBillingByClient.set(billing.clientId, billing.id));
  const items = state.billings
    .filter((item) => !clientFilter || item.clientId === clientFilter)
    .filter((item) => !billingOverdueOnly || isBillingOverdue(item))
    .filter((item) => !startFilter || item.endDate >= startFilter)
    .filter((item) => !endFilter || item.endDate <= endFilter)
    .filter((item) => {
      if (billingOverdueOnly) return true;
      const status = billingCurrentStatus(item);
      if (statusFilter === "paid") return status === "Paga";
      if (statusFilter === "open") return status === "Aberta" || status === "Parcial";
      return true;
    })
    .filter((item) => matchesSearch(
      search,
      clientById(item.clientId)?.name,
      item.identifier,
      item.status,
      item.startDate,
      item.endDate,
      item.billingNumber ? `#${item.billingNumber}` : ""
    ))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  document.getElementById("billingPeriodLabel").textContent = billingOverdueOnly
    ? `${items.length} cobrança(s) em atraso`
    : periodLabel(ensureFinancePeriod());
  document.getElementById("billingList").innerHTML = items.length ? items.map((item) => `
    <article class="billing-card ${billingCardStatusClass(item)}">
      <span class="eyebrow">${item.billingNumber ? `Cobrança #${item.billingNumber} · ` : ""}${item.startDate.split("-").reverse().join("/")} a ${item.endDate.split("-").reverse().join("/")}</span>
      <h3>${escapeHtml(clientById(item.clientId)?.name || "")}</h3>
      <p class="meta"><span class="billing-status billing-${billingCurrentStatus(item).toLowerCase()}">${billingStatusLabel(item)}</span> · Saldo em aberto</p>
      <strong class="hero-value" style="font-size:30px">${money.format(billingOpenAmount(item))}</strong>
      <button class="mobile-finance-more" type="button" data-toggle-finance-card aria-expanded="false">Ver detalhes</button>
      <div class="mobile-finance-details">
      <p class="meta"><strong>${escapeHtml(item.statusReason || (billingCurrentStatus(item) === "Paga" ? "Quitada pelos pagamentos vinculados" : "Aguardando pagamento"))}</strong></p>
      <p class="meta">Pagamentos: ${escapeHtml(billingPaymentSummary(item))}</p>
      ${billingRolloverTarget(item) ? `<p class="billing-rollover-note">Saldo incorporado na cobrança de ${formatDate(billingRolloverTarget(item).startDate)} a ${formatDate(billingRolloverTarget(item).endDate)}.</p>` : ""}
      ${Number(item.creditGenerated || 0) > 0 ? `<p class="payment-allocation credit">Crédito gerado para a próxima cobrança: <strong>${money.format(item.creditGenerated)}</strong></p>` : ""}
      <p class="billing-history">${item.sendHistory?.length
        ? `Último envio: ${new Date(item.sendHistory[item.sendHistory.length - 1].sentAt).toLocaleString("pt-BR")}`
        : "Ainda não enviada pelo sistema"}</p>
      <p class="meta">Histórico no portal: <strong>${item.historyEnabled ? "Liberado" : "Bloqueado"}</strong></p>
      <div class="access-box">${item.identifier
        ? `<div class="access-data">
            <span><small>ID</small><strong>${escapeHtml(item.identifier)}</strong></span>
            <button type="button" data-copy-access="identifier" data-billing-id="${item.id}">Copiar ID</button>
          </div>
          ${item.password
            ? `<div class="access-data">
                <span><small>Senha</small><strong>${escapeHtml(item.password)}</strong></span>
                <button type="button" data-copy-access="password" data-billing-id="${item.id}">Copiar senha</button>
              </div>`
            : `<span class="access-note">Senha exibida somente ao gerar o acesso.</span>`}`
        : "Acesso do cliente ainda não gerado."}</div>
      <div class="card-actions">
        <button class="table-action" data-view-report="${item.id}">Ver relatório</button>
        <button class="table-action whatsapp-action" data-share-whatsapp="${item.id}">WhatsApp</button>
        <button class="table-action" data-share-report="${item.id}">Compartilhar relatório</button>
        ${billingOpenAmount(item) > 0.001 && item.status !== "Cancelada" && billingHasCardPaymentMethod(item) ? `<button class="table-action" data-share-payment-link="${item.id}">Compartilhar link de pagamento</button>` : ""}
        ${billingOpenAmount(item) > 0 && item.status !== "Cancelada" ? `<button class="table-action" data-pay-billing="${item.id}" data-payment-mode="partial">Pagar parcialmente</button><button class="table-action success" data-pay-billing="${item.id}" data-payment-mode="full">Quitar</button>` : ""}
        <button class="table-action" data-renew-access="${item.id}">Gerar novo acesso</button>
        ${item.identifier && accessBillingByClient.get(item.clientId) === item.id
          ? `<button class="table-action" data-toggle-history="${item.id}">${item.historyEnabled ? "Bloquear histórico" : "Liberar histórico"}</button>`
          : ""}
        ${["Aberta", "Parcial"].includes(billingCurrentStatus(item)) ? `<button class="table-action danger" data-cancel-billing="${item.id}">Cancelar</button>` : ""}
        <button class="table-action danger" data-delete-billing="${item.id}">Excluir</button>
      </div>
      </div>
    </article>`).join("") : emptyMarkup();
}

// Saldo anterior ao periodo: cobrancas fechadas antes do periodo que ainda tem saldo,
// somando de volta o que foi pago DENTRO do periodo (esse valor volta a aparecer em
// "pagamentos do periodo", sem duplicar - a baixa so aparece uma vez no total final).
// Cobranca que ATRAVESSA o inicio do periodo (ex.: cobranca seg-dom com semana configurada
// dom-sab/sab-sex) tambem entra, descontando os servicos dela com data dentro do periodo -
// esses ja aparecem no "Consumo" do periodo. Sem isso, a cobranca sumia do saldo anterior
// mas o pagamento dela continuava contado em "Pago", gerando credito falso.
function previousBalanceFor(clientId, startFilter) {
  return state.billings
    .filter((billing) => billing.clientId === clientId && (billing.startDate || billing.endDate) < startFilter)
    .filter((billing) => {
      const status = billingCurrentStatus(billing);
      return status !== "Cancelada" && status !== "Consolidada";
    })
    .reduce((sum, billing) => {
      const paidInPeriod = state.payments
        .filter((payment) => payment.billingId === billing.id && payment.date >= startFilter)
        .reduce((total, payment) => total + Number(payment.amount), 0);
      const servicesInPeriod = state.services
        .filter((item) => item.billingId === billing.id && item.status !== "Cancelado" && item.date >= startFilter)
        .reduce((total, item) => total + Number(item.amount), 0);
      return sum + billingOpenAmount(billing) + paidInPeriod - servicesInPeriod;
    }, 0);
}

function renderFinanceSummary() {
  const period = ensureFinancePeriod();
  const clientFilter = document.getElementById("financeSummaryClientFilter").value;
  const startFilter = document.getElementById("financeSummaryStartFilter").value || period.startDate;
  const endFilter = document.getElementById("financeSummaryEndFilter").value || period.endDate;
  const search = document.getElementById("financeSummarySearch").value.trim();
  document.getElementById("financeSummaryPeriodLabel").textContent = periodLabel({ startDate: startFilter, endDate: endFilter });

  const rows = state.clients
    .filter((client) => !clientFilter || client.id === clientFilter)
    .map((client) => {
      const previousBalance = previousBalanceFor(client.id, startFilter);
      const periodServiceTotal = state.services
        .filter((item) => item.clientId === client.id && item.status !== "Cancelado"
          && item.date >= startFilter && item.date <= endFilter)
        .reduce((sum, item) => sum + Number(item.amount), 0);
      const periodPaymentTotal = state.payments
        .filter((item) => item.clientId === client.id && item.date >= startFilter && item.date <= endFilter)
        .reduce((sum, item) => sum + Number(item.amount), 0);
      return {
        client,
        previousBalance,
        periodServiceTotal,
        periodPaymentTotal,
        openBalance: previousBalance + periodServiceTotal - periodPaymentTotal
      };
    })
    .filter((row) => row.previousBalance || row.periodServiceTotal || row.periodPaymentTotal || Math.abs(row.openBalance) > 0.005)
    .filter((row) => matchesSearch(search, row.client.name))
    .sort((a, b) => b.openBalance - a.openBalance);

  const totals = rows.reduce((sum, row) => ({
    previous: sum.previous + row.previousBalance,
    services: sum.services + row.periodServiceTotal,
    payments: sum.payments + row.periodPaymentTotal,
    open: sum.open + Math.max(0, row.openBalance)
  }), { previous: 0, services: 0, payments: 0, open: 0 });

  document.getElementById("financeSummaryTotals").innerHTML = `
    <article class="metric-card"><span>Cobrança anterior</span><strong>${money.format(totals.previous)}</strong><small>Saldo de antes do período</small></article>
    <article class="metric-card"><span>Consumo do período</span><strong>${money.format(totals.services)}</strong><small>${rows.length} cliente(s)</small></article>
    <article class="metric-card"><span>Pago no período</span><strong>${money.format(totals.payments)}</strong></article>
    <article class="metric-card finance-open-card ${totals.open > 0 ? "has-open" : ""}"><span>Saldo em aberto acumulado</span><strong>${money.format(totals.open)}</strong></article>`;

  document.getElementById("financeSummaryList").innerHTML = rows.length ? rows.map((row) => `
    <div class="account-row">
      <div><strong>${escapeHtml(row.client.name)}</strong><span class="meta">${escapeHtml(row.client.priceGroup || "")}</span></div>
      <span class="meta">Cobrança anterior ${money.format(row.previousBalance)} · Consumo ${money.format(row.periodServiceTotal)} · Pago ${money.format(row.periodPaymentTotal)}</span>
      <strong class="amount ${row.openBalance < 0 ? "negative" : ""}">${money.format(row.openBalance)}</strong>
    </div>`).join("") : emptyMarkup();
}

async function copyText(value, label) {
  try {
    await navigator.clipboard.writeText(value);
  } catch {
    const field = document.createElement("textarea");
    field.value = value;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.opacity = "0";
    document.body.appendChild(field);
    field.select();
    document.execCommand("copy");
    field.remove();
  }
  showAppAlert(`${label} copiado.`, { type: "success" });
}

function render() {
  normalizeBillingRollovers();
  updateBillingStatuses();
  const serviceStartDate = document.getElementById("serviceStartDate");
  const serviceEndDate = document.getElementById("serviceEndDate");
  if (serviceStartDate && serviceEndDate && !serviceStartDate.value && !serviceEndDate.value) {
    const week = currentOperationalWeek();
    serviceStartDate.value = week.startDate;
    serviceEndDate.value = week.endDate;
  }
  ensureFinancePeriod();
  syncFinancePeriodControls();
  renderSelects();
  renderSystemSettings();
  renderDashboardV2();
  renderNotifications();
  renderClients();
  renderPriceTables();
  renderCatalog();
  renderServices();
  renderServiceRequests();
  renderPayments();
  renderPaymentMethods();
  renderBillings();
  renderFinanceSummary();
  window.supplierModule?.render();
  document.dispatchEvent(new CustomEvent("gestor:render"));
}

function renderSystemSettings() {
  const startSelect = document.getElementById("weekStartDay");
  const endSelect = document.getElementById("weekEndDay");
  if (!startSelect || !endSelect) return;
  startSelect.value = String(systemSettings.weekStartDay ?? 0);
  endSelect.value = String(systemSettings.weekEndDay ?? 5);
  const periodModeSelect = document.getElementById("periodMode");
  if (periodModeSelect) {
    periodModeSelect.value = systemSettings.periodMode === "month" ? "month" : "week";
    const isMonthly = periodModeSelect.value === "month";
    startSelect.disabled = isMonthly;
    endSelect.disabled = isMonthly;
  }
  const askEntryContinuationCheckbox = document.getElementById("settingsAskEntryContinuation");
  if (askEntryContinuationCheckbox) askEntryContinuationCheckbox.checked = systemSettings.askEntryContinuation !== false;
  const offerSupplierShareCheckbox = document.getElementById("settingsOfferSupplierShare");
  if (offerSupplierShareCheckbox) offerSupplierShareCheckbox.checked = systemSettings.offerSupplierShare !== false;
  applyTheme();
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  })[character]);
}

function setDefaultDates() {
  const today = new Date().toISOString().slice(0, 10);
  document.querySelectorAll('input[type="date"]').forEach((input) => {
    if (!input.value) input.value = today;
  });
}

function renderBillingPaymentMethods(targetId = "billingPaymentMethods") {
  const target = document.getElementById(targetId);
  const activeMethods = state.paymentMethods.filter((method) => method.active);
  target.innerHTML = activeMethods.length ? activeMethods.map((method) => `
    <label class="checkbox-label">
      <input type="checkbox" name="paymentMethodId" value="${method.id}" checked>
      ${escapeHtml(method.name)} (${escapeHtml(method.type)})
    </label>`).join("") : `<p class="meta">Cadastre uma forma de pagamento ativa.</p>`;
}

function renderBillingWizardSummary() {
  const form = document.getElementById("billingForm");
  const target = document.getElementById("billingWizardSummary");
  if (!target) return;
  const client = clientById(form.elements.clientId.value);
  const methodCount = form.querySelectorAll('input[name="paymentMethodId"]:checked').length;
  const rows = [
    ["Cliente", clientOptionLabel(client) || "-"],
    ["Período", `${formatDate(form.elements.startDate.value)} a ${formatDate(form.elements.endDate.value)}`],
    ["Formas de pagamento", `${methodCount} selecionada(s)`],
    ["Consulta anterior", form.elements.historyEnabled.checked ? "Sim" : "Não"]
  ];
  target.innerHTML = rows
    .map(([label, value]) => `<div class="wizard-summary-row"><span class="wizard-summary-label">${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`)
    .join("");
}

const billingWizard = createDialogWizard({
  dialogId: "billingDialog",
  formId: "billingForm",
  navId: "billingWizardNav",
  progressFillId: "billingWizardProgressFill",
  progressLabelId: "billingWizardProgressLabel",
  stepCount: 5,
  lastStepLabel: "Fechar período",
  onReachLastStep: renderBillingWizardSummary,
  pickers: {
    clientSearch: {
      searchField: "clientSearch",
      idField: "clientId",
      items: () => state.clients.map((client) => ({ id: client.id, label: clientOptionLabel(client) })),
      onApply: () => syncBillingClientSelection()
    }
  },
  validateStep: (step, form) => {
    if (step === 1) {
      syncBillingClientSelection();
      if (!form.elements.clientId.value) {
        showAppAlert("Selecione um cliente válido da lista.", { type: "warning" });
        form.elements.clientSearch.focus();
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
    if (step === 3) {
      if (!form.querySelectorAll('input[name="paymentMethodId"]:checked').length) {
        showAppAlert("Selecione pelo menos uma forma de pagamento.", { type: "warning" });
        return false;
      }
    }
    return true;
  }
});

function renderBillingBatchWizardSummary() {
  const form = document.getElementById("billingBatchForm");
  const target = document.getElementById("billingBatchWizardSummary");
  if (!target) return;
  const methodCount = form.querySelectorAll('input[name="paymentMethodId"]:checked').length;
  const rows = [
    ["Período", `${formatDate(form.elements.startDate.value)} a ${formatDate(form.elements.endDate.value)}`],
    ["Formas de pagamento", `${methodCount} selecionada(s)`],
    ["Consulta anterior", form.elements.historyEnabled.checked ? "Sim" : "Não"]
  ];
  target.innerHTML = rows
    .map(([label, value]) => `<div class="wizard-summary-row"><span class="wizard-summary-label">${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`)
    .join("");
}

const billingBatchWizard = createDialogWizard({
  dialogId: "billingBatchDialog",
  formId: "billingBatchForm",
  navId: "billingBatchWizardNav",
  progressFillId: "billingBatchWizardProgressFill",
  progressLabelId: "billingBatchWizardProgressLabel",
  stepCount: 4,
  lastStepLabel: "Gerar para todos",
  onReachLastStep: renderBillingBatchWizardSummary,
  validateStep: (step, form) => {
    if (step === 1) {
      if (!form.elements.startDate.value || !form.elements.endDate.value) {
        showAppAlert("Informe o período (data inicial e final).", { type: "warning" });
        return false;
      }
      if (form.elements.endDate.value < form.elements.startDate.value) {
        showAppAlert("A data final deve ser igual ou depois da data inicial.", { type: "warning" });
        return false;
      }
    }
    if (step === 2) {
      if (!form.querySelectorAll('input[name="paymentMethodId"]:checked').length) {
        showAppAlert("Selecione pelo menos uma forma de pagamento.", { type: "warning" });
        return false;
      }
    }
    return true;
  }
});

function updateSuggestedPrice() {
  const form = document.getElementById("serviceForm");
  const client = clientById(form.elements.clientId.value);
  const catalogItem = state.catalog.find((item) => item.id === form.elements.catalogId.value);
  const hint = document.getElementById("suggestedPrice");
  if (!client || !catalogItem) {
    hint.textContent = "Selecione o cliente e o serviço para preencher o valor.";
    return;
  }
  const suggested = Number(catalogItem.prices[client.priceGroup] || 0);
  form.elements.amount.value = suggested.toFixed(2);
  hint.textContent = `${client.priceGroup}: ${money.format(suggested)}. Você pode editar este valor sem alterar a tabela.`;
}

function renderReferenceList() {
  document.getElementById("referenceList").innerHTML = serviceReferenceValues.map((reference, index) => `
    <span class="reference-chip">
      ${escapeHtml(reference)}
      <button type="button" data-remove-reference="${index}" aria-label="Remover ${escapeHtml(reference)}">×</button>
    </span>`).join("");
}

function addCurrentReference() {
  const input = document.querySelector('#serviceForm textarea[name="reference"]');
  const references = input.value
    .split(/\r?\n/)
    .map((reference) => reference.trim().toUpperCase())
    .filter(Boolean);
  if (!references.length) return false;
  const duplicates = [];
  references.forEach((reference) => {
    if (!serviceReferenceValues.includes(reference)) serviceReferenceValues.push(reference);
    else duplicates.push(reference);
  });
  input.value = "";
  renderReferenceList();
  input.focus();
  if (duplicates.length) {
    showAppAlert(`Referência já está na lista deste lançamento: ${duplicates.join(", ")}. Confira se não foi digitação errada (ex.: "O" e "0").`, { type: "warning" });
  }
  return true;
}

function normalizeServiceReference(reference) {
  return String(reference || "").trim().replace(/\s+/g, " ").toUpperCase();
}

function historicalReferenceMatches({ entryId, references }) {
  const referenceSet = new Set(references.map(normalizeServiceReference).filter(Boolean));
  if (!referenceSet.size) return [];
  const currentEntry = state.services.find((item) => item.id === entryId);
  return state.services
    .filter((item) =>
      item.id !== entryId
      && (!currentEntry?.serviceGroupId || item.serviceGroupId !== currentEntry.serviceGroupId)
      && referenceSet.has(normalizeServiceReference(item.reference))
    )
    .sort((a, b) =>
      String(b.date || "").localeCompare(String(a.date || ""))
      || String(b.createdAt || "").localeCompare(String(a.createdAt || ""))
    );
}

function resolveReferenceDuplicateAction(entryReferences, duplicates, hasExistingEntry) {
  const duplicateReferenceSet = new Set(duplicates.map((item) => normalizeServiceReference(item.reference)));
  const remainingReferences = entryReferences.filter((reference) => !duplicateReferenceSet.has(normalizeServiceReference(reference)));
  const allowRemoveDuplicates = !hasExistingEntry && remainingReferences.length > 0;
  return { duplicateReferenceSet, remainingReferences, allowRemoveDuplicates };
}

// Dados do aviso de referencia ja usada: a janela antiga e a React desenham a partir disto.
function historicalReferenceDialogData(matches) {
  return {
    referenceCount: new Set(matches.map((item) => normalizeServiceReference(item.reference))).size,
    entryCount: matches.length,
    items: matches.map((item) => ({
      id: item.id,
      reference: item.reference || "Sem referência",
      status: serviceStatusLabel(item.status),
      description: item.description || "Serviço não informado",
      date: formatDate(item.date),
      client: clientById(item.clientId)?.name || "Não informado",
    })),
  };
}

function historicalReferenceDialogMarkup(matches) {
  return historicalReferenceDialogData(matches).items.map((item) => `<article class="reference-history-item">
      <div class="reference-history-item-heading">
        <strong>${escapeHtml(item.reference)}</strong>
        <span>${escapeHtml(item.status)}</span>
      </div>
      <h3>${escapeHtml(item.description)}</h3>
      <dl>
        <div><dt>Data</dt><dd>${escapeHtml(item.date)}</dd></div>
        <div><dt>Cliente</dt><dd>${escapeHtml(item.client)}</dd></div>
      </dl>
    </article>`).join("\n");
}

function settleReferenceHistoryDialog(action) {
  const resolver = referenceHistoryResolver;
  referenceHistoryResolver = null;
  const dialog = document.getElementById("referenceHistoryDialog");
  if (dialog.open) dialog.close();
  if (resolver) resolver(action);
}

function confirmHistoricalReferenceReuse(matches, { allowRemoveDuplicates = false } = {}) {
  if (reactDialogEnabled("gestor-servicos-react-historico-referencia", "openReactReferenceHistory")) {
    return new Promise((resolve) => window.openReactReferenceHistory(historicalReferenceDialogData(matches), allowRemoveDuplicates, resolve));
  }
  const references = new Set(matches.map((item) => normalizeServiceReference(item.reference)));
  document.getElementById("referenceHistorySummary").innerHTML = `
    <strong>${references.size} referência(s) encontrada(s)</strong>
    <span>${matches.length} lançamento(s) no histórico</span>`;
  document.getElementById("referenceHistoryList").innerHTML = historicalReferenceDialogMarkup(matches);
  document.getElementById("referenceHistoryRemoveDuplicates").classList.toggle("hidden", !allowRemoveDuplicates);
  document.getElementById("referenceHistoryActions").classList.toggle("reference-history-actions-triple", allowRemoveDuplicates);
  const dialog = document.getElementById("referenceHistoryDialog");
  return new Promise((resolve) => {
    referenceHistoryResolver = resolve;
    dialog.showModal();
    setTimeout(() => document.getElementById("referenceHistoryCancel").focus(), 0);
  });
}

function renderAdditionalServiceList() {
  document.getElementById("additionalServiceList").innerHTML = additionalServiceValues.map((service, index) => `
    <div class="additional-service-item">
      <span>${escapeHtml(catalogOptionLabel(state.catalog.find((item) => item.id === service.catalogId)))}</span>
      <strong>${money.format(service.amount)}</strong>
      ${service.locked
        ? `<span class="locked-service-note" title="Já está em uma cobrança e não pode ser removido aqui">Em cobrança</span>`
        : `<button type="button" data-remove-additional-service="${index}" aria-label="Remover serviço complementar">×</button>`}
    </div>`).join("");
}

function syncAdditionalCatalogSelection() {
  const form = document.getElementById("serviceForm");
  const catalogItem = itemByExactLabel(
    state.catalog,
    form.elements.additionalCatalogSearch.value,
    catalogOptionLabel
  );
  form.elements.additionalCatalogId.value = catalogItem?.id || "";
  const client = clientById(form.elements.clientId.value);
  const suggested = client && catalogItem
    ? Number(catalogItem.prices[client.priceGroup] || 0)
    : 0;
  form.elements.additionalAmount.value = catalogItem ? suggested.toFixed(2) : "";
  document.getElementById("additionalSuggestedPrice").textContent = catalogItem && client
    ? `${client.priceGroup}: ${money.format(suggested)}. Você pode editar este valor.`
    : "Escolha um serviço complementar.";
}

function resolveAdditionalCatalogSearchOnEnter() {
  const form = document.getElementById("serviceForm");
  syncAdditionalCatalogSelection();
  const catalogItem = state.catalog.find((item) => item.id === form.elements.additionalCatalogId.value);
  if (catalogItem) form.elements.additionalCatalogSearch.value = catalogOptionLabel(catalogItem);
  return Boolean(catalogItem);
}

function addAdditionalService() {
  const form = document.getElementById("serviceForm");
  syncAdditionalCatalogSelection();
  const catalogId = form.elements.additionalCatalogId.value;
  const amount = Number(form.elements.additionalAmount.value);
  if (!catalogId) {
    showAppAlert("Selecione um serviço complementar válido.", { type: "warning" });
    form.elements.additionalCatalogSearch.focus();
    return false;
  }
  if (catalogId === form.elements.catalogId.value) {
    showAppAlert("O serviço complementar deve ser diferente do serviço principal.", { type: "warning" });
    return false;
  }
  if (additionalServiceValues.some((item) => item.catalogId === catalogId)) {
    showAppAlert("Este serviço complementar já foi adicionado.", { type: "warning" });
    return false;
  }
  additionalServiceValues.push({ catalogId, amount });
  form.elements.additionalCatalogId.value = "";
  form.elements.additionalCatalogSearch.value = "";
  form.elements.additionalAmount.value = "";
  document.getElementById("additionalSuggestedPrice").textContent = "Escolha outro serviço complementar ou salve o lançamento.";
  renderAdditionalServiceList();
  form.elements.additionalCatalogSearch.focus();
  return true;
}

function toggleAdditionalServices() {
  const form = document.getElementById("serviceForm");
  const enabled = form.elements.hasAdditionalServices.checked;
  additionalServiceValues = enabled ? additionalServiceValues : additionalServiceValues.filter((service) => service.id);
  document.getElementById("additionalServicesSection").classList.toggle("hidden", !enabled && !additionalServiceValues.length);
  form.elements.additionalCatalogId.value = "";
  form.elements.additionalCatalogSearch.value = "";
  form.elements.additionalAmount.value = "";
  renderAdditionalServiceList();
}

function syncServiceClientSelection() {
  const form = document.getElementById("serviceForm");
  const previousClientId = form.elements.clientId.value;
  const client = uniqueClientMatch(form.elements.clientSearch.value);
  form.elements.clientId.value = client?.id || "";
  if (form.elements.clientId.value !== previousClientId) {
    form.elements.requestedBy.value = "";
    updateSuggestedPrice();
    updateServiceRequesterOptions();
  }
}

function resolveServiceClientSearchOnEnter() {
  const form = document.getElementById("serviceForm");
  syncServiceClientSelection();
  const client = state.clients.find((item) => item.id === form.elements.clientId.value);
  if (client) {
    form.elements.clientSearch.value = clientOptionLabel(client);
  } else {
    const search = form.elements.clientSearch.value.trim();
    if (search && state.clients.filter((item) => matchesSearch(search, item.name)).length > 1) {
      showAppAlert("Vários clientes encontrados. Digite mais letras do nome.", { type: "warning" });
    }
  }
  return Boolean(client);
}

function setServiceCatalogError(message = "") {
  const form = document.getElementById("serviceForm");
  const field = form.elements.catalogSearch;
  const error = document.getElementById("serviceCatalogError");
  const invalid = Boolean(message);
  field.setCustomValidity(message);
  field.setAttribute("aria-invalid", String(invalid));
  document.getElementById("serviceCatalogField").classList.toggle("field-invalid", invalid);
  error.textContent = message;
  error.classList.toggle("hidden", !invalid);
}

// Servicos de fornecedor vinculados ao servico do catalogo: entram sozinhos so em lancamento NOVO
// (inclui Importar pedido). Editar lancamento existente nunca puxa vinculo, pra nao duplicar fornecedor.
// So reaplica quando o servico escolhido muda, pra nao trazer de volta um item que o usuario tirou a mao.
let serviceLinkedCatalogId = "";
function applyServiceCatalogSupplierLinks() {
  const form = document.getElementById("serviceForm");
  if (form.elements.entryId.value) return;
  const catalogId = form.elements.catalogId.value;
  if (catalogId === serviceLinkedCatalogId) return;
  serviceLinkedCatalogId = catalogId;
  const catalogItem = state.catalog.find((item) => item.id === catalogId);
  window.supplierModule?.applyCatalogSupplierLinks(catalogItem?.supplierServiceIds || []);
}

function syncServiceCatalogSelection() {
  const form = document.getElementById("serviceForm");
  const previousCatalogId = form.elements.catalogId.value;
  const previousItem = state.catalog.find((item) => item.id === previousCatalogId);
  if (previousItem && searchableText(catalogOptionLabel(previousItem)) === searchableText(form.elements.catalogSearch.value)) {
    setServiceCatalogError();
    return;
  }
  const catalogItem = itemByExactLabel(state.catalog, form.elements.catalogSearch.value, catalogOptionLabel);
  form.elements.catalogId.value = catalogItem?.id || "";
  if (catalogItem) setServiceCatalogError();
  if (form.elements.catalogId.value !== previousCatalogId) updateSuggestedPrice();
  applyServiceCatalogSupplierLinks();
}

function resolveServiceCatalogSearchOnEnter() {
  const form = document.getElementById("serviceForm");
  syncServiceCatalogSelection();
  const catalogItem = state.catalog.find((item) => item.id === form.elements.catalogId.value);
  if (catalogItem) {
    form.elements.catalogSearch.value = catalogOptionLabel(catalogItem);
    setServiceCatalogError();
  } else if (form.elements.catalogSearch.value.trim()) {
    setServiceCatalogError("Nenhum serviço encontrado com esse código ou nome.");
  }
  return Boolean(catalogItem);
}

function syncServiceClientFilter() {
  const searchInput = document.getElementById("serviceClientNameFilter");
  const client = uniqueClientMatch(searchInput.value);
  document.getElementById("serviceClientFilter").value = client?.id || "";
  renderServices();
}

function syncClientFilterField(searchId, hiddenId) {
  const searchInput = document.getElementById(searchId);
  const client = itemByExactLabel(state.clients, searchInput.value, clientOptionLabel)
    || uniqueClientMatch(searchInput.value);
  document.getElementById(hiddenId).value = client?.id || "";
}

function syncPaymentClientFilter() {
  syncClientFilterField("paymentClientFilterSearch", "paymentClientFilter");
  renderPayments();
}

function syncBillingClientFilter() {
  syncClientFilterField("billingClientFilterSearch", "billingClientFilter");
  renderBillings();
}

function syncFinanceSummaryClientFilter() {
  syncClientFilterField("financeSummaryClientFilterSearch", "financeSummaryClientFilter");
  renderFinanceSummary();
}

function syncTrackingClientSelection() {
  const form = document.getElementById("trackingForm");
  const client = itemByExactLabel(state.clients, form.elements.clientSearch.value, clientOptionLabel)
    || uniqueClientMatch(form.elements.clientSearch.value);
  form.elements.clientId.value = client?.id || "";
}

function syncPaymentClientSelection() {
  const form = document.getElementById("paymentForm");
  const client = itemByExactLabel(state.clients, form.elements.clientSearch.value, clientOptionLabel)
    || uniqueClientMatch(form.elements.clientSearch.value);
  form.elements.clientId.value = client?.id || "";
  if (!form.elements.paymentId.value) updatePaymentBillingHint(client);
}

// So decide/atualiza a cobranca vinculada automaticamente para pagamento NOVO (sem cobranca
// pre-selecionada por um botao especifico de "baixa parcial/quitar"). Editar um pagamento
// existente nunca passa por aqui, preservando a regra de nao reatribuir cobranca na edicao.
function updatePaymentBillingHint(client) {
  const form = document.getElementById("paymentForm");
  const hint = document.getElementById("paymentBillingHint");
  const result = paymentBillingHintFor(client?.id || "");
  form.elements.billingId.value = result.billingId;
  hint.textContent = result.text;
  hint.classList.toggle("hidden", !result.text);
}

// Cobranca a que um pagamento NOVO deste cliente sera vinculado (a ultima com saldo) e o aviso
// exibido no dialogo. Usado pelo dialogo antigo e pelo React (src/adminDialogs).
function paymentBillingHintFor(clientId) {
  if (!clientId) return { billingId: "", text: "" };
  const billing = latestOpenBillingFor(clientId);
  return {
    billingId: billing?.id || "",
    text: billing
      ? `Cliente com ${billingNumberLabel(billing) || "cobrança"} em aberto (${formatDate(billing.startDate)} a ${formatDate(billing.endDate)}). Saldo atual: ${money.format(billingOpenAmount(billing))}. Este pagamento será vinculado a ela.`
      : "Cliente sem cobrança em aberto. Este pagamento ficará como crédito para a próxima cobrança."
  };
}

// Aviso de quando o pagamento parte de uma cobranca especifica (Baixa parcial/Quitar).
function paymentPresetBillingHint(billing) {
  return `Cobrança de ${formatDate(billing.startDate)} a ${formatDate(billing.endDate)}. Saldo atual: ${money.format(billingOpenAmount(billing))}.`;
}

function syncBillingClientSelection() {
  const form = document.getElementById("billingForm");
  const client = itemByExactLabel(state.clients, form.elements.clientSearch.value, clientOptionLabel)
    || uniqueClientMatch(form.elements.clientSearch.value);
  form.elements.clientId.value = client?.id || "";
}

function renderTrackingServiceOptions() {
  const target = document.getElementById("trackingServiceOptions");
  target.innerHTML = state.catalog.length
    ? [...state.catalog]
      .sort((a, b) => (Number(a.code) || 999999) - (Number(b.code) || 999999) || a.name.localeCompare(b.name, "pt-BR"))
      .map((item) => `<label class="checkbox-label"><input type="checkbox" name="visibleServiceId" value="${item.id}" checked>${escapeHtml(item.code ? `${item.code} - ${item.name}` : item.name)}</label>`)
      .join("")
    : `<p class="meta">Cadastre serviços no catálogo.</p>`;
}

function renderTrackingWizardSummary() {
  const form = document.getElementById("trackingForm");
  const target = document.getElementById("trackingWizardSummary");
  if (!target) return;
  const client = clientById(form.elements.clientId.value);
  const visibleCount = form.querySelectorAll('input[name="visibleServiceId"]:checked').length;
  const totalCount = form.querySelectorAll('input[name="visibleServiceId"]').length;
  const rows = [
    ["Cliente", clientOptionLabel(client) || "-"],
    ["Período", `${formatDate(form.elements.startDate.value)} a ${formatDate(form.elements.endDate.value)}`],
    ["Validade", `${form.elements.validDays.value} dias`],
    ["Pedidos on-line", form.elements.allowRequests.checked ? "Sim" : "Não"],
    ["Serviços visíveis", `${visibleCount} de ${totalCount}`]
  ];
  target.innerHTML = rows
    .map(([label, value]) => `<div class="wizard-summary-row"><span class="wizard-summary-label">${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`)
    .join("");
}

const trackingWizard = createDialogWizard({
  dialogId: "trackingDialog",
  formId: "trackingForm",
  navId: "trackingWizardNav",
  progressFillId: "trackingWizardProgressFill",
  progressLabelId: "trackingWizardProgressLabel",
  stepCount: 6,
  lastStepLabel: "Gerar e compartilhar",
  onReachLastStep: renderTrackingWizardSummary,
  pickers: {
    clientSearch: {
      searchField: "clientSearch",
      idField: "clientId",
      items: () => state.clients.map((client) => ({ id: client.id, label: clientOptionLabel(client) })),
      onApply: () => syncTrackingClientSelection()
    }
  },
  validateStep: (step, form) => {
    if (step === 1) {
      syncTrackingClientSelection();
      if (!form.elements.clientId.value) {
        showAppAlert("Selecione um cliente válido da lista.", { type: "warning" });
        form.elements.clientSearch.focus();
        return false;
      }
    }
    if (step === 2) {
      if (!form.elements.startDate.value || !form.elements.endDate.value) {
        showAppAlert("Informe o período (data inicial e final).", { type: "warning" });
        return false;
      }
      if (form.elements.endDate.value < form.elements.startDate.value) {
        showAppAlert("A data final deve ser igual ou posterior à data inicial.", { type: "warning" });
        return false;
      }
    }
    return true;
  }
});

function trackingLinkUrl(accessCode, fullAccessCode) {
  const base = `${location.origin}/acompanhamento.html?access=${encodeURIComponent(accessCode)}`;
  return fullAccessCode ? `${base}&full=${encodeURIComponent(fullAccessCode)}` : base;
}

let activeRequestsTab = "requests";

async function renderTrackingLinksPanel() {
  const list = document.getElementById("trackingLinksList");
  if (!list) return;
  list.innerHTML = `<p class="meta">Carregando...</p>`;
  try {
    const { data } = await window.supabaseClient.auth.getSession();
    const accessToken = data.session?.access_token;
    if (!accessToken) throw new Error("Sua sessão administrativa expirou.");
    const response = await fetch("/.netlify/functions/admin-tracking-links", {
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Não foi possível carregar os links gerados.");
    const links = result.links || [];
    list.innerHTML = links.length ? links.map((item) => {
      const url = trackingLinkUrl(item.accessCode, item.fullAccessCode);
      return `<article class="request-card tracking-link-card">
        <div class="request-card-head"><h3>${escapeHtml(item.clientName)}</h3></div>
        <p class="tracking-link-meta">Período ${formatDate(item.periodStart)} a ${formatDate(item.periodEnd)} · Gerado em ${new Date(item.createdAt).toLocaleString("pt-BR")}</p>
        <div class="tracking-link-fields">
          <div class="tracking-link-field"><span>Link</span><strong>${escapeHtml(url)}</strong></div>
          <div class="tracking-link-field"><span>Identificador</span><strong>${escapeHtml(item.identifier || "")}</strong></div>
          <div class="tracking-link-field"><span>Senha</span><strong>${escapeHtml(item.password || "")}</strong></div>
        </div>
        <div class="card-actions">
          <button class="table-action" type="button" data-copy-tracking-link="${escapeHtml(url)}">Copiar link</button>
          <button class="table-action" type="button" data-copy-tracking-identifier="${escapeHtml(item.identifier || "")}">Copiar ID</button>
          <button class="table-action" type="button" data-copy-tracking-password="${escapeHtml(item.password || "")}">Copiar senha</button>
          <button class="table-action danger" type="button" data-delete-tracking-link="${item.id}">Excluir</button>
        </div>
      </article>`;
    }).join("") : emptyMarkup();
  } catch (error) {
    console.error(error);
    list.innerHTML = `<p class="meta">${escapeHtml(error.message)}</p>`;
  }
}

function openTrackingForm() {
  const preferredClient = uniqueClientMatch(document.getElementById("serviceClientNameFilter").value);
  if (reactDialogEnabled("gestor-servicos-react-acompanhamento-cliente", "openReactTracking")) {
    window.openReactTracking(preferredClient?.id || "");
    return;
  }
  const form = document.getElementById("trackingForm");
  form.reset();
  form.elements.clientId.value = preferredClient?.id || "";
  form.elements.clientSearch.value = clientOptionLabel(preferredClient);
  const week = currentOperationalWeek();
  form.elements.startDate.value = week.startDate;
  form.elements.endDate.value = week.endDate;
  form.elements.validDays.value = "30";
  renderTrackingServiceOptions();
  document.getElementById("trackingAccessResult").classList.add("hidden");
  trackingWizard.activate(window.matchMedia("(max-width: 1024px)").matches);
  document.getElementById("trackingDialog").showModal();
  if (!trackingWizard.isActive()) setTimeout(() => (preferredClient ? form.elements.startDate : form.elements.clientSearch).focus(), 0);
}

function renderCatalogPriceFields(item = null) {
  document.getElementById("catalogPriceFields").innerHTML = state.priceTables.map((name) => `
    <label>${escapeHtml(name)}
      <input type="number" min="0" step="0.01" required data-price-table="${escapeHtml(name)}" value="${item ? Number(item.prices[name] || 0).toFixed(2) : ""}">
    </label>`).join("");
}

function setClientDialogTab(tabName = "main") {
  const form = document.getElementById("clientForm");
  form.querySelectorAll("[data-client-dialog-tab]").forEach((button) => {
    button.classList.toggle("active", button.dataset.clientDialogTab === tabName);
  });
  form.querySelectorAll("[data-client-dialog-panel]").forEach((panel) => {
    panel.classList.toggle("hidden", panel.dataset.clientDialogPanel !== tabName);
  });
}

// Cadastro de cliente em React (src/adminDialogs): ligado por padrao para todos desde 2026-12-22,
// com as mesmas abas Principal/Cadastro; ?newCadastroCliente=0 volta a este dialogo naquele
// aparelho. Sem o pacote React, cai aqui tambem.
function reactClientFormEnabled() {
  return localStorage.getItem("gestor-servicos-react-cadastro-cliente") !== "0"
    && typeof window.openReactClientForm === "function";
}

function openClientForm(client = null) {
  if (reactClientFormEnabled()) {
    window.openReactClientForm(client);
    return;
  }
  const form = document.getElementById("clientForm");
  form.reset();
  form.elements.clientId.value = client?.id || "";
  form.elements.name.value = client?.name || "";
  form.elements.phone.value = client?.phone || "";
  form.elements.document.value = client?.document || "";
  form.elements.email.value = client?.email || "";
  form.elements.contactName.value = client?.contactName || "";
  form.elements.zipCode.value = client?.zipCode || "";
  form.elements.address.value = client?.address || "";
  form.elements.addressNumber.value = client?.addressNumber || "";
  form.elements.addressComplement.value = client?.addressComplement || "";
  form.elements.neighborhood.value = client?.neighborhood || "";
  form.elements.city.value = client?.city || "";
  form.elements.state.value = client?.state || "";
  form.elements.notes.value = client?.notes || "";
  form.elements.priceGroup.value = client?.priceGroup || "";
  form.elements.billingFrequency.value = client?.billingFrequency || "semanal";
  setClientDialogTab("main");
  document.getElementById("clientDialogTitle").textContent = client ? "Editar cliente" : "Novo cliente";
  document.getElementById("clientDialog").showModal();
}

function renderClientRequesterManager(clientId) {
  if (!document.getElementById("clientRequesterDialog").open) return;
  const target = document.getElementById("clientRequesterList");
  const form = document.querySelector("#clientRequesterDialog form");
  const search = form?.elements.requesterSearch?.value?.trim() || "";
  const selectedId = form?.elements.selectedRequesterId?.value || "";
  const requesters = requestersForClient(clientId).filter((item) => matchesSearch(search, item.name));
  if (selectedId && !requesters.some((item) => item.id === selectedId)) {
    form.elements.selectedRequesterId.value = "";
  }
  target.innerHTML = requesters.length ? requesters.map((item) => `
    <button class="requester-manager-item${item.id === selectedId ? " active" : ""}" type="button" data-select-managed-requester="${item.id}">
      <strong>${escapeHtml(item.name)}</strong>
      <span>${item.id === selectedId ? "Selecionado" : "Selecionar"}</span>
    </button>`).join("") : `<div class="notification-empty"><strong>Nenhum solicitante encontrado.</strong></div>`;
}

function openClientRequesterManager(client) {
  if (!client) return;
  if (reactDialogEnabled("gestor-servicos-react-solicitantes", "openReactRequesters")) {
    window.openReactRequesters(client.id);
    return;
  }
  const form = document.querySelector("#clientRequesterDialog form");
  form.reset();
  form.elements.clientId.value = client.id;
  form.elements.selectedRequesterId.value = "";
  document.getElementById("clientRequesterDialogTitle").textContent = `Solicitantes - ${client.name}`;
  document.getElementById("clientRequesterDialog").showModal();
  renderClientRequesterManager(client.id);
}

// Gerenciar solicitantes do cliente (dialogo antigo e React em src/adminDialogs). Cada funcao grava,
// atualiza a lista do dialogo antigo (se aberto) e devolve { ok:true } ou { ok:false, error }.
function saveManagedRequester(clientId, name) {
  const result = addClientRequester(clientId, name);
  if (!result.ok) {
    showAppAlert(result.message, { type: "warning" });
    return false;
  }
  saveState();
  renderClientRequesterManager(clientId);
  showAppAlert("Solicitante cadastrado com sucesso.", { type: "success" });
  return true;
}

function renameManagedRequester(requesterId, name) {
  const requester = (state.clientRequesters || []).find((item) => item.id === requesterId);
  if (!requester) return { ok: false, error: "Selecione um solicitante para editar." };
  const cleanName = String(name || "").trim().replace(/\s+/g, " ");
  const normalizedName = normalizeRequesterName(cleanName);
  if (!normalizedName) return { ok: false, error: "Informe o solicitante." };
  if ((state.clientRequesters || []).some((item) =>
    item.id !== requester.id
    && item.clientId === requester.clientId
    && item.active !== false
    && item.normalizedName === normalizedName)) {
    return { ok: false, error: "Este solicitante já está cadastrado para este cliente." };
  }
  requester.name = cleanName;
  requester.normalizedName = normalizedName;
  requester.active = true;
  saveState();
  renderClientRequesterManager(requester.clientId);
  return { ok: true };
}

function deleteManagedRequester(requesterId) {
  const requester = (state.clientRequesters || []).find((item) => item.id === requesterId);
  if (!requester) return { ok: false, error: "Selecione um solicitante para excluir." };
  requester.active = false;
  saveState();
  renderClientRequesterManager(requester.clientId);
  return { ok: true };
}

function renderCatalogWizardSummary() {
  const form = document.getElementById("catalogForm");
  const target = document.getElementById("catalogWizardSummary");
  if (!target) return;
  const priceRows = [...form.querySelectorAll("[data-price-table]")]
    .map((input) => [input.dataset.priceTable, money.format(Number(input.value || 0))]);
  const rows = [
    ["Código", form.elements.code.value.trim() || "-"],
    ["Nome do serviço", form.elements.name.value.trim() || "-"],
    ...priceRows,
    ["Fornecedor vinculado", catalogSupplierLinkIds.length
      ? catalogSupplierLinkIds.map((id) => {
        const service = (state.supplierServices || []).find((item) => item.id === id);
        const supplier = service ? (state.suppliers || []).find((item) => item.id === service.supplierId) : null;
        return service ? `${service.name} (${supplier?.name || "Fornecedor"})` : "Serviço removido";
      }).join(", ")
      : "Nenhum"]
  ];
  target.innerHTML = rows
    .map(([label, value]) => `<div class="wizard-summary-row"><span class="wizard-summary-label">${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`)
    .join("");
}

const catalogWizard = createDialogWizard({
  dialogId: "catalogDialog",
  formId: "catalogForm",
  navId: "catalogWizardNav",
  progressFillId: "catalogWizardProgressFill",
  progressLabelId: "catalogWizardProgressLabel",
  stepCount: 5,
  lastStepLabel: "Salvar serviço",
  onReachLastStep: renderCatalogWizardSummary,
  validateStep: (step, form) => {
    if (step === 1) {
      const code = form.elements.code.value.trim();
      if (code && state.catalog.some((catalogItem) =>
        catalogItem.code === code && catalogItem.id !== form.elements.catalogId.value)) {
        showAppAlert("Este código já está sendo usado por outro serviço.", { type: "warning" });
        form.elements.code.focus();
        return false;
      }
    }
    if (step === 2) {
      if (!form.elements.name.value.trim()) {
        showAppAlert("Informe o nome do serviço.", { type: "warning" });
        form.elements.name.focus();
        return false;
      }
    }
    if (step === 3) {
      const priceFields = [...form.querySelectorAll("[data-price-table]")];
      const invalid = priceFields.find((field) => field.value === "" || Number(field.value) < 0);
      if (invalid) {
        showAppAlert("Informe o preço para todas as tabelas.", { type: "warning" });
        invalid.focus();
        return false;
      }
    }
    if (step === 4 && !addCatalogSupplierLink({ silentWhenEmpty: true })) return false;
    return true;
  }
});

function nextCatalogCode() {
  const highest = state.catalog.reduce((max, item) => Math.max(max, Number(item.code) || 0), 0);
  return String(highest + 1);
}

// Cadastro de servico em React (src/adminDialogs): ligado por padrao para todos desde 2026-12-22
// (desktop = formulario completo, celular/tablet = etapa a etapa); ?newCadastroServico=0 volta a
// este dialogo naquele aparelho. Sem o pacote React, cai aqui tambem.
function reactCatalogFormEnabled() {
  return localStorage.getItem("gestor-servicos-react-cadastro-servico") !== "0"
    && typeof window.openReactCatalogForm === "function";
}

function openCatalogForm(item = null) {
  if (reactCatalogFormEnabled()) {
    window.openReactCatalogForm(item);
    return;
  }
  const form = document.getElementById("catalogForm");
  form.reset();
  form.elements.catalogId.value = item?.id || "";
  form.elements.code.value = item ? (item.code || "") : nextCatalogCode();
  form.elements.name.value = item?.name || "";
  renderCatalogPriceFields(item);
  catalogSupplierLinkIds = [...(item?.supplierServiceIds || [])];
  renderCatalogSupplierServiceOptions();
  renderCatalogSupplierLinks();
  document.getElementById("catalogDialogTitle").textContent = item ? "Editar serviço" : "Novo serviço";
  catalogWizard.activate(window.matchMedia("(max-width: 1024px)").matches);
  document.getElementById("catalogDialog").showModal();
  if (!catalogWizard.isActive()) {
    setTimeout(() => {
      form.elements.code.focus();
      form.elements.code.select();
    }, 0);
  }
}

// ---- Servicos de fornecedor vinculados ao servico do catalogo (dialog "Novo/Editar servico") ----
let catalogSupplierLinkIds = [];

function catalogLinkSupplierLabel(supplier) {
  return supplier ? `${supplier.name}${supplier.isDefault ? " (padrão)" : ""}` : "";
}

function catalogLinkServiceLabel(service) {
  if (!service) return "";
  const name = service.code ? `${service.code} - ${service.name}` : service.name;
  return `${name} · ${money.format(Number(service.cost || 0))}`;
}

function catalogLinkSupplier(form = document.getElementById("catalogForm")) {
  const search = searchableText(form.elements.linkSupplierSearch.value);
  if (!search) return null;
  const suppliers = state.suppliers || [];
  const exact = suppliers.find((item) =>
    searchableText(catalogLinkSupplierLabel(item)) === search || searchableText(item.name) === search);
  if (exact) return exact;
  const partial = suppliers.filter((item) => searchableText(item.name).includes(search));
  return partial.length === 1 ? partial[0] : null;
}

function catalogLinkService(supplier, form = document.getElementById("catalogForm")) {
  const search = searchableText(form.elements.linkSupplierServiceSearch.value);
  if (!supplier || !search) return null;
  const services = (state.supplierServices || []).filter((item) => item.supplierId === supplier.id && item.active !== false);
  const exact = services.find((item) =>
    searchableText(catalogLinkServiceLabel(item)) === search
    || searchableText(item.name) === search
    || (item.code && searchableText(item.code) === search));
  if (exact) return exact;
  const partial = services.filter((item) => searchableText(catalogLinkServiceLabel(item)).includes(search));
  return partial.length === 1 ? partial[0] : null;
}

function renderCatalogSupplierServiceOptions() {
  const supplier = catalogLinkSupplier();
  document.getElementById("catalogSupplierServiceOptions").innerHTML = (state.supplierServices || [])
    .filter((item) => supplier && item.supplierId === supplier.id && item.active !== false)
    .sort((a, b) => (Number(a.code) || Infinity) - (Number(b.code) || Infinity) || a.name.localeCompare(b.name, "pt-BR"))
    .map((item) => `<option value="${escapeHtml(catalogLinkServiceLabel(item))}"></option>`)
    .join("");
}

function renderCatalogSupplierLinks() {
  const list = document.getElementById("catalogSupplierLinkList");
  list.innerHTML = catalogSupplierLinkIds.map((supplierServiceId, index) => {
    const service = (state.supplierServices || []).find((item) => item.id === supplierServiceId);
    const supplier = service ? (state.suppliers || []).find((item) => item.id === service.supplierId) : null;
    const name = service ? (service.code ? `${service.code} - ${service.name}` : service.name) : "Serviço removido do fornecedor";
    return `<div class="client-supplier-service-item">
      <span>${escapeHtml(name)}<small>${escapeHtml(supplier?.name || "Fornecedor")}</small></span>
      <strong>${service ? money.format(Number(service.cost || 0)) : "-"}</strong>
      <button type="button" data-remove-catalog-supplier-link="${index}" aria-label="Remover ${escapeHtml(name)}">×</button>
    </div>`;
  }).join("");
}

// Devolve true se vinculou (ou se nao havia nada digitado no servico); false se o que foi digitado nao e valido.
function addCatalogSupplierLink({ silentWhenEmpty = false } = {}) {
  const form = document.getElementById("catalogForm");
  const serviceText = form.elements.linkSupplierServiceSearch.value.trim();
  if (!serviceText) {
    if (!silentWhenEmpty) {
      showAppAlert("Escolha o serviço do fornecedor para vincular.", { type: "warning" });
      form.elements.linkSupplierServiceSearch.focus();
    }
    return silentWhenEmpty;
  }
  const supplier = catalogLinkSupplier(form);
  if (!supplier) {
    showAppAlert("Selecione um fornecedor válido da lista.", { type: "warning" });
    form.elements.linkSupplierSearch.focus();
    return false;
  }
  const service = catalogLinkService(supplier, form);
  if (!service) {
    showAppAlert("Nenhum serviço deste fornecedor encontrado com esse código ou nome.", { type: "warning" });
    form.elements.linkSupplierServiceSearch.focus();
    return false;
  }
  if (catalogSupplierLinkIds.includes(service.id)) {
    // Ja esta na lista: so limpa o campo (nao bloqueia Continuar/Salvar por causa de um repetido).
    if (!silentWhenEmpty) showAppAlert("Este serviço do fornecedor já está vinculado.", { type: "warning" });
    form.elements.linkSupplierServiceSearch.value = "";
    return true;
  }
  catalogSupplierLinkIds.push(service.id);
  renderCatalogSupplierLinks();
  form.elements.linkSupplierServiceSearch.value = "";
  form.elements.linkSupplierServiceSearch.focus();
  return true;
}

function cancellationGroup(entry) {
  if (!entry?.serviceGroupId) return [entry].filter(Boolean);
  return state.services.filter((item) =>
    item.serviceGroupId === entry.serviceGroupId
    && item.reference === entry.reference
  );
}

function applyServiceStatus(entry, status, changedAt = new Date().toISOString()) {
  const targets = entry.isSecondary ? [entry] : cancellationGroup(entry).filter((item) => item.status !== "Cancelado");
  targets.forEach((item) => {
    item.status = status;
    if (item.status === "Pronto") {
      item.doneAt ||= changedAt;
      if (!item.deliveryCode) item.deliveryCode = randomDeliveryCode();
    }
    if (item.status === "Entregue") {
      item.doneAt ||= changedAt;
      item.deliveredAt = changedAt;
      item.deliverySource = adminDisplayName();
    } else {
      item.deliveredAt = null;
      item.deliverySource = "";
    }
    if (item.status === "A fazer") item.doneAt = null;
    item.updatedAt = changedAt;
  });

  const supplierStatus = status === "Pronto" ? "Feito" : status === "Entregue" ? "Entregue" : "";
  if (!supplierStatus) return;
  const targetIds = new Set(targets.map((item) => item.id));
  const statusRank = { "A fazer": 0, "Feito": 1, "Entregue": 2 };
  state.supplierEntries
    .filter((item) => targetIds.has(item.clientServiceEntryId) && item.status !== "Cancelado")
    .forEach((item) => {
      if ((statusRank[item.status] ?? 0) >= statusRank[supplierStatus]) return;
      item.status = supplierStatus;
      item.doneAt ||= changedAt;
      item.deliveredAt = supplierStatus === "Entregue" ? changedAt : null;
      item.lastChangedBy = "Administrador";
      item.updatedAt = changedAt;
    });
}

// Texto e opcoes que o dialogo de cancelar/excluir mostra para um lancamento (antigo e React).
function serviceActionSummary(entry) {
  return `${entry.description} · ${entry.reference || "Sem referência"} · ${clientById(entry.clientId)?.name || ""}`;
}

function cancelServiceOptions(entry) {
  const group = cancellationGroup(entry);
  const complementary = group.filter((item) => item.id !== entry.id && item.isSecondary && item.status !== "Cancelado");
  const linkedEntryIds = new Set(group.map((item) => item.id));
  const supplierEntries = state.supplierEntries.filter((item) =>
    linkedEntryIds.has(item.clientServiceEntryId)
    && item.status !== "Cancelado"
    && !item.payableId
  );
  return {
    description: serviceActionSummary(entry),
    hasComplementary: Boolean(complementary.length) && !entry.isSecondary,
    hasSupplier: Boolean(supplierEntries.length)
  };
}

function deleteServiceOptions(entry) {
  const group = cancellationGroup(entry);
  const complementary = group.filter((item) => item.id !== entry.id && item.isSecondary);
  const linkedEntryIds = new Set(group.map((item) => item.id));
  const supplierEntries = state.supplierEntries.filter((item) => linkedEntryIds.has(item.clientServiceEntryId));
  return {
    description: serviceActionSummary(entry),
    hasComplementary: Boolean(complementary.length) && !entry.isSecondary,
    hasRemovableSupplier: supplierEntries.some((item) => !item.payableId),
    hasLockedSupplier: supplierEntries.some((item) => item.payableId)
  };
}

// "Cancelar servico" e "Excluir lancamento" em React (src/adminDialogs): ligados por padrao para todos
// desde 2026-12-22; ?newCancelarServico=0 / ?newExcluirServico=0 voltam aos antigos naquele aparelho.
function openServiceCancellation(entry) {
  if (!entry) return;
  if (entry.billingId) {
    showAppAlert("Este serviço já está em uma cobrança. Cancele a cobrança primeiro para alterar o lançamento.", { type: "warning" });
    return;
  }
  if (reactDialogEnabled("gestor-servicos-react-cancelar-servico", "openReactCancelService")) {
    window.openReactCancelService(entry);
    return;
  }
  const form = document.getElementById("cancelServiceForm");
  form.reset();
  form.elements.entryId.value = entry.id;
  const options = cancelServiceOptions(entry);
  document.getElementById("cancelServiceDescription").textContent = options.description;
  document.getElementById("cancelComplementaryOption").classList.toggle("hidden", !options.hasComplementary);
  document.getElementById("cancelSupplierOption").classList.toggle("hidden", !options.hasSupplier);
  document.getElementById("cancelServiceDialog").showModal();
  setTimeout(() => form.elements.reason.focus(), 0);
}

function openServiceDeletion(entry) {
  if (!entry) return;
  if (entry.billingId) {
    showAppAlert("Este serviço já está em uma cobrança. Exclua a cobrança primeiro para remover o lançamento.", { type: "warning" });
    return;
  }
  if (reactDialogEnabled("gestor-servicos-react-excluir-servico", "openReactDeleteService")) {
    window.openReactDeleteService(entry);
    return;
  }
  const form = document.getElementById("deleteServiceForm");
  form.reset();
  form.elements.entryId.value = entry.id;
  const options = deleteServiceOptions(entry);
  document.getElementById("deleteServiceDescription").textContent = options.description;
  document.getElementById("deleteComplementaryOption").classList.toggle("hidden", !options.hasComplementary);
  document.getElementById("deleteSupplierOption").classList.toggle("hidden", !options.hasRemovableSupplier);
  document.getElementById("deleteSupplierLockedNote").classList.toggle("hidden", !options.hasLockedSupplier);
  document.getElementById("deleteServiceDialog").showModal();
}

// "Lancar servico" em React (src/serviceEntry): ligado por padrao para todos desde 2026-12-22
// (desktop = formulario completo, celular/tablet = etapa a etapa); ?newLancamento=0 volta a este
// dialogo naquele aparelho. Sem o pacote React carregado, cai aqui tambem.
function reactServiceEntryEnabled() {
  return localStorage.getItem("gestor-servicos-react-lancamento") !== "0"
    && typeof window.openReactServiceEntry === "function";
}

function openEntryForm(item = null, preferredClientId = "", request = null) {
  if (reactServiceEntryEnabled()) {
    window.openReactServiceEntry(item, preferredClientId, request);
    return;
  }
  const form = document.getElementById("serviceForm");
  form.reset();
  setServiceCatalogError();
  serviceReferenceValues = [];
  additionalServiceValues = [];
  form.elements.entryId.value = item?.id || "";
  form.elements.sourceRequestId.value = request?.id || "";
  form.elements.clientId.value = request?.clientId || item?.clientId || preferredClientId || "";
  form.elements.clientSearch.value = clientOptionLabel(clientById(form.elements.clientId.value));
  form.elements.date.value = request?.requestedDate || item?.date || new Date().toISOString().slice(0, 10);
  form.elements.catalogId.value = request?.catalogId || item?.catalogId || "";
  form.elements.catalogSearch.value = catalogOptionLabel(
    state.catalog.find((catalogItem) => catalogItem.id === form.elements.catalogId.value)
  );
  form.elements.reference.value = request?.references?.length ? request.references.join("\n") : item?.reference || "";
  form.elements.amount.value = request ? Number(request.amount || 0).toFixed(2) : item ? Number(item.amount).toFixed(2) : "";
  form.elements.status.value = item?.status || "A fazer";
  form.elements.hasRequester.checked = Boolean(request?.requestedBy || item?.requestedBy);
  form.elements.requestedBy.value = request?.requestedBy || item?.requestedBy || "";
  updateServiceRequesterOptions();
  toggleServiceRequesterSection();
  const isEditablePrimary = Boolean(item) && !item.isSecondary;
  const editableSiblings = isEditablePrimary
    ? state.services.filter((sibling) => sibling.primaryEntryId === item.id && sibling.isSecondary && sibling.status !== "Cancelado")
    : [];
  additionalServiceValues = editableSiblings.map((sibling) => ({
    id: sibling.id,
    catalogId: sibling.catalogId,
    amount: Number(sibling.amount),
    locked: Boolean(sibling.billingId)
  }));
  form.elements.hasAdditionalServices.checked = Boolean(additionalServiceValues.length);
  form.elements.hasAdditionalServices.disabled = Boolean(item?.isSecondary);
  document.getElementById("additionalServicesSection").classList.toggle("hidden", !additionalServiceValues.length);
  const importHint = document.getElementById("serviceImportHint");
  importHint.classList.toggle("hidden", !request);
  importHint.innerHTML = request ? `
    <strong>Pedido importado do cliente</strong>
    <span>${escapeHtml(request.references?.length || 0)} referência(s) · Solicitante: ${escapeHtml(request.requestedBy || "Não informado")}</span>
    ${request.notes ? `<small>${escapeHtml(request.notes)}</small>` : ""}` : "";
  const existingSupplierLinks = isEditablePrimary
    ? state.supplierEntries
      .filter((entry) => entry.clientServiceEntryId === item.id && entry.status !== "Cancelado")
      .map((entry) => ({
        id: entry.id,
        supplierId: entry.supplierId,
        supplierServiceId: entry.supplierServiceId,
        amount: Number(entry.amount),
        locked: Boolean(entry.payableId)
      }))
    : [];
  window.supplierModule?.resetClientEntryOptions(Boolean(item?.isSecondary), existingSupplierLinks);
  serviceLinkedCatalogId = "";
  applyServiceCatalogSupplierLinks();
  document.getElementById("serviceDialogTitle").textContent = item ? "Editar lançamento" : request ? "Importar pedido" : "Novo lançamento";
  document.getElementById("suggestedPrice").textContent = item
    ? "O valor pode ser alterado somente neste lançamento."
    : request ? "Valor sugerido pelo pedido. Você pode ajustar antes de salvar." : "Selecione o cliente e o serviço para preencher o valor.";
  renderReferenceList();
  renderAdditionalServiceList();
  document.querySelectorAll("#serviceDialog .edit-hide-native").forEach((el) => el.classList.toggle("hidden", Boolean(item)));
  document.getElementById("referenceEditHint").classList.toggle("hidden", !item);
  setServiceWizardMode(window.matchMedia("(max-width: 1024px)").matches);
  document.getElementById("serviceDialog").showModal();
  if (!serviceWizardModeActive()) setTimeout(() => form.elements.clientSearch.focus(), 0);
}

const SERVICE_WIZARD_STEP_COUNT = 10;
let serviceWizardStep = 1;

function serviceWizardModeActive() {
  return document.getElementById("serviceForm").classList.contains("wizard-mode");
}

function firstVisibleServiceField(container) {
  const candidates = container.querySelectorAll("input, select, textarea");
  for (const field of candidates) {
    if (field.type === "hidden" || field.type === "date" || field.disabled) continue;
    if (field.closest(".hidden")) continue;
    return field;
  }
  return null;
}

function setServiceWizardMode(enabled) {
  const form = document.getElementById("serviceForm");
  const dialog = document.getElementById("serviceDialog");
  form.classList.toggle("wizard-mode", enabled);
  dialog.querySelectorAll(".wizard-only").forEach((el) => el.classList.toggle("hidden", !enabled));
  form.querySelectorAll(".wizard-hide-native").forEach((el) => el.classList.toggle("hidden", enabled));
  form.querySelectorAll(".wizard-picker-search-field").forEach((el) => el.classList.toggle("hidden", enabled));
  form.querySelectorAll(".wizard-choice-btn.selected").forEach((el) => el.classList.remove("selected"));
  if (enabled) {
    resetServiceWizardPickerPages();
    goToServiceWizardStep(1);
  } else {
    form.querySelectorAll(".wizard-step.hidden").forEach((el) => el.classList.remove("hidden"));
  }
}

function syncServiceWizardChoiceSelection(stepElement) {
  const form = document.getElementById("serviceForm");
  stepElement.querySelectorAll(".wizard-choice-btn[data-yesno-choice]").forEach((btn) => {
    const checked = form.elements[btn.dataset.yesnoChoice].checked;
    btn.classList.toggle("selected", (btn.dataset.yesnoValue === "1") === checked);
  });
  stepElement.querySelectorAll(".wizard-choice-btn[data-status-choice]").forEach((btn) => {
    btn.classList.toggle("selected", btn.dataset.statusChoice === form.elements.status.value);
  });
  const dateButtons = stepElement.querySelectorAll(".wizard-choice-btn[data-date-choice]");
  if (dateButtons.length) {
    const todayIso = new Date().toISOString().slice(0, 10);
    dateButtons.forEach((btn) => {
      btn.classList.toggle("selected", btn.dataset.dateChoice === "today" && form.elements.date.value === todayIso);
    });
  }
}

function shouldSkipServiceWizardStep(target, form) {
  if (target === 6) return form.elements.hasAdditionalServices.disabled;
  if (target === 7) return form.elements.hasSupplierService.disabled;
  if (target === 8) return form.elements.hasSupplierService.disabled || !form.elements.hasSupplierService.checked;
  return false;
}

function goToServiceWizardStep(step) {
  const form = document.getElementById("serviceForm");
  const direction = step >= serviceWizardStep ? 1 : -1;
  let target = Math.min(Math.max(step, 1), SERVICE_WIZARD_STEP_COUNT);
  while (target > 1 && target < SERVICE_WIZARD_STEP_COUNT && shouldSkipServiceWizardStep(target, form)) {
    target += direction;
  }
  serviceWizardStep = Math.min(Math.max(target, 1), SERVICE_WIZARD_STEP_COUNT);
  form.querySelectorAll(".wizard-step").forEach((el) => {
    el.classList.toggle("hidden", Number(el.dataset.step) !== serviceWizardStep);
  });
  const progressFill = document.getElementById("serviceWizardProgressFill");
  if (progressFill) progressFill.style.width = `${(serviceWizardStep / SERVICE_WIZARD_STEP_COUNT) * 100}%`;
  const progressLabel = document.getElementById("serviceWizardProgressLabel");
  if (progressLabel) progressLabel.textContent = `Passo ${serviceWizardStep}`;
  const nav = document.getElementById("serviceWizardNav");
  const backButton = nav.querySelector("[data-wizard-back]");
  backButton.classList.toggle("hidden", serviceWizardStep === 1);
  nav.classList.toggle("single-button", serviceWizardStep === 1);
  nav.querySelector("[data-wizard-next]").textContent = serviceWizardStep === SERVICE_WIZARD_STEP_COUNT ? "Salvar lançamento" : "Continuar";
  if (serviceWizardStep === SERVICE_WIZARD_STEP_COUNT) renderServiceWizardSummary();
  const stepElement = form.querySelector(`.wizard-step[data-step="${serviceWizardStep}"]`);
  if (stepElement) syncServiceWizardChoiceSelection(stepElement);
  if (serviceWizardStep === 3) renderServiceCatalogPicker();
  if (serviceWizardStep === 6 && form.elements.hasAdditionalServices.checked) renderAdditionalCatalogPicker();
  if (serviceWizardStep === 7 && form.elements.hasSupplierService.checked) renderSupplierPicker();
  if (serviceWizardStep === 8) renderSupplierServicePicker();
  const pickerStep = serviceWizardStep === 3
    || (serviceWizardStep === 6 && form.elements.hasAdditionalServices.checked)
    || (serviceWizardStep === 7 && form.elements.hasSupplierService.checked)
    || serviceWizardStep === 8;
  const focusable = stepElement && !pickerStep ? firstVisibleServiceField(stepElement) : null;
  setTimeout(() => {
    if (focusable) {
      try { focusable.focus({ preventScroll: true }); } catch { focusable.focus(); }
    } else {
      nav.querySelector("[data-wizard-next]")?.focus({ preventScroll: true });
    }
  }, 0);
}

function validateServiceWizardStep(step) {
  const form = document.getElementById("serviceForm");
  if (step === 1) {
    syncServiceClientSelection();
    if (!form.elements.clientId.value) {
      showAppAlert("Selecione um cliente válido da lista.", { type: "warning" });
      form.elements.clientSearch.focus();
      return false;
    }
  }
  if (step === 3) {
    syncServiceCatalogSelection();
    if (!form.elements.catalogId.value) {
      setServiceCatalogError("O serviço é obrigatório. Escolha uma opção válida pelo código ou nome.");
      revealPickerSearchField("catalog");
      form.elements.catalogSearch.focus();
      return false;
    }
    setServiceCatalogError();
  }
  if (step === 4) {
    if (form.elements.entryId.value) {
      if (!form.elements.reference.value.trim()) {
        showAppAlert("Informe a placa ou referência.", { type: "warning" });
        form.elements.reference.focus();
        return false;
      }
      return true;
    }
    if (form.elements.reference.value.trim()) addCurrentReference();
    if (!serviceReferenceValues.length) {
      showAppAlert("Adicione pelo menos uma placa ou referência.", { type: "warning" });
      form.elements.reference.focus();
      return false;
    }
  }
  if (step === 5) {
    if (form.elements.amount.value === "" || Number(form.elements.amount.value) < 0) {
      showAppAlert("Informe o valor do serviço.", { type: "warning" });
      form.elements.amount.focus();
      return false;
    }
  }
  if (step === 6 && form.elements.hasAdditionalServices.checked) {
    if (form.elements.additionalCatalogSearch.value.trim() || form.elements.additionalAmount.value) {
      if (!addAdditionalService()) {
        revealPickerSearchField("additionalCatalog");
        return false;
      }
    }
    if (!additionalServiceValues.length) {
      showAppAlert('Adicione pelo menos um serviço complementar ou toque em "Não".', { type: "warning" });
      revealPickerSearchField("additionalCatalog");
      form.elements.additionalCatalogSearch.focus();
      return false;
    }
  }
  if (step === 7 && form.elements.hasSupplierService.checked) {
    if (!form.elements.supplierId.value) {
      showAppAlert("Selecione o fornecedor.", { type: "warning" });
      revealPickerSearchField("supplier");
      form.elements.supplierSearch.focus();
      return false;
    }
  }
  if (step === 8 && form.elements.hasSupplierService.checked) {
    if (form.elements.supplierServiceSearch.value.trim() || form.elements.supplierAmount.value) {
      if (!window.supplierModule?.addClientSupplierService()) {
        revealPickerSearchField("supplierService");
        return false;
      }
    }
    const supplierSelection = window.supplierModule?.clientEntrySelection();
    if (supplierSelection?.error) {
      showAppAlert(supplierSelection.error, { type: "warning" });
      revealPickerSearchField("supplierService");
      supplierSelection.field?.focus();
      return false;
    }
  }
  return true;
}

function revealPickerSearchField(key) {
  document.querySelector(`[data-picker-search-target="${key}"]`)?.classList.remove("hidden");
}

function renderServiceWizardSummary() {
  const target = document.getElementById("serviceWizardSummary");
  if (!target) return;
  const form = document.getElementById("serviceForm");
  const client = clientById(form.elements.clientId.value);
  const catalogItem = state.catalog.find((catalogEntry) => catalogEntry.id === form.elements.catalogId.value);
  const typedReferences = String(form.elements.reference.value || "")
    .split(/\r?\n/)
    .map((value) => value.trim())
    .filter(Boolean);
  const references = [...new Set([...serviceReferenceValues, ...typedReferences])];
  const statusLabels = { "A fazer": "A fazer", "Pronto": "Feito", "Entregue": "Entregue" };
  const rows = [
    ["Cliente", clientOptionLabel(client) || "-"],
    form.elements.hasRequester.checked ? ["Solicitante", form.elements.requestedBy.value || "-"] : null,
    ["Data", formatDate(form.elements.date.value)],
    ["Serviço", catalogOptionLabel(catalogItem) || "-"],
    ["Placa ou referência", references.length ? references.join(", ") : "-"],
    ["Valor", money.format(Number(form.elements.amount.value || 0))],
    additionalServiceValues.length ? ["Complementares", `${additionalServiceValues.length} serviço(s) · ${money.format(additionalServiceValues.reduce((total, service) => total + Number(service.amount || 0), 0))}`] : null,
    (() => {
      const supplierSelections = window.supplierModule?.currentClientSupplierServiceSelections() || [];
      return form.elements.hasSupplierService.checked && supplierSelections.length
        ? ["Fornecedor", `${supplierSelections.length} serviço(s) · ${money.format(supplierSelections.reduce((total, item) => total + Number(item.amount || 0), 0))}`]
        : null;
    })(),
    ["Situação", statusLabels[form.elements.status.value] || form.elements.status.value]
  ].filter(Boolean);
  target.innerHTML = rows
    .map(([label, value]) => `<div class="wizard-summary-row"><span class="wizard-summary-label">${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`)
    .join("");
}

const wizardPickerPages = { catalog: 0, additionalCatalog: 0, supplier: 0, supplierService: 0 };
const WIZARD_PICKER_PAGE_SIZE = 6;

function resetServiceWizardPickerPages() {
  Object.keys(wizardPickerPages).forEach((key) => { wizardPickerPages[key] = 0; });
}

function renderWizardPickerGrid(key, items, selectedIds) {
  const grid = document.getElementById(`${key}PickerGrid`);
  if (!grid) return;
  const selected = new Set([].concat(selectedIds).filter(Boolean));
  const totalPages = Math.max(1, Math.ceil(items.length / WIZARD_PICKER_PAGE_SIZE));
  wizardPickerPages[key] = Math.min(Math.max(wizardPickerPages[key] || 0, 0), totalPages - 1);
  const page = wizardPickerPages[key];
  const pageItems = items.slice(page * WIZARD_PICKER_PAGE_SIZE, page * WIZARD_PICKER_PAGE_SIZE + WIZARD_PICKER_PAGE_SIZE);
  grid.innerHTML = pageItems.length
    ? pageItems.map((item) => `<button type="button" class="wizard-choice-btn${selected.has(item.id) ? " selected" : ""}" data-picker-item="${escapeHtml(item.id)}">${escapeHtml(item.label)}</button>`).join("")
    : '<span class="field-hint">Nada cadastrado ainda.</span>';
  const prevButton = document.querySelector(`[data-picker-prev="${key}"]`);
  const nextButton = document.querySelector(`[data-picker-next="${key}"]`);
  if (prevButton) prevButton.disabled = page === 0;
  if (nextButton) nextButton.disabled = page >= totalPages - 1;
}

function catalogUsagePickerItems(excludeId = "") {
  const counts = {};
  state.services.forEach((entry) => {
    if (entry.status === "Cancelado") return;
    counts[entry.catalogId] = (counts[entry.catalogId] || 0) + 1;
  });
  return [...state.catalog]
    .filter((item) => item.id !== excludeId)
    .sort((a, b) => (counts[b.id] || 0) - (counts[a.id] || 0))
    .map((item) => ({ id: item.id, label: catalogOptionLabel(item) }));
}

function renderServiceCatalogPicker() {
  const form = document.getElementById("serviceForm");
  renderWizardPickerGrid("catalog", catalogUsagePickerItems(), [form.elements.catalogId.value]);
}

function renderAdditionalCatalogPicker() {
  const form = document.getElementById("serviceForm");
  const addedIds = additionalServiceValues.map((service) => service.catalogId);
  renderWizardPickerGrid("additionalCatalog", catalogUsagePickerItems(form.elements.catalogId.value), [...addedIds, form.elements.additionalCatalogId.value]);
}

function renderSupplierPicker() {
  const form = document.getElementById("serviceForm");
  renderWizardPickerGrid("supplier", window.supplierModule?.pickerSuppliers() || [], [form.elements.supplierId.value]);
}

function renderSupplierServicePicker() {
  const form = document.getElementById("serviceForm");
  const supplierId = form.elements.supplierId.value;
  const items = supplierId ? (window.supplierModule?.pickerServicesForSupplier(supplierId) || []) : [];
  const addedIds = (window.supplierModule?.currentClientSupplierServiceSelections() || [])
    .filter((item) => item.supplierId === supplierId)
    .map((item) => item.supplierServiceId);
  renderWizardPickerGrid("supplierService", items, [...addedIds, form.elements.supplierServiceId.value]);
}

async function removeAdditionalServiceByCatalogId(catalogId) {
  const index = additionalServiceValues.findIndex((service) => service.catalogId === catalogId);
  if (index < 0) return;
  const target = additionalServiceValues[index];
  if (target.id && !(await showAppConfirm("Remover este serviço complementar já salvo? Ele será excluído ao salvar o lançamento."))) return;
  additionalServiceValues.splice(index, 1);
  if (!additionalServiceValues.length) {
    document.getElementById("serviceForm").elements.hasAdditionalServices.checked = false;
    document.getElementById("additionalServicesSection").classList.add("hidden");
  }
  renderAdditionalServiceList();
  renderAdditionalCatalogPicker();
}

const WIZARD_PICKER_RENDERERS = {
  catalog: renderServiceCatalogPicker,
  additionalCatalog: renderAdditionalCatalogPicker,
  supplier: renderSupplierPicker,
  supplierService: renderSupplierServicePicker
};

document.getElementById("serviceDialog").addEventListener("click", async (event) => {
  if (!serviceWizardModeActive()) return;
  const yesnoButton = event.target.closest(".wizard-choice-btn[data-yesno-choice]");
  if (yesnoButton) {
    const form = document.getElementById("serviceForm");
    const checkbox = form.elements[yesnoButton.dataset.yesnoChoice];
    checkbox.checked = yesnoButton.dataset.yesnoValue === "1";
    checkbox.dispatchEvent(new Event("change", { bubbles: true }));
    yesnoButton.parentElement.querySelectorAll(".wizard-choice-btn").forEach((btn) => btn.classList.toggle("selected", btn === yesnoButton));
    const hasPicker = yesnoButton.dataset.yesnoChoice === "hasAdditionalServices" || yesnoButton.dataset.yesnoChoice === "hasSupplierService";
    if (checkbox.checked && yesnoButton.dataset.yesnoChoice === "hasAdditionalServices") renderAdditionalCatalogPicker();
    if (checkbox.checked && yesnoButton.dataset.yesnoChoice === "hasSupplierService") { renderSupplierPicker(); renderSupplierServicePicker(); }
    const stepElement = yesnoButton.closest(".wizard-step");
    const revealedField = checkbox.checked && !hasPicker && stepElement ? firstVisibleServiceField(stepElement) : null;
    setTimeout(() => {
      if (revealedField) revealedField.focus();
      else if (!checkbox.checked || hasPicker) document.querySelector("[data-wizard-next]")?.focus();
    }, 0);
    return;
  }
  const dateButton = event.target.closest(".wizard-choice-btn[data-date-choice]");
  if (dateButton) {
    const form = document.getElementById("serviceForm");
    dateButton.parentElement.querySelectorAll(".wizard-choice-btn").forEach((btn) => btn.classList.toggle("selected", btn === dateButton));
    if (dateButton.dataset.dateChoice === "pick") {
      setTimeout(() => form.elements.date.focus(), 0);
    } else {
      form.elements.date.value = new Date().toISOString().slice(0, 10);
      setTimeout(() => document.querySelector("[data-wizard-next]")?.focus(), 0);
    }
    return;
  }
  const statusButton = event.target.closest(".wizard-choice-btn[data-status-choice]");
  if (statusButton) {
    const form = document.getElementById("serviceForm");
    form.elements.status.value = statusButton.dataset.statusChoice;
    form.elements.status.dispatchEvent(new Event("change", { bubbles: true }));
    statusButton.parentElement.querySelectorAll(".wizard-choice-btn").forEach((btn) => btn.classList.toggle("selected", btn === statusButton));
    setTimeout(() => document.querySelector("[data-wizard-next]")?.focus(), 0);
    return;
  }
  const pickerButton = event.target.closest(".wizard-picker-grid .wizard-choice-btn[data-picker-item]");
  if (pickerButton) {
    const key = pickerButton.closest(".wizard-picker")?.dataset.picker;
    const form = document.getElementById("serviceForm");
    const itemId = pickerButton.dataset.pickerItem;
    const label = pickerButton.textContent.trim();
    if (key === "catalog") {
      const previousCatalogId = form.elements.catalogId.value;
      form.elements.catalogSearch.value = label;
      form.elements.catalogId.value = itemId;
      setServiceCatalogError();
      if (itemId !== previousCatalogId) updateSuggestedPrice();
      applyServiceCatalogSupplierLinks();
      renderServiceCatalogPicker();
    } else if (key === "additionalCatalog") {
      const existingAdditional = additionalServiceValues.find((service) => service.catalogId === itemId);
      if (existingAdditional) {
        if (existingAdditional.locked) showAppAlert("Este serviço complementar já está em uma cobrança e não pode ser removido aqui.", { type: "warning" });
        else removeAdditionalServiceByCatalogId(itemId);
      } else {
        form.elements.additionalCatalogSearch.value = label;
        addAdditionalService();
        form.elements.additionalCatalogSearch.blur();
        renderAdditionalCatalogPicker();
      }
    } else if (key === "supplier") {
      form.elements.supplierSearch.value = label;
      form.elements.supplierSearch.dispatchEvent(new Event("change", { bubbles: true }));
      renderSupplierPicker();
      renderSupplierServicePicker();
    } else if (key === "supplierService") {
      const existingSupplierService = (window.supplierModule?.currentClientSupplierServiceSelections() || [])
        .find((item) => item.supplierId === form.elements.supplierId.value && item.supplierServiceId === itemId);
      if (existingSupplierService) {
        if (existingSupplierService.locked) showAppAlert("Este serviço do fornecedor já está em uma conta a pagar e não pode ser removido aqui.", { type: "warning" });
        else await window.supplierModule?.removeClientSupplierServiceById(itemId);
      } else {
        form.elements.supplierServiceSearch.value = label;
        window.supplierModule?.addClientSupplierService();
        form.elements.supplierServiceSearch.blur();
      }
      renderSupplierServicePicker();
    }
    return;
  }
  const pagerButton = event.target.closest("[data-picker-prev], [data-picker-next]");
  if (pagerButton) {
    const key = pagerButton.dataset.pickerPrev || pagerButton.dataset.pickerNext;
    wizardPickerPages[key] = Math.max(0, (wizardPickerPages[key] || 0) + (pagerButton.dataset.pickerPrev ? -1 : 1));
    WIZARD_PICKER_RENDERERS[key]?.();
    return;
  }
  const searchButton = event.target.closest("[data-picker-search]");
  if (searchButton) {
    const key = searchButton.dataset.pickerSearch;
    revealPickerSearchField(key);
    const field = document.querySelector(`[data-picker-search-target="${key}"] input`);
    setTimeout(() => field?.focus(), 0);
    return;
  }
  if (event.target.closest("[data-wizard-back]")) {
    if (serviceWizardStep <= 1) {
      document.querySelector("[data-cancel-service-entry]").click();
    } else {
      goToServiceWizardStep(serviceWizardStep - 1);
    }
    return;
  }
  if (event.target.closest("[data-wizard-next]")) {
    if (serviceWizardStep >= SERVICE_WIZARD_STEP_COUNT) {
      const form = document.getElementById("serviceForm");
      form.requestSubmit(form.querySelector('button[value="default"]'));
    } else if (validateServiceWizardStep(serviceWizardStep)) {
      goToServiceWizardStep(serviceWizardStep + 1);
    }
  }
});

document.getElementById("serviceForm").addEventListener("change", (event) => {
  if (!serviceWizardModeActive()) return;
  if (event.target.name === "catalogSearch") renderServiceCatalogPicker();
  if (event.target.name === "additionalCatalogSearch") renderAdditionalCatalogPicker();
  if (event.target.name === "supplierSearch") { renderSupplierPicker(); renderSupplierServicePicker(); }
  if (event.target.name === "supplierServiceSearch") renderSupplierServicePicker();
});

function importClientRequest(requestId) {
  const request = (state.serviceRequests || []).find((item) => item.id === requestId);
  if (!request || request.status !== "Novo") {
    showAppAlert("Este pedido não está mais disponível para importação.", { type: "warning" });
    return;
  }
  showView("services");
  openEntryForm(null, request.clientId, request);
}

function choosePendingRequestForForm() {
  const form = document.getElementById("serviceForm");
  syncServiceClientSelection();
  const clientId = form.elements.clientId.value;
  const requests = (state.serviceRequests || []).filter((item) =>
    item.status === "Novo" && (!clientId || item.clientId === clientId)
  );
  if (!requests.length) {
    showAppAlert(clientId ? "Não há pedidos pendentes para este cliente." : "Não há pedidos pendentes.", { type: "warning" });
    return;
  }
  if (requests.length === 1) {
    importClientRequest(requests[0].id);
    return;
  }
  const options = requests.slice(0, 9).map((request, index) =>
    `${index + 1}) ${clientById(request.clientId)?.name || "Cliente"} - ${request.serviceName} - ${(request.references || []).join(", ")}`
  ).join("\n");
  const selected = Number(prompt(`Qual pedido deseja importar?\n\n${options}`));
  if (!selected || !requests[selected - 1]) return;
  importClientRequest(requests[selected - 1].id);
}

function createDialogWizard(config) {
  const {
    dialogId, formId, navId, progressFillId, progressLabelId, stepCount,
    shouldSkipStep = () => false,
    onEnterStep = () => {},
    isPickerStep = () => false,
    validateStep = () => true,
    onReachLastStep = () => {},
    submitButtonSelector = 'button[value="default"]',
    nextLabel = "Continuar",
    lastStepLabel = "Salvar",
    pickers = {}
  } = config;

  const PICKER_PAGE_SIZE = 6;
  const pickerPages = {};
  let currentStep = 1;
  const getForm = () => document.getElementById(formId);
  const getDialog = () => document.getElementById(dialogId);
  const getNav = () => document.getElementById(navId);

  function renderPicker(key) {
    const picker = pickers[key];
    const grid = document.getElementById(`${key}PickerGrid`);
    if (!picker || !grid) return;
    const form = getForm();
    const items = picker.items(form);
    const selectedId = form.elements[picker.idField]?.value || "";
    const totalPages = Math.max(1, Math.ceil(items.length / PICKER_PAGE_SIZE));
    pickerPages[key] = Math.min(Math.max(pickerPages[key] || 0, 0), totalPages - 1);
    const page = pickerPages[key];
    const pageItems = items.slice(page * PICKER_PAGE_SIZE, page * PICKER_PAGE_SIZE + PICKER_PAGE_SIZE);
    grid.innerHTML = pageItems.length
      ? pageItems.map((item) => `<button type="button" class="wizard-choice-btn${item.id === selectedId ? " selected" : ""}" data-picker-item="${escapeHtml(item.id)}">${escapeHtml(item.label)}</button>`).join("")
      : '<span class="field-hint">Nada cadastrado ainda.</span>';
    const prevButton = document.querySelector(`[data-picker-prev="${key}"]`);
    const nextButton = document.querySelector(`[data-picker-next="${key}"]`);
    if (prevButton) prevButton.disabled = page === 0;
    if (nextButton) nextButton.disabled = page >= totalPages - 1;
  }

  function renderStepPickers(stepElement) {
    stepElement?.querySelectorAll(".wizard-picker[data-picker]").forEach((el) => renderPicker(el.dataset.picker));
  }

  function isActive() {
    return getForm()?.classList.contains("wizard-mode") || false;
  }

  function firstVisibleField(container) {
    const candidates = container.querySelectorAll("input, select, textarea");
    for (const field of candidates) {
      if (field.type === "hidden" || field.type === "date" || field.disabled) continue;
      if (field.closest(".hidden")) continue;
      return field;
    }
    return null;
  }

  function syncChoiceSelection(stepElement) {
    const form = getForm();
    stepElement.querySelectorAll(".wizard-choice-btn[data-choice-value]").forEach((btn) => {
      const fieldName = btn.closest("[data-choice-for]")?.dataset.choiceFor;
      const field = fieldName ? form.elements[fieldName] : null;
      if (!field) { btn.classList.remove("selected"); return; }
      const currentValue = field.type === "checkbox" ? (field.checked ? "1" : "0") : field.value;
      btn.classList.toggle("selected", currentValue === btn.dataset.choiceValue);
    });
    const dateButtons = stepElement.querySelectorAll(".wizard-choice-btn[data-date-choice]");
    if (dateButtons.length) {
      const fieldName = dateButtons[0].closest("[data-choice-for]")?.dataset.choiceFor;
      const field = fieldName ? form.elements[fieldName] : null;
      const todayIso = new Date().toISOString().slice(0, 10);
      dateButtons.forEach((btn) => {
        btn.classList.toggle("selected", btn.dataset.dateChoice === "today" && field?.value === todayIso);
      });
    }
  }

  function goToStep(step) {
    const form = getForm();
    const direction = step >= currentStep ? 1 : -1;
    let target = Math.min(Math.max(step, 1), stepCount);
    while (target > 1 && target < stepCount && shouldSkipStep(target, form)) target += direction;
    currentStep = Math.min(Math.max(target, 1), stepCount);
    form.querySelectorAll(".wizard-step").forEach((el) => {
      el.classList.toggle("hidden", Number(el.dataset.step) !== currentStep);
    });
    const progressFill = document.getElementById(progressFillId);
    if (progressFill) progressFill.style.width = `${(currentStep / stepCount) * 100}%`;
    const progressLabel = document.getElementById(progressLabelId);
    if (progressLabel) progressLabel.textContent = `Passo ${currentStep}`;
    const nav = getNav();
    const backButton = nav.querySelector("[data-wizard-back]");
    backButton.classList.toggle("hidden", currentStep === 1);
    nav.classList.toggle("single-button", currentStep === 1);
    nav.querySelector("[data-wizard-next]").textContent = currentStep === stepCount ? lastStepLabel : nextLabel;
    if (currentStep === stepCount) onReachLastStep(form);
    const stepElement = form.querySelector(`.wizard-step[data-step="${currentStep}"]`);
    onEnterStep(currentStep, form);
    if (stepElement) { syncChoiceSelection(stepElement); renderStepPickers(stepElement); }
    const pickerStep = isPickerStep(currentStep, form) || Boolean(stepElement?.querySelector(".wizard-picker[data-picker]"));
    const focusable = stepElement && !pickerStep ? firstVisibleField(stepElement) : null;
    setTimeout(() => {
      if (focusable) {
        try { focusable.focus({ preventScroll: true }); } catch { focusable.focus(); }
      } else {
        nav.querySelector("[data-wizard-next]")?.focus({ preventScroll: true });
      }
    }, 0);
  }

  function activate(enabled) {
    const form = getForm();
    const dialog = getDialog();
    form.classList.toggle("wizard-mode", enabled);
    dialog.querySelectorAll(".wizard-only").forEach((el) => el.classList.toggle("hidden", !enabled));
    form.querySelectorAll(".wizard-hide-native").forEach((el) => el.classList.toggle("hidden", enabled));
    form.querySelectorAll(".wizard-picker-search-field").forEach((el) => el.classList.toggle("hidden", enabled));
    form.querySelectorAll(".wizard-choice-btn.selected").forEach((el) => el.classList.remove("selected"));
    if (enabled) {
      Object.keys(pickerPages).forEach((key) => { pickerPages[key] = 0; });
      currentStep = 1;
      goToStep(1);
    } else {
      form.querySelectorAll(".wizard-step.hidden").forEach((el) => el.classList.remove("hidden"));
    }
  }

  getDialog().addEventListener("click", (event) => {
    if (!isActive()) return;
    const dateButton = event.target.closest(".wizard-choice-btn[data-date-choice]");
    if (dateButton) {
      const form = getForm();
      const fieldName = dateButton.closest("[data-choice-for]")?.dataset.choiceFor;
      const field = fieldName ? form.elements[fieldName] : null;
      dateButton.parentElement.querySelectorAll(".wizard-choice-btn").forEach((btn) => btn.classList.toggle("selected", btn === dateButton));
      if (dateButton.dataset.dateChoice === "pick") {
        setTimeout(() => field?.focus(), 0);
      } else if (field) {
        field.value = new Date().toISOString().slice(0, 10);
        field.dispatchEvent(new Event("change", { bubbles: true }));
        setTimeout(() => getNav().querySelector("[data-wizard-next]")?.focus(), 0);
      }
      return;
    }
    const choiceButton = event.target.closest(".wizard-choice-btn[data-choice-value]");
    if (choiceButton) {
      const form = getForm();
      const fieldName = choiceButton.closest("[data-choice-for]")?.dataset.choiceFor;
      const field = fieldName ? form.elements[fieldName] : null;
      if (field) {
        if (field.type === "checkbox") field.checked = choiceButton.dataset.choiceValue === "1";
        else field.value = choiceButton.dataset.choiceValue;
        field.dispatchEvent(new Event("change", { bubbles: true }));
      }
      choiceButton.parentElement.querySelectorAll(".wizard-choice-btn").forEach((btn) => btn.classList.toggle("selected", btn === choiceButton));
      setTimeout(() => getNav().querySelector("[data-wizard-next]")?.focus(), 0);
      return;
    }
    if (event.target.closest("[data-wizard-back]")) {
      if (currentStep <= 1) {
        getDialog().querySelector("[data-close-dialog], [data-close-supplier-dialog]")?.click();
      } else {
        goToStep(currentStep - 1);
      }
      return;
    }
    const pickerButton = event.target.closest(".wizard-picker-grid .wizard-choice-btn[data-picker-item]");
    if (pickerButton) {
      const key = pickerButton.closest(".wizard-picker")?.dataset.picker;
      const picker = pickers[key];
      if (picker) {
        const form = getForm();
        form.elements[picker.searchField].value = pickerButton.textContent.trim();
        form.elements[picker.searchField].dispatchEvent(new Event("change", { bubbles: true }));
        picker.onApply?.(form);
        renderPicker(key);
      }
      return;
    }
    const pagerButton = event.target.closest("[data-picker-prev], [data-picker-next]");
    if (pagerButton) {
      const key = pagerButton.dataset.pickerPrev || pagerButton.dataset.pickerNext;
      pickerPages[key] = Math.max(0, (pickerPages[key] || 0) + (pagerButton.dataset.pickerPrev ? -1 : 1));
      renderPicker(key);
      return;
    }
    const searchButton = event.target.closest("[data-picker-search]");
    if (searchButton) {
      const key = searchButton.dataset.pickerSearch;
      const field = document.querySelector(`[data-picker-search-target="${key}"] input`);
      document.querySelector(`[data-picker-search-target="${key}"]`)?.classList.remove("hidden");
      setTimeout(() => field?.focus(), 0);
      return;
    }
    if (event.target.closest("[data-wizard-next]")) {
      if (currentStep >= stepCount) {
        const form = getForm();
        form.requestSubmit(form.querySelector(submitButtonSelector));
      } else if (validateStep(currentStep, getForm())) {
        goToStep(currentStep + 1);
      }
    }
  });

  function resolvePickerFieldOnEnter(fieldName) {
    const key = Object.keys(pickers).find((k) => pickers[k].searchField === fieldName);
    if (!key) return;
    const form = getForm();
    const picker = pickers[key];
    picker.onApply?.(form);
    const resolvedId = form.elements[picker.idField]?.value || "";
    const resolvedItem = resolvedId ? picker.items(form).find((item) => item.id === resolvedId) : null;
    if (resolvedItem) form.elements[picker.searchField].value = resolvedItem.label;
    if (isActive()) renderPicker(key);
  }

  getForm().addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.shiftKey || event.target.tagName === "BUTTON") return;
    resolvePickerFieldOnEnter(event.target.name);
    if (!isActive()) return;
    if (event.target.tagName === "TEXTAREA") {
      event.stopPropagation();
      return;
    }
    event.preventDefault();
    getNav().querySelector("[data-wizard-next]")?.click();
  });

  return { activate, isActive, goToStep, getCurrentStep: () => currentStep, renderPicker };
}

// "Registrar pagamento" em React (src/adminDialogs): ligado por padrao para todos desde 2026-12-22
// (desktop = formulario completo, celular/tablet = etapa a etapa); ?newPagamento=0 volta a este
// dialogo naquele aparelho. Sem o pacote React carregado, cai aqui tambem.
function reactPaymentEnabled() {
  return localStorage.getItem("gestor-servicos-react-pagamento") !== "0"
    && typeof window.openReactPayment === "function";
}

function openPaymentForm(item = null, billing = null, mode = "partial") {
  if (reactPaymentEnabled()) {
    window.openReactPayment(item, billing, mode);
    return;
  }
  const form = document.getElementById("paymentForm");
  form.reset();
  form.elements.paymentId.value = item?.id || "";
  form.elements.billingId.value = item?.billingId || billing?.id || "";
  form.elements.clientId.value = item?.clientId || billing?.clientId || "";
  form.elements.clientSearch.value = clientOptionLabel(clientById(form.elements.clientId.value));
  form.elements.date.value = item?.date || new Date().toISOString().slice(0, 10);
  form.elements.amount.value = item
    ? Number(item.amount).toFixed(2)
    : billing && mode === "full" ? billingOpenAmount(billing).toFixed(2) : "";
  form.elements.method.value = item?.method || "";
  form.elements.note.value = item?.note || "";
  const hint = document.getElementById("paymentBillingHint");
  if (billing) {
    hint.textContent = paymentPresetBillingHint(billing);
    hint.classList.remove("hidden");
  } else if (item) {
    hint.textContent = "";
    hint.classList.add("hidden");
  } else {
    updatePaymentBillingHint(null);
  }
  document.getElementById("paymentDialogTitle").textContent = item ? "Editar pagamento" : "Registrar pagamento";
  paymentWizard.activate(window.matchMedia("(max-width: 1024px)").matches);
  document.getElementById("paymentDialog").showModal();
  if (!paymentWizard.isActive()) setTimeout(() => form.elements.clientSearch.focus(), 0);
}

function renderPaymentMethodChoices() {
  const form = document.getElementById("paymentForm");
  const container = document.getElementById("paymentMethodChoice");
  if (!container) return;
  const options = [...form.elements.method.options].filter((option) => option.value);
  container.innerHTML = options.length
    ? options.map((option) => `<button type="button" class="wizard-choice-btn" data-choice-value="${escapeHtml(option.value)}">${escapeHtml(option.value)}</button>`).join("")
    : '<span class="field-hint">Nenhuma forma de pagamento cadastrada.</span>';
}

function renderPaymentWizardSummary() {
  const form = document.getElementById("paymentForm");
  const target = document.getElementById("paymentWizardSummary");
  if (!target) return;
  const client = clientById(form.elements.clientId.value);
  const rows = [
    ["Cliente", clientOptionLabel(client) || "-"],
    ["Data", formatDate(form.elements.date.value)],
    ["Valor", money.format(Number(form.elements.amount.value || 0))],
    ["Forma", form.elements.method.value || "Não informada"],
    form.elements.note.value ? ["Observação", form.elements.note.value] : null
  ].filter(Boolean);
  target.innerHTML = rows
    .map(([label, value]) => `<div class="wizard-summary-row"><span class="wizard-summary-label">${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`)
    .join("");
}

const paymentWizard = createDialogWizard({
  dialogId: "paymentDialog",
  formId: "paymentForm",
  navId: "paymentWizardNav",
  progressFillId: "paymentWizardProgressFill",
  progressLabelId: "paymentWizardProgressLabel",
  stepCount: 6,
  lastStepLabel: "Dar baixa",
  onEnterStep: (step) => {
    if (step === 4) renderPaymentMethodChoices();
  },
  onReachLastStep: renderPaymentWizardSummary,
  pickers: {
    clientSearch: {
      searchField: "clientSearch",
      idField: "clientId",
      items: () => state.clients.map((client) => ({ id: client.id, label: clientOptionLabel(client) })),
      onApply: () => syncPaymentClientSelection()
    }
  },
  validateStep: (step, form) => {
    if (step === 1) {
      syncPaymentClientSelection();
      if (!form.elements.clientId.value) {
        showAppAlert("Selecione um cliente válido da lista.", { type: "warning" });
        form.elements.clientSearch.focus();
        return false;
      }
    }
    if (step === 3) {
      if (form.elements.amount.value === "" || Number(form.elements.amount.value) <= 0) {
        showAppAlert("Informe o valor recebido.", { type: "warning" });
        form.elements.amount.focus();
        return false;
      }
    }
    return true;
  }
});

function syncPaymentLinkClientSelection() {
  const form = document.getElementById("paymentLinkForm");
  const client = itemByExactLabel(state.clients, form.elements.clientSearch.value, clientOptionLabel)
    || uniqueClientMatch(form.elements.clientSearch.value);
  form.elements.clientId.value = client?.id || "";
}

function renderPaymentLinkWizardSummary() {
  const form = document.getElementById("paymentLinkForm");
  const target = document.getElementById("paymentLinkWizardSummary");
  if (!target) return;
  const client = clientById(form.elements.clientId.value);
  const rows = [
    ["Cliente", clientOptionLabel(client) || "-"],
    ["Valor", money.format(Number(form.elements.amount.value || 0))]
  ];
  target.innerHTML = rows
    .map(([label, value]) => `<div class="wizard-summary-row"><span class="wizard-summary-label">${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`)
    .join("");
}

const paymentLinkWizard = createDialogWizard({
  dialogId: "paymentLinkDialog",
  formId: "paymentLinkForm",
  navId: "paymentLinkWizardNav",
  progressFillId: "paymentLinkWizardProgressFill",
  progressLabelId: "paymentLinkWizardProgressLabel",
  stepCount: 3,
  lastStepLabel: "Gerar link",
  onReachLastStep: renderPaymentLinkWizardSummary,
  pickers: {
    clientSearch: {
      searchField: "clientSearch",
      idField: "clientId",
      items: () => state.clients.map((client) => ({ id: client.id, label: clientOptionLabel(client) })),
      onApply: () => syncPaymentLinkClientSelection()
    }
  },
  validateStep: (step, form) => {
    if (step === 1) {
      syncPaymentLinkClientSelection();
      if (!form.elements.clientId.value) {
        showAppAlert("Selecione um cliente válido da lista.", { type: "warning" });
        form.elements.clientSearch.focus();
        return false;
      }
    }
    if (step === 2) {
      if (form.elements.amount.value === "" || Number(form.elements.amount.value) <= 0) {
        showAppAlert("Informe um valor válido.", { type: "warning" });
        form.elements.amount.focus();
        return false;
      }
    }
    return true;
  }
});

function openPaymentLinkForm() {
  if (reactDialogEnabled("gestor-servicos-react-link-pagamento", "openReactPaymentLink")) {
    window.openReactPaymentLink();
    return;
  }
  const form = document.getElementById("paymentLinkForm");
  form.reset();
  document.getElementById("paymentLinkResult").classList.add("hidden");
  document.getElementById("paymentLinkResultUrl").textContent = "";
  paymentLinkWizard.activate(window.matchMedia("(max-width: 1024px)").matches);
  document.getElementById("paymentLinkDialog").showModal();
  if (!paymentLinkWizard.isActive()) setTimeout(() => form.elements.clientSearch.focus(), 0);
}

// "Forma de pagamento" e "Tabela de precos" em React (src/adminDialogs): ligados por padrao para
// todos desde 2026-12-22; ?newFormaPagamento=0 / ?newTabelaPrecos=0 voltam aos antigos naquele
// aparelho. Sem o pacote React, caem nos antigos.
function reactDialogEnabled(flagKey, openerName) {
  return localStorage.getItem(flagKey) !== "0" && typeof window[openerName] === "function";
}

function openPaymentMethodForm(method = null) {
  if (reactDialogEnabled("gestor-servicos-react-forma-pagamento", "openReactPaymentMethod")) {
    window.openReactPaymentMethod(method);
    return;
  }
  const form = document.getElementById("paymentMethodForm");
  form.reset();
  form.elements.methodId.value = method?.id || "";
  form.elements.type.value = method?.type || "PIX";
  form.elements.name.value = method?.name || "";
  form.elements.details.value = method?.details || "";
  form.elements.link.value = method?.link || "";
  form.elements.active.checked = method?.active ?? true;
  document.getElementById("paymentMethodDialogTitle").textContent = method ? "Editar forma de pagamento" : "Nova forma de pagamento";
  paymentMethodWizard.activate(window.matchMedia("(max-width: 1024px)").matches);
  document.getElementById("paymentMethodDialog").showModal();
  if (!paymentMethodWizard.isActive()) setTimeout(() => form.elements.name.focus(), 0);
}

function renderPaymentMethodWizardSummary() {
  const form = document.getElementById("paymentMethodForm");
  const target = document.getElementById("paymentMethodWizardSummary");
  if (!target) return;
  const rows = [
    ["Tipo", form.elements.type.value],
    ["Nome para exibição", form.elements.name.value || "-"],
    form.elements.details.value ? ["Chave ou instruções", form.elements.details.value] : null,
    form.elements.link.value ? ["Link de pagamento", form.elements.link.value] : null,
    ["Disponível nas cobranças", form.elements.active.checked ? "Sim" : "Não"]
  ].filter(Boolean);
  target.innerHTML = rows
    .map(([label, value]) => `<div class="wizard-summary-row"><span class="wizard-summary-label">${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`)
    .join("");
}

const paymentMethodWizard = createDialogWizard({
  dialogId: "paymentMethodDialog",
  formId: "paymentMethodForm",
  navId: "paymentMethodWizardNav",
  progressFillId: "paymentMethodWizardProgressFill",
  progressLabelId: "paymentMethodWizardProgressLabel",
  stepCount: 6,
  onReachLastStep: renderPaymentMethodWizardSummary,
  validateStep: (step, form) => {
    if (step === 2 && !form.elements.name.value.trim()) {
      showAppAlert("Informe o nome para exibição.", { type: "warning" });
      form.elements.name.focus();
      return false;
    }
    return true;
  }
});

function billingDetails(billing) {
  const services = state.services.filter((item) =>
    item.billingId === billing.id || (
      !item.billingId && item.clientId === billing.clientId
      && item.date >= billing.startDate && item.date <= billing.endDate
    ));
  const payments = state.payments.filter((item) =>
    item.billingId === billing.id || (
      !item.billingId && item.clientId === billing.clientId
      && item.date >= billing.startDate && item.date <= billing.endDate
    ));
  const serviceTotal = billing.servicesTotal ?? services.reduce((sum, item) => sum + item.amount, 0);
  const paymentTotal = billing.paymentsTotal ?? payments.reduce((sum, item) => sum + item.amount, 0);
  const previousBalance = billing.previousBalance ?? billing.amount - serviceTotal + paymentTotal;
  return { services, payments, serviceTotal, paymentTotal, previousBalance };
}

function requesterServiceSummary(services) {
  const groups = new Map();
  services.forEach((item) => {
    const requester = String(item.requestedBy || "").trim() || "Sem solicitante";
    if (!groups.has(requester)) groups.set(requester, { requester, count: 0, total: 0, services: new Map() });
    const group = groups.get(requester);
    group.count += 1;
    group.total += Number(item.amount || 0);
    const service = group.services.get(item.description) || { name: item.description, count: 0, total: 0 };
    service.count += 1;
    service.total += Number(item.amount || 0);
    group.services.set(item.description, service);
  });
  return [...groups.values()]
    .map((group) => ({ ...group, services: [...group.services.values()] }))
    .sort((a, b) => b.total - a.total || a.requester.localeCompare(b.requester, "pt-BR"));
}

function pdfSafeText(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7E]/g, "")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

function billingReportFileName(billing) {
  const client = clientById(billing.clientId);
  const name = String(client?.name || "cliente")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();
  return `relatorio-${name || "cliente"}-${billing.endDate}.pdf`;
}

function createBillingReportPdf(billing) {
  const client = clientById(billing.clientId);
  const details = billingDetails(billing);
  const laterPayments = state.payments.filter((payment) => paymentWasAfterBilling(payment, billing));
  const requesterGroups = requesterServiceSummary(details.services);
  const selectedMethodIds = billing.paymentMethodIds || [];
  const methods = billing.paymentMethods?.length
    ? billing.paymentMethods
    : state.paymentMethods.filter((method) =>
      selectedMethodIds.length ? selectedMethodIds.includes(method.id) : method.active);
  const pageWidth = 595;
  const pageHeight = 842;
  const margin = 42;
  const pages = [];
  let commands = [];
  let y = 800;
  const colors = {
    green: "0.086 0.31 0.263",
    blue: "0.176 0.447 0.769",
    payment: "0.094 0.525 0.294",
    orange: "0.812 0.424 0.071",
    gray: "0.455 0.506 0.49",
    dark: "0.12 0.18 0.16"
  };

  function addPage() {
    if (commands.length) pages.push(commands.join("\n"));
    commands = [
      `${colors.green} rg 0 790 ${pageWidth} 52 re f`,
      "1 1 1 rg BT /F2 17 Tf 42 812 Td (Gestor de Servicos) Tj ET"
    ];
    y = 766;
  }

  function text(value, x, size = 10, color = colors.dark, bold = false) {
    commands.push(`${color} rg BT /${bold ? "F2" : "F1"} ${size} Tf ${x} ${y} Td (${pdfSafeText(value)}) Tj ET`);
  }

  function line() {
    commands.push(`0.86 0.86 0.83 RG ${margin} ${y - 7} m ${pageWidth - margin} ${y - 7} l S`);
  }

  function ensureSpace(height = 28) {
    if (y - height < 44) addPage();
  }

  function heading(value) {
    ensureSpace(38);
    y -= 12;
    text(value, margin, 13, colors.green, true);
    y -= 12;
    line();
    y -= 18;
  }

  addPage();
  text(billing.billingNumber ? `Relatório de cobrança #${billing.billingNumber}` : "Relatório de cobrança", margin, 9, colors.gray, true);
  y -= 25;
  text(client?.name || "Cliente", margin, 22, colors.dark, true);
  y -= 19;
  text(
    `Período: ${billing.startDate.split("-").reverse().join("/")} a ${billing.endDate.split("-").reverse().join("/")}`,
    margin,
    10,
    colors.gray
  );
  y -= 34;

  const cards = [
    ["Saldo anterior", details.previousBalance, colors.gray],
    ["Serviços", details.serviceTotal, colors.blue],
    ["Pagamentos", details.paymentTotal, colors.payment],
    ["Total em aberto", billingOpenAmount(billing), colors.orange]
  ];
  cards.forEach(([label, amount, color], index) => {
    const x = margin + index * 128;
    commands.push(`${color} rg ${x} ${y - 36} 116 58 re f`);
    commands.push(`1 1 1 rg BT /F1 8 Tf ${x + 9} ${y + 5} Td (${pdfSafeText(label)}) Tj ET`);
    commands.push(`1 1 1 rg BT /F2 12 Tf ${x + 9} ${y - 17} Td (${pdfSafeText(money.format(Number(amount)))}) Tj ET`);
  });
  y -= 72;

  if (requesterGroups.length) {
    heading("Resumo por solicitante");
    for (const group of requesterGroups) {
      ensureSpace(28);
      text(`${group.requester}: ${group.count} serviço(s) - ${money.format(group.total)}`, margin, 9, colors.dark, true);
      y -= 16;
      for (const service of group.services) {
        ensureSpace(18);
        text(`- ${service.name}: ${service.count} - ${money.format(service.total)}`, margin + 12, 8, colors.gray);
        y -= 14;
      }
      y -= 4;
    }
  }

  heading("Serviços do período");
  if (!details.services.length) {
    text("Nenhum serviço neste fechamento.", margin);
    y -= 22;
  } else {
    const columnWidth = 510;
    ensureSpace(28);
    commands.push(`0.91 0.94 0.93 rg ${margin} ${y - 15} ${columnWidth} 22 re f`);
    commands.push(`${colors.dark} rg BT /F2 7 Tf ${margin + 6} ${y - 2} Td (Data) Tj ET`);
    commands.push(`${colors.dark} rg BT /F2 7 Tf ${margin + 70} ${y - 2} Td (Servico) Tj ET`);
    commands.push(`${colors.dark} rg BT /F2 7 Tf ${margin + 360} ${y - 2} Td (Referencia) Tj ET`);
    commands.push(`${colors.dark} rg BT /F2 7 Tf ${margin + 455} ${y - 2} Td (Valor) Tj ET`);
    y -= 27;
    for (const item of details.services) {
      ensureSpace(27);
      const rowY = y;
      const description = String(item.description || "").slice(0, 55);
      const reference = String(item.reference || "-").slice(0, 18);
      commands.push(`0.97 0.98 0.97 rg ${margin} ${rowY - 16} ${columnWidth} 23 re f`);
      commands.push(`${colors.gray} rg BT /F1 6.5 Tf ${margin + 5} ${rowY - 3} Td (${pdfSafeText(item.date.split("-").reverse().join("/"))}) Tj ET`);
      commands.push(`${colors.dark} rg BT /F1 7 Tf ${margin + 70} ${rowY - 3} Td (${pdfSafeText(description)}) Tj ET`);
      commands.push(`${colors.gray} rg BT /F1 6.5 Tf ${margin + 360} ${rowY - 3} Td (${pdfSafeText(reference)}) Tj ET`);
      commands.push(`${colors.blue} rg BT /F2 7 Tf ${margin + 447} ${rowY - 3} Td (${pdfSafeText(money.format(Number(item.amount)))}) Tj ET`);
      y -= 27;
    }
  }

  heading("Pagamentos");
  const reportPayments = [...details.payments, ...laterPayments.filter((payment) =>
    !details.payments.some((item) => item.id === payment.id))];
  if (!reportPayments.length) {
    text("Nenhum pagamento registrado.", margin);
    y -= 22;
  } else {
    reportPayments.forEach((item) => {
      ensureSpace(32);
      text(item.date.split("-").reverse().join("/"), margin, 9, colors.gray);
      text(item.method || item.note || "-", 145, 9, colors.dark);
      text(money.format(Number(item.amount)), 462, 9, colors.payment, true);
      y -= 17;
      line();
      y -= 8;
    });
  }

  heading("Formas de pagamento");
  if (!methods.length) {
    text("Consulte as formas de pagamento com o responsavel.", margin);
  } else {
    methods.forEach((method) => {
      ensureSpace(44);
      text(`${method.name} (${method.type})`, margin, 10, colors.green, true);
      y -= 15;
      text(method.details || method.link || "-", margin, 9, colors.dark);
      y -= 24;
    });
  }

  pages.push(commands.join("\n"));
  const objects = [];
  const pageObjectNumbers = pages.map((_, index) => 5 + index * 2);
  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[2] = `<< /Type /Pages /Kids [${pageObjectNumbers.map((number) => `${number} 0 R`).join(" ")}] /Count ${pages.length} >>`;
  objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";
  objects[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>";
  pages.forEach((content, index) => {
    const pageNumber = pageObjectNumbers[index];
    const contentNumber = pageNumber + 1;
    objects[pageNumber] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentNumber} 0 R >>`;
    objects[contentNumber] = `<< /Length ${content.length} >>\nstream\n${content}\nendstream`;
  });

  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (let index = 1; index < objects.length; index += 1) {
    offsets[index] = pdf.length;
    pdf += `${index} 0 obj\n${objects[index]}\nendobj\n`;
  }
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let index = 1; index < objects.length; index += 1) {
    pdf += `${String(offsets[index]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new Blob([pdf], { type: "application/pdf" });
}

function downloadBillingReport(billing, blob = createBillingReportPdf(billing)) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = billingReportFileName(billing);
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

async function shareBillingReport(billing) {
  const client = clientById(billing.clientId);
  const blob = createBillingReportPdf(billing);
  const file = new File([blob], billingReportFileName(billing), { type: "application/pdf" });
  const shareData = {
    title: `Relatório de cobrança - ${client?.name || "Cliente"}`,
    text: `Segue o relatório de cobrança de ${billing.startDate.split("-").reverse().join("/")} a ${billing.endDate.split("-").reverse().join("/")}.`,
    files: [file]
  };

  const supportsFileShare = typeof navigator.share === "function"
    && typeof navigator.canShare === "function"
    && navigator.canShare({ files: [file] });
  if (supportsFileShare) {
    try {
      await navigator.share(shareData);
      return "PDF compartilhado";
    } catch (error) {
      if (error?.name === "AbortError") return "";
    }
  }

  downloadBillingReport(billing, blob);
  showAppAlert(
    "Este navegador não permite anexar o PDF automaticamente.\n\n"
    + "O relatório foi baixado. Abra o WhatsApp e anexe o arquivo PDF salvo.",
    { type: "info" }
  );
  return "PDF salvo";
}

function whatsappBillingMessage(billing, automaticAccessUrl) {
  const client = clientById(billing.clientId);
  const selectedMethodIds = billing.paymentMethodIds || [];
  const billingMethods = billing.paymentMethods?.length
    ? billing.paymentMethods
    : state.paymentMethods.filter((method) =>
      selectedMethodIds.length ? selectedMethodIds.includes(method.id) : method.active);
  const methods = billingMethods.length
    ? billingMethods
      .map((method) => `${method.name}: ${method.details || method.link || "Consulte as instruções no relatório"}`)
      .join("\n")
    : "Consulte as formas de pagamento no relatório.";
  return `Olá, ${client?.name || ""}!\n\nSua cobrança${billing.billingNumber ? ` #${billing.billingNumber}` : ""} de ${formatDate(billing.startDate)} a ${formatDate(billing.endDate)} foi gerada.\n\nTotal em aberto: ${money.format(billingOpenAmount(billing))}\n\nFormas de pagamento:\n${methods}\n\nAcesse sua cobrança sem precisar digitar senha:\n${automaticAccessUrl}`;
}

async function issueClientMagicLink(billing) {
  const { data } = await window.supabaseClient.auth.getSession();
  const accessToken = data.session?.access_token;
  if (!accessToken) throw new Error("Sua sessão administrativa expirou.");
  const response = await fetch("/.netlify/functions/issue-client-magic-link", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`
    },
    body: JSON.stringify({ clientId: billing.clientId, billingId: billing.id })
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Não foi possível gerar o link automático.");
  return `${location.origin}/cliente.html?access=${encodeURIComponent(result.accessCode)}`;
}

async function shareBillingByWhatsApp(billing) {
  const client = clientById(billing.clientId);
  const phone = whatsappPhone(client);
  const automaticAccessUrl = await issueClientMagicLink(billing);
  const text = whatsappBillingMessage(billing, automaticAccessUrl);
  openWhatsApp(
    `whatsapp://send?${phone ? `phone=${phone}&` : ""}text=${encodeURIComponent(text)}`,
    whatsappWebFallback(phone, text)
  );
  return "WhatsApp";
}

// Mesmo link automatico (sem senha) do shareBillingByWhatsApp, so que copiado
// pra area de transferencia em vez de abrir o WhatsApp - usado pelo botao
// "Compartilhar" do card de cobranca (React), que deixa o usuario escolher
// entre os dois caminhos em vez de ir direto pro WhatsApp.
async function copyClientBillingLink(billing) {
  const url = await issueClientMagicLink(billing);
  await copyText(url, "Link de acesso");
  billing.sendHistory ||= [];
  billing.sendHistory.push({ sentAt: new Date().toISOString(), channel: "Link copiado", mode: "Copiado" });
  saveState();
  return url;
}

// shareBillingByWhatsApp() sozinha nao grava sendHistory/saveState - isso
// acontece no listener delegado de data-share-whatsapp (abaixo), que o botao
// "Compartilhar" do card de cobranca (React) nao usa mais (chama a funcao
// direto via window.*). Wrapper simetrico ao copyClientBillingLink pra nao
// perder o registro de "ultimo envio" nesse caminho novo, sem duplicar
// gravacao no listener vanilla existente (que continua intocado).
async function shareBillingByWhatsAppAndRecord(billing) {
  const mode = await shareBillingByWhatsApp(billing);
  billing.sendHistory ||= [];
  billing.sendHistory.push({ sentAt: new Date().toISOString(), channel: "WhatsApp", mode });
  saveState();
  return mode;
}

// Dados do relatorio de cobranca: a janela antiga (HTML) e a React desenham a partir disto.
function billingReportData(billingId) {
  const billing = state.billings.find((item) => item.id === billingId);
  if (!billing) return null;
  const client = clientById(billing.clientId);
  const details = billingDetails(billing);
  const maxValue = Math.max(details.serviceTotal, details.paymentTotal, Math.abs(details.previousBalance), 1);
  const selectedMethodIds = billing.paymentMethodIds || [];
  const methods = billing.paymentMethods?.length
    ? billing.paymentMethods
    : state.paymentMethods.filter((method) =>
      selectedMethodIds.length ? selectedMethodIds.includes(method.id) : method.active);
  const laterPayments = state.payments.filter((payment) => paymentWasAfterBilling(payment, billing));
  const dmy = (value) => String(value || "").split("-").reverse().join("/");
  return {
    id: billing.id,
    numberLabel: billing.billingNumber ? ` #${billing.billingNumber}` : "",
    clientName: client?.name || "",
    period: `${dmy(billing.startDate)} a ${dmy(billing.endDate)}`,
    status: billingCurrentStatus(billing),
    openAmount: billingOpenAmount(billing),
    previousBalance: details.previousBalance,
    serviceTotal: details.serviceTotal,
    paymentTotal: details.paymentTotal,
    laterTotal: laterPayments.reduce((sum, item) => sum + Number(item.amount), 0),
    canPay: billingOpenAmount(billing) > 0 && billing.status !== "Cancelada",
    canSharePaymentLink: billingOpenAmount(billing) > 0.001 && billing.status !== "Cancelada" && billingHasCardPaymentMethod(billing),
    canCancel: ["Aberta", "Parcial"].includes(billingCurrentStatus(billing)),
    payments: details.payments
      .slice()
      .sort((a, b) => String(a.date).localeCompare(String(b.date)))
      .map((item) => ({ id: item.id, date: dmy(item.date), amount: Number(item.amount) || 0, method: item.method || item.paymentMethod || "" })),
    barWidths: {
      previous: Math.abs(details.previousBalance) / maxValue * 100,
      service: details.serviceTotal / maxValue * 100,
      payment: details.paymentTotal / maxValue * 100,
    },
    requesterGroups: requesterServiceSummary(details.services),
    services: details.services.map((item) => ({
      id: item.id,
      date: dmy(item.date),
      description: item.description,
      reference: item.reference || "-",
      amount: item.amount,
    })),
    methods: methods.map((method) => ({ id: method.id, name: method.name, type: method.type, details: method.details || "", link: method.link || "" })),
  };
}

function openBillingReport(billingId) {
  const data = billingReportData(billingId);
  if (!data) return;
  if (reactDialogEnabled("gestor-servicos-react-relatorio-cobranca", "openReactBillingReport")) {
    window.openReactBillingReport(billingId);
    return;
  }
  function serviceTable(items) {
    const rows = items.map((item) => `<tr>
      <td>${item.date}</td>
      <td title="${escapeHtml(item.description)}">${escapeHtml(item.description)}</td>
      <td title="${escapeHtml(item.reference)}">${escapeHtml(item.reference)}</td>
      <td>${money.format(item.amount)}</td>
    </tr>`).join("");
    return `<table class="report-service-table">
      <thead><tr><th>Data</th><th>Serviço</th><th>Ref</th><th>Valor</th></tr></thead>
      <tbody>${rows || `<tr><td colspan="4">-</td></tr>`}</tbody>
    </table>`;
  }
  const serviceRows = data.services.length
    ? serviceTable(data.services)
    : `<p class="meta">Nenhum serviço neste período.</p>`;
  const requesterRows = data.requesterGroups.length ? data.requesterGroups.map((group) => `
    <article class="requester-summary-card">
      <div><strong>${escapeHtml(group.requester)}</strong><span>${group.count} serviço(s) - ${money.format(group.total)}</span></div>
      <ul>${group.services.map((service) => `<li>${escapeHtml(service.name)}: ${service.count} - ${money.format(service.total)}</li>`).join("")}</ul>
    </article>`).join("") : `<p class="meta">Nenhum solicitante informado neste período.</p>`;
  const methodRows = data.methods.length ? data.methods.map((method) => `
    <div class="payment-option">
      <strong>${escapeHtml(method.name)} (${escapeHtml(method.type)})</strong>
      <span>${escapeHtml(method.details)}</span>
      ${method.link ? `<br><a href="${escapeHtml(method.link)}" target="_blank">Abrir link de pagamento</a>` : ""}
    </div>`).join("") : `<p class="meta">Nenhuma forma de pagamento ativa.</p>`;

  document.getElementById("reportContent").innerHTML = `<section class="report">
    <div class="report-actions">
      <button class="primary" data-print-report>Imprimir / Salvar PDF</button>
      <button class="secondary whatsapp-action" data-share-whatsapp="${data.id}">WhatsApp</button>
      <button class="secondary" data-share-report="${data.id}">Compartilhar relatório</button>
      <button class="secondary" data-close-report>Cancelar</button>
      <button class="icon-button" data-close-report>×</button>
    </div>
    <header class="report-header">
      <div><span class="eyebrow">Relatório de cobrança${data.numberLabel}</span><h2>${escapeHtml(data.clientName)}</h2><p class="meta">${data.period}</p></div>
      <div><span class="meta">${data.status}</span><strong class="hero-value" style="font-size:36px">${money.format(data.openAmount)}</strong></div>
    </header>
    <div class="report-summary">
      <article><span class="meta">Saldo anterior</span><strong>${money.format(data.previousBalance)}</strong></article>
      <article><span class="meta">Serviços</span><strong>${money.format(data.serviceTotal)}</strong></article>
      <article><span class="meta">Pagamentos</span><strong>${money.format(data.paymentTotal)}</strong></article>
      <article><span class="meta">Baixas após cobrança</span><strong>${money.format(data.laterTotal)}</strong></article>
    </div>
    <h3>Resumo gráfico</h3>
    <div class="chart">
      <div class="chart-row"><span>Saldo anterior</span><div class="chart-track"><div class="chart-bar" style="width:${data.barWidths.previous}%"></div></div><strong>${money.format(data.previousBalance)}</strong></div>
      <div class="chart-row"><span>Serviços</span><div class="chart-track"><div class="chart-bar" style="width:${data.barWidths.service}%"></div></div><strong>${money.format(data.serviceTotal)}</strong></div>
      <div class="chart-row"><span>Pagamentos</span><div class="chart-track"><div class="chart-bar credit" style="width:${data.barWidths.payment}%"></div></div><strong>${money.format(data.paymentTotal)}</strong></div>
    </div>
    <h3>Resumo por solicitante</h3>
    <div class="requester-summary-list">${requesterRows}</div>
    <h3>Serviços do período</h3>
    <div class="report-service-grid">${serviceRows}</div>
    <h3>Formas de pagamento</h3>
    <div class="payment-options">${methodRows}</div>
  </section>`;
  document.getElementById("reportDialog").showModal();
}

function whatsappPhone(client) {
  const digits = String(client?.phone || "").replace(/\D/g, "");
  if (!digits) return "";
  return digits.length === 10 || digits.length === 11 ? `55${digits}` : digits;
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

function whatsappWebFallback(phone, text) {
  const base = window.matchMedia("(pointer: coarse)").matches
    ? "https://api.whatsapp.com/send"
    : "https://web.whatsapp.com/send";
  return `${base}?${phone ? `phone=${phone}&` : ""}text=${encodeURIComponent(text)}`;
}

async function issueClientAccess(billing) {
  const { data } = await window.supabaseClient.auth.getSession();
  const accessToken = data.session?.access_token;
  if (!accessToken) throw new Error("Sua sessão administrativa expirou.");

  const response = await fetch("/.netlify/functions/issue-client-access", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`
    },
    body: JSON.stringify({
      clientId: billing.clientId,
      billingId: billing.id,
      historyEnabled: Boolean(billing.historyEnabled)
    })
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Não foi possível gerar o acesso do cliente.");
  return result;
}

async function updateClientHistoryAccess(billing, enabled) {
  const { data } = await window.supabaseClient.auth.getSession();
  const accessToken = data.session?.access_token;
  if (!accessToken) throw new Error("Sua sessão administrativa expirou.");

  const response = await fetch("/.netlify/functions/update-client-history-access", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      clientId: billing.clientId,
      billingId: billing.id,
      enabled
    })
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Não foi possível alterar o acesso ao histórico.");
  return result;
}

async function cancelClientAccess(billing) {
  const { data } = await window.supabaseClient.auth.getSession();
  const accessToken = data.session?.access_token;
  if (!accessToken) throw new Error("Sua sessão administrativa expirou.");

  const response = await fetch("/.netlify/functions/cancel-client-access", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ billingId: billing.id })
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.success) {
    throw new Error(result.error || "Não foi possível cancelar o acesso do cliente.");
  }
  return result;
}

function apiBrasilQrCode(result) {
  const candidate = result?.qrcode
    || result?.qrCode
    || result?.data?.qrcode
    || result?.data?.qrCode
    || "";
  if (typeof candidate !== "string" || !candidate.trim()) return "";
  if (/^data:image\//i.test(candidate) || /^https?:\/\//i.test(candidate)) return candidate;
  return `data:image/png;base64,${candidate.replace(/\s/g, "")}`;
}

async function startApiBrasilWhatsApp({ number, forceClearCache }) {
  const { data } = await window.supabaseClient.auth.getSession();
  const accessToken = data.session?.access_token;
  if (!accessToken) throw new Error("Sua sessão administrativa expirou.");

  const response = await fetch("/.netlify/functions/apibrasil-whatsapp-start-background", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      qrcode: true,
      number: number || undefined,
      forceClearCache
    })
  });
  const result = await response.json().catch(() => ({ accepted: response.ok }));
  if (!response.ok) throw new Error(result.error || "Não foi possível iniciar o WhatsApp.");
  return result;
}

async function apiBrasilWhatsAppStatus() {
  const { data } = await window.supabaseClient.auth.getSession();
  const accessToken = data.session?.access_token;
  if (!accessToken) throw new Error("Sua sessão administrativa expirou.");
  const response = await fetch("/.netlify/functions/apibrasil-whatsapp-status", {
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Não foi possível consultar o WhatsApp.");
  return result;
}

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function pollApiBrasilWhatsApp(onUpdate) {
  const terminalStatuses = new Set([
    "inChat", "isLogged", "qrReadSuccess", "autocloseCalled", "browserClose",
    "desconnectedMobile", "phoneNotConnected", "qrReadError", "qrReadFail",
    "serverClose", "APIBRASIL_TIMEOUT", "APIBRASIL_NETWORK_ERROR", "error"
  ]);
  for (let attempt = 0; attempt < 45; attempt += 1) {
    await wait(3000);
    const result = await apiBrasilWhatsAppStatus();
    onUpdate(result);
    const isErrorStatus = /^(HTTP_\d+|APIBRASIL_|error$)/i.test(result.status || "");
    if (result.qr_code || terminalStatuses.has(result.status) || isErrorStatus) {
      if (isErrorStatus) {
        throw new Error(result.message || `A APIBrasil retornou ${result.status}.`);
      }
      return result;
    }
  }
  throw new Error("A APIBrasil ainda está processando. Aguarde um pouco e tente consultar novamente.");
}

// Inicia a sessao do WhatsApp (APIBrasil) e acompanha ate ter QR Code ou um estado final.
// Usada pela janela antiga e pela React; onUpdate recebe cada resposta de status.
async function connectApiBrasilWhatsApp({ number, forceClearCache }, onUpdate) {
  await startApiBrasilWhatsApp({ number: String(number || "").replace(/\D/g, ""), forceClearCache: Boolean(forceClearCache) });
  return pollApiBrasilWhatsApp((result) => onUpdate({
    status: result.status || "Processando",
    message: result.message || "Aguardando atualização da APIBrasil.",
    qrSource: apiBrasilQrCode({ qrcode: result.qr_code })
  }));
}

document.addEventListener("click", async (event) => {
  if (event.target.closest("[data-select-entry], [data-select-all-entries], [data-select-supplier-entry], [data-select-all-supplier-entries]")) return;
  const tab = event.target.closest("[data-view]");
  const clientTab = event.target.closest("[data-client-view]");
  const opener = event.target.closest("[data-open-view]");
  const dialogButton = event.target.closest("[data-dialog]");
  const dashboardTab = event.target.closest("[data-dashboard-tab]");
  const dashboardPeriodButton = event.target.closest("[data-dashboard-period]");
  const dashboardMonthButton = event.target.closest("[data-dashboard-month]");
  const clientDialogTab = event.target.closest("[data-client-dialog-tab]");
  const soundAlertButton = event.target.closest("#soundAlertButton, #settingsSoundShortcut, [data-settings-sound-shortcut]");
  const clientServiceScrollButton = event.target.closest("[data-scroll-client-services]");
  const addRequesterButton = event.target.closest("#addRequesterButton");
  const addManagedRequesterButton = event.target.closest("[data-add-managed-requester]");
  const selectManagedRequesterButton = event.target.closest("[data-select-managed-requester]");
  const editManagedRequesterButton = event.target.closest("[data-edit-managed-requester]");
  const deleteManagedRequesterButton = event.target.closest("[data-delete-managed-requester]");
  const retryRemoteLoadButton = event.target.closest("[data-retry-remote-load]");
  const closeRemoteLoadButton = event.target.closest("[data-close-remote-load]");
  if (retryRemoteLoadButton) {
    await initializeRemoteState(true);
    return;
  }
  if (closeRemoteLoadButton) {
    closeRemoteLoadError();
    return;
  }
  if (clientDialogTab) {
    setClientDialogTab(clientDialogTab.dataset.clientDialogTab);
    return;
  }
  if (addRequesterButton) {
    const form = document.getElementById("serviceForm");
    syncServiceClientSelection();
    const result = addClientRequester(form.elements.clientId.value, form.elements.requestedBy.value);
    showAppAlert(result.ok ? "Solicitante cadastrado." : result.message, { type: result.ok ? "success" : "warning" });
    updateServiceRequesterOptions();
    if (result.ok) saveState();
    return;
  }
  if (addManagedRequesterButton) {
    const form = addManagedRequesterButton.closest("form");
    const clientId = form.elements.clientId.value;
    if (saveManagedRequester(clientId, form.elements.requesterName.value)) form.elements.requesterName.value = "";
    return;
  }
  if (selectManagedRequesterButton) {
    const form = selectManagedRequesterButton.closest("form");
    form.elements.selectedRequesterId.value = selectManagedRequesterButton.dataset.selectManagedRequester;
    renderClientRequesterManager(form.elements.clientId.value);
    return;
  }
  if (editManagedRequesterButton) {
    const form = editManagedRequesterButton.closest("form");
    const requesterId = form?.elements.selectedRequesterId.value;
    const requester = (state.clientRequesters || []).find((item) => item.id === requesterId);
    if (!requester) {
      showAppAlert("Selecione um solicitante para editar.", { type: "warning" });
      return;
    }
    const name = prompt("Nome do solicitante:", requester.name);
    if (name === null) return;
    const outcome = renameManagedRequester(requester.id, name);
    if (!outcome.ok) {
      showAppAlert(outcome.error, { type: "warning" });
      return;
    }
    showAppAlert("Solicitante atualizado com sucesso.", { type: "success" });
    return;
  }
  if (deleteManagedRequesterButton) {
    const form = deleteManagedRequesterButton.closest("form");
    const requesterId = form?.elements.selectedRequesterId.value;
    const requester = (state.clientRequesters || []).find((item) => item.id === requesterId);
    if (!requester) {
      showAppAlert("Selecione um solicitante para excluir.", { type: "warning" });
      return;
    }
    if (!(await showAppConfirm(`Excluir o solicitante "${requester.name}"?`))) return;
    form.elements.selectedRequesterId.value = "";
    deleteManagedRequester(requester.id);
    showAppAlert("Solicitante excluído com sucesso.", { type: "success" });
    return;
  }
  if (soundAlertButton) {
    soundAlertsEnabled = !soundAlertsEnabled;
    localStorage.setItem(SOUND_ALERTS_KEY, String(soundAlertsEnabled));
    if (soundAlertsEnabled) {
      await enableAlertAudio().catch(() => {});
      notifyAttention();
      showToast("Alertas sonoros ativados neste aparelho.");
    } else {
      showToast("Alertas sonoros desativados neste aparelho.");
    }
    updateSoundAlertButton();
    return;
  }
  if (clientServiceScrollButton) {
    const target = document.getElementById(clientServiceScrollButton.dataset.scrollClientServices);
    document.querySelectorAll("[data-scroll-client-services]").forEach((button) => {
      button.classList.toggle("active", button.dataset.scrollClientServices === clientServiceScrollButton.dataset.scrollClientServices);
    });
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }
  if (dashboardTab) {
    activeDashboardTab = dashboardTab.dataset.dashboardTab;
    renderDashboardV2();
  }
  const requestTabButton = event.target.closest("[data-request-tab]");
  if (requestTabButton) {
    activeRequestsTab = requestTabButton.dataset.requestTab;
    document.querySelectorAll("[data-request-tab]").forEach((button) => {
      button.classList.toggle("active", button.dataset.requestTab === activeRequestsTab);
    });
    document.getElementById("requestsTabPanel").classList.toggle("hidden", activeRequestsTab !== "requests");
    document.getElementById("trackingLinksTabPanel").classList.toggle("hidden", activeRequestsTab !== "links");
    if (activeRequestsTab === "links") renderTrackingLinksPanel();
    return;
  }
  const refreshTrackingLinksButton = event.target.closest("[data-refresh-tracking-links]");
  if (refreshTrackingLinksButton) {
    renderTrackingLinksPanel();
    return;
  }
  const copyTrackingLink = event.target.closest("[data-copy-tracking-link]");
  if (copyTrackingLink) {
    await copyText(copyTrackingLink.dataset.copyTrackingLink, "Link");
    return;
  }
  const copyTrackingIdentifier = event.target.closest("[data-copy-tracking-identifier]");
  if (copyTrackingIdentifier) {
    await copyText(copyTrackingIdentifier.dataset.copyTrackingIdentifier, "Identificador");
    return;
  }
  const copyTrackingPassword = event.target.closest("[data-copy-tracking-password]");
  if (copyTrackingPassword) {
    await copyText(copyTrackingPassword.dataset.copyTrackingPassword, "Senha");
    return;
  }
  const deleteTrackingLinkButton = event.target.closest("[data-delete-tracking-link]");
  if (deleteTrackingLinkButton) {
    if (await showAppConfirm("Excluir este link? O acesso e a senha deixam de funcionar imediatamente.")) {
      deleteTrackingLinkButton.disabled = true;
      try {
        const { data } = await window.supabaseClient.auth.getSession();
        const accessToken = data.session?.access_token;
        if (!accessToken) throw new Error("Sua sessão administrativa expirou.");
        const response = await fetch("/.netlify/functions/admin-tracking-links", {
          method: "DELETE",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${accessToken}`
          },
          body: JSON.stringify({ id: deleteTrackingLinkButton.dataset.deleteTrackingLink })
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || "Não foi possível excluir o link.");
        showAppAlert("Link excluído.", { type: "success" });
        renderTrackingLinksPanel();
      } catch (error) {
        console.error(error);
        showAppAlert(error.message, { type: "error" });
        deleteTrackingLinkButton.disabled = false;
      }
    }
    return;
  }
  if (clientTab) {
    showView(clientTab.dataset.clientView);
    return;
  }
  if (dashboardPeriodButton) {
    dashboardPeriod = dashboardPeriodButton.dataset.dashboardPeriod === "week"
      ? currentOperationalWeek()
      : monthPeriod();
    document.querySelectorAll("[data-dashboard-period]").forEach((button) => {
      button.classList.toggle("active", button === dashboardPeriodButton);
    });
    renderDashboardV2();
  }
  if (dashboardMonthButton) {
    const reference = new Date(`${dashboardPeriod?.startDate || localDateKey(new Date())}T12:00:00`);
    reference.setDate(1);
    reference.setMonth(reference.getMonth() + Number(dashboardMonthButton.dataset.dashboardMonth));
    dashboardPeriod = monthPeriod(reference);
    document.querySelectorAll("[data-dashboard-period]").forEach((button) => {
      button.classList.toggle("active", button.dataset.dashboardPeriod === "month");
    });
    renderDashboardV2();
  }
  if (tab) showView(tab.dataset.view);
  if (opener) showView(opener.dataset.openView);
  const serviceStatusShortcut = event.target.closest("[data-service-status-shortcut]");
  if (serviceStatusShortcut) {
    document.getElementById("serviceStatusFilter").value = serviceStatusShortcut.dataset.serviceStatusShortcut;
    showView("services");
    renderServices();
    return;
  }
  const attentionChip = event.target.closest("[data-attention]");
  if (attentionChip) {
    const kind = attentionChip.dataset.attention;
    if (kind === "overdue-billings") {
      billingOverdueOnly = true;
      document.getElementById("billingOverdueStartFilter").value = "";
      document.getElementById("billingOverdueEndFilter").value = "";
      showView("billing");
      renderBillings();
    } else if (kind === "overdue-services") {
      document.getElementById("serviceStatusFilter").value = "A fazer";
      showView("services");
      renderServices();
    } else if (kind === "new-requests") {
      document.getElementById("requestStatusFilter").value = "Novo";
      showView("requests");
      renderServiceRequests();
    }
    return;
  }
  const paymentDashboardFilter = event.target.closest("[data-payment-dashboard-filter]");
  const importRequestButton = event.target.closest("[data-import-client-request]");
  const cancelRequestButton = event.target.closest("[data-cancel-client-request]");
  const deleteRequestButton = event.target.closest("[data-delete-client-request]");
  const importRequestFromDialog = event.target.closest("[data-import-request-button]");
  if (importRequestButton) {
    importClientRequest(importRequestButton.dataset.importClientRequest);
    return;
  }
  if (deleteRequestButton) {
    const requestId = deleteRequestButton.dataset.deleteClientRequest;
    if (await showAppConfirm("Excluir este pedido do historico?")) {
      state.serviceRequests = (state.serviceRequests || []).filter((item) => item.id !== requestId);
      try {
        const result = await window.dataStore?.deleteClientServiceRequest?.(requestId);
        if (result?.error) throw result.error;
        showAppAlert("Pedido excluído com sucesso.", { type: "success" });
      } catch (error) {
        console.error(error);
        showAppAlert("O pedido saiu desta tela, mas não foi possível excluir no banco agora.", { type: "error" });
      }
      saveState();
    }
    return;
  }
  if (cancelRequestButton) {
    const request = (state.serviceRequests || []).find((item) => item.id === cancelRequestButton.dataset.cancelClientRequest);
    if (request && await showAppConfirm("Cancelar este pedido recebido do cliente?")) {
      request.status = "Cancelado";
      request.updatedAt = new Date().toISOString();
      try {
        await window.dataStore?.updateClientServiceRequest?.(request.id, {
          status: "Cancelado",
          updated_at: request.updatedAt
        });
        showAppAlert("Pedido cancelado com sucesso.", { type: "success" });
      } catch (error) {
        console.error(error);
        showAppAlert("O pedido foi cancelado nesta tela, mas não foi possível atualizar no banco agora.", { type: "error" });
      }
      saveState();
    }
    return;
  }
  if (importRequestFromDialog) {
    choosePendingRequestForForm();
    return;
  }
  if (paymentDashboardFilter) {
    const filter = paymentDashboardFilter.dataset.paymentDashboardFilter;
    if (filter === "overdue") {
      billingOverdueOnly = true;
      document.getElementById("billingOverdueStartFilter").value = "";
      document.getElementById("billingOverdueEndFilter").value = "";
    } else {
      billingOverdueOnly = false;
      document.getElementById("billingStatusFilter").value = filter;
    }
    showView("billing");
    renderBillings();
  }
  if (event.target.closest("#notificationButton")) {
    renderNotifications();
    if (reactDialogEnabled("gestor-servicos-react-central-alertas", "openReactNotifications")) window.openReactNotifications();
    else document.getElementById("notificationDialog").showModal();
  }
  const notificationTarget = event.target.closest("[data-notification-target]");
  const readAlertButton = event.target.closest("[data-read-alert]");
  const deleteAlertMessageButton = event.target.closest("[data-delete-alert-message]");
  if (readAlertButton) {
    markAlertRead(readAlertButton.dataset.readAlert);
    return;
  }
  if (deleteAlertMessageButton) {
    deleteAlertMessage(deleteAlertMessageButton.dataset.deleteAlertMessage);
    return;
  }
  if (notificationTarget) {
    document.getElementById("notificationDialog").close();
    openAlertTarget(notificationTarget.dataset.notificationTarget);
  }
  if (dialogButton) {
    if (dialogButton.dataset.dialog === "trackingDialog") {
      openTrackingForm();
      return;
    }
    if (dialogButton.dataset.dialog === "clientDialog") openClientForm();
    else if (dialogButton.dataset.dialog === "catalogDialog") openCatalogForm();
    else if (dialogButton.dataset.dialog === "signatureDialog") openSignatureDialog("saved");
    else if (dialogButton.dataset.dialog === "savedSignaturesDialog") openSignatureDialog("saved");
    else if (dialogButton.dataset.dialog === "serviceDialog") {
      const preferredClient = uniqueClientMatch(document.getElementById("serviceClientNameFilter").value);
      openEntryForm(null, preferredClient?.id || "");
    }
    else if (dialogButton.dataset.dialog === "paymentDialog") openPaymentForm();
    else if (dialogButton.dataset.dialog === "paymentLinkDialog") openPaymentLinkForm();
    else if (dialogButton.dataset.dialog === "paymentMethodDialog") openPaymentMethodForm();
    else if (dialogButton.dataset.dialog === "priceTableDialog") openPriceTableForm();
    else if (dialogButton.dataset.dialog === "whatsappDialog" && reactDialogEnabled("gestor-servicos-react-whatsapp", "openReactWhatsApp")) window.openReactWhatsApp();
    else if ((dialogButton.dataset.dialog === "billingDialog" || dialogButton.dataset.dialog === "billingBatchDialog") && reactBillingEnabled()) {
      window.openReactBilling(dialogButton.dataset.dialog === "billingBatchDialog");
    }
    else {
      setDefaultDates();
      if (dialogButton.dataset.dialog === "billingDialog") {
        renderBillingPaymentMethods();
        billingWizard.activate(window.matchMedia("(max-width: 1024px)").matches);
      }
      if (dialogButton.dataset.dialog === "billingBatchDialog") {
        renderBillingPaymentMethods("billingBatchPaymentMethods");
        const batchForm = document.getElementById("billingBatchForm");
        const week = currentOperationalWeek();
        batchForm.elements.startDate.value = week.startDate;
        batchForm.elements.endDate.value = week.endDate;
        billingBatchWizard.activate(window.matchMedia("(max-width: 1024px)").matches);
      }
      document.getElementById(dialogButton.dataset.dialog).showModal();
    }
  }
  const closeDialogButton = event.target.closest("[data-close-dialog]");
  if (closeDialogButton) closeDialogButton.closest("dialog")?.close();
  const removeReferenceButton = event.target.closest("[data-remove-reference]");
  if (removeReferenceButton) {
    serviceReferenceValues.splice(Number(removeReferenceButton.dataset.removeReference), 1);
    renderReferenceList();
  }
  const removeAdditionalServiceButton = event.target.closest("[data-remove-additional-service]");
  if (removeAdditionalServiceButton) {
    const removeIndex = Number(removeAdditionalServiceButton.dataset.removeAdditionalService);
    const target = additionalServiceValues[removeIndex];
    if (!target?.id || await showAppConfirm("Remover este serviço complementar já salvo? Ele será excluído ao salvar o lançamento.")) {
      additionalServiceValues.splice(removeIndex, 1);
      if (!additionalServiceValues.length) {
        document.getElementById("serviceForm").elements.hasAdditionalServices.checked = false;
        document.getElementById("additionalServicesSection").classList.add("hidden");
      }
      renderAdditionalServiceList();
    }
  }
  const continuationButton = event.target.closest("[data-entry-next]");
  if (continuationButton && entryContinuationResolver) {
    const resolve = entryContinuationResolver;
    entryContinuationResolver = null;
    document.getElementById("continueEntryDialog").close();
    resolve(continuationButton.dataset.entryNext);
  }

  const editClient = event.target.closest("[data-edit-client]");
  if (editClient) openClientForm(clientById(editClient.dataset.editClient));
  const manageClientRequesters = event.target.closest("[data-manage-client-requesters]");
  if (manageClientRequesters) openClientRequesterManager(clientById(manageClientRequesters.dataset.manageClientRequesters));
  const deleteClient = event.target.closest("[data-delete-client]");
  if (deleteClient) {
    const id = deleteClient.dataset.deleteClient;
    const linked = state.services.some((item) => item.clientId === id)
      || state.payments.some((item) => item.clientId === id)
      || state.billings.some((item) => item.clientId === id);
    if (linked) showAppAlert("Este cliente possui movimentações e não pode ser excluído.", { type: "warning" });
    else if (await showAppConfirm("Excluir este cliente?")) {
      state.clients = state.clients.filter((client) => client.id !== id);
      saveState();
      showAppAlert("Cliente excluído com sucesso.", { type: "success" });
    }
  }

  const editTable = event.target.closest("[data-edit-table]");
  if (editTable) openPriceTableForm(editTable.dataset.editTable);
  const deleteTable = event.target.closest("[data-delete-table]");
  if (deleteTable) {
    const name = deleteTable.dataset.deleteTable;
    if (state.clients.some((client) => client.priceGroup === name)) {
      showAppAlert("Esta tabela está vinculada a clientes e não pode ser excluída.", { type: "warning" });
    } else if (await showAppConfirm(`Excluir a ${name}?`)) {
      state.priceTables = state.priceTables.filter((table) => table !== name);
      state.catalog.forEach((item) => delete item.prices[name]);
      saveState();
      showAppAlert("Tabela excluída com sucesso.", { type: "success" });
    }
  }

  const editCatalog = event.target.closest("[data-edit-catalog]");
  if (editCatalog) openCatalogForm(state.catalog.find((item) => item.id === editCatalog.dataset.editCatalog));
  const deleteCatalog = event.target.closest("[data-delete-catalog]");
  if (deleteCatalog) {
    const id = deleteCatalog.dataset.deleteCatalog;
    if (state.services.some((item) => item.catalogId === id)) {
      showAppAlert("Este serviço já possui lançamentos e não pode ser excluído.", { type: "warning" });
    } else if (await showAppConfirm("Excluir este serviço?")) {
      state.catalog = state.catalog.filter((item) => item.id !== id);
      saveState();
      showAppAlert("Serviço excluído com sucesso.", { type: "success" });
    }
  }

  const viewEntryGroup = event.target.closest("[data-view-entry-group]");
  if (viewEntryGroup) openServiceQuickView(viewEntryGroup.dataset.viewEntryGroup);
  const editEntry = event.target.closest("[data-edit-entry]");
  if (editEntry) openEntryForm(state.services.find((item) => item.id === editEntry.dataset.editEntry));
  const cancelEntry = event.target.closest("[data-cancel-entry]");
  if (cancelEntry) openServiceCancellation(state.services.find((item) => item.id === cancelEntry.dataset.cancelEntry));
  const serviceStatusButton = event.target.closest("[data-service-status]");
  if (serviceStatusButton) {
    const entry = state.services.find((item) => item.id === serviceStatusButton.dataset.entryId);
    if (entry) {
      applyServiceStatus(entry, serviceStatusButton.dataset.serviceStatus);
      saveState();
    }
  }
  const requestDeliveryButton = event.target.closest("[data-request-delivery]");
  if (requestDeliveryButton) {
    const entry = state.services.find((item) => item.id === requestDeliveryButton.dataset.requestDelivery);
    if (entry) {
      if (!entry.deliveryCode) entry.deliveryCode = randomDeliveryCode();
      entry.confirmationRequestedAt = new Date().toISOString();
      entry.updatedAt = entry.confirmationRequestedAt;
      try {
        await navigator.clipboard.writeText(deliveryConfirmationMessage(entry));
        showAppAlert("Mensagem de confirmação copiada para enviar no WhatsApp.", { type: "success" });
      } catch {
        showAppAlert(deliveryConfirmationMessage(entry), { type: "info" });
      }
      saveState();
    }
  }
  const deleteEntry = event.target.closest("[data-delete-entry]");
  if (deleteEntry) openServiceDeletion(state.services.find((item) => item.id === deleteEntry.dataset.deleteEntry));

  const payBillingButton = event.target.closest("[data-pay-billing]");
  if (payBillingButton) {
    const billing = state.billings.find((item) => item.id === payBillingButton.dataset.payBilling);
    if (billing) openPaymentForm(null, billing, payBillingButton.dataset.paymentMode);
  }
  const paymentRow = event.target.closest("tr[data-payment-row]");
  if (paymentRow) {
    const rowId = paymentRow.dataset.paymentRow;
    selectedPaymentId = selectedPaymentId === rowId ? null : rowId;
    updatePaymentSelectionUI();
  }
  const paymentDetailsButton = event.target.closest("#paymentDetailsButton");
  if (paymentDetailsButton && selectedPaymentId) {
    const payment = state.payments.find((item) => item.id === selectedPaymentId);
    if (payment) openPaymentDetail(payment);
  }
  const paymentDetailEditButton = event.target.closest("#paymentDetailEditButton");
  if (paymentDetailEditButton) {
    const payment = state.payments.find((item) => item.id === selectedPaymentId);
    document.getElementById("paymentDetailDialog").close();
    if (payment) openPaymentForm(payment);
  }
  const paymentDetailDeleteButton = event.target.closest("#paymentDetailDeleteButton");
  if (paymentDetailDeleteButton && selectedPaymentId) {
    const payment = state.payments.find((item) => item.id === selectedPaymentId);
    await deletePaymentRecord(payment, { onCommitted: () => document.getElementById("paymentDetailDialog").close() });
  }

  const editMethod = event.target.closest("[data-edit-method]");
  if (editMethod) openPaymentMethodForm(state.paymentMethods.find((method) => method.id === editMethod.dataset.editMethod));
  const deleteMethod = event.target.closest("[data-delete-method]");
  if (deleteMethod && await showAppConfirm("Excluir esta forma de pagamento?")) {
    state.paymentMethods = state.paymentMethods.filter((method) => method.id !== deleteMethod.dataset.deleteMethod);
    saveState();
    showAppAlert("Forma de pagamento excluída com sucesso.", { type: "success" });
  }

  const reportButton = event.target.closest("[data-view-report]");
  if (reportButton) openBillingReport(reportButton.dataset.viewReport);
  const copyAccessButton = event.target.closest("[data-copy-access]");
  if (copyAccessButton) {
    const billing = state.billings.find((item) => item.id === copyAccessButton.dataset.billingId);
    const isPassword = copyAccessButton.dataset.copyAccess === "password";
    const value = isPassword ? billing?.password : billing?.identifier;
    if (value) await copyText(value, isPassword ? "Senha" : "Identificador");
  }
  const renewAccessButton = event.target.closest("[data-renew-access]");
  if (renewAccessButton) {
    const billing = state.billings.find((item) => item.id === renewAccessButton.dataset.renewAccess);
    renewAccessButton.disabled = true;
    renewAccessButton.textContent = "Gerando...";
    try {
      const credentials = await issueClientAccess(billing);
      billing.identifier = credentials.identifier;
      billing.password = credentials.password;
      await window.dataStore.upsertState(state);
      render();
      showAppAlert(`Novo acesso gerado.\n\nIdentificador: ${billing.identifier}\nSenha: ${billing.password}\n\nO acesso anterior foi invalidado.`, { type: "success" });
    } catch (error) {
      console.error(error);
      showAppAlert(error.message, { type: "error" });
      renewAccessButton.disabled = false;
      renewAccessButton.textContent = "Gerar novo acesso";
    }
  }
  const toggleHistoryButton = event.target.closest("[data-toggle-history]");
  if (toggleHistoryButton) {
    const billing = state.billings.find((item) => item.id === toggleHistoryButton.dataset.toggleHistory);
    if (billing) {
      const enabled = !billing.historyEnabled;
      toggleHistoryButton.disabled = true;
      try {
        await updateClientHistoryAccess(billing, enabled);
        billing.historyEnabled = enabled;
        await window.dataStore.upsertState(state);
        render();
        showAppAlert(enabled
          ? "Histórico liberado para este acesso."
          : "Histórico bloqueado imediatamente.", { type: "success" });
      } catch (error) {
        console.error(error);
        showAppAlert(error.message, { type: "error" });
        toggleHistoryButton.disabled = false;
      }
    }
  }
  const cancelBillingButton = event.target.closest("[data-cancel-billing]");
  if (cancelBillingButton) {
    const billing = state.billings.find((item) => item.id === cancelBillingButton.dataset.cancelBilling);
    const paidAmount = billing ? billingPaidAmount(billing) : 0;
    const confirmMessage = paidAmount > 0
      ? `Cancelar esta cobrança e liberar os lançamentos para um novo fechamento? O valor já recebido (${money.format(paidAmount)}) fica como crédito do cliente.`
      : "Cancelar esta cobrança e liberar os lançamentos para um novo fechamento?";
    if (billing && await showAppConfirm(confirmMessage)) {
      try {
        await cancelClientAccess(billing);
        releaseRolledBillings(billing);
        billing.status = "Cancelada";
        billing.active = false;
        state.services.forEach((item) => {
          if (item.billingId === billing.id) item.billingId = null;
        });
        state.payments.forEach((item) => {
          if (item.billingId === billing.id) item.billingId = null;
        });
        saveState();
        showAppAlert("Cobrança cancelada com sucesso.", { type: "success" });
      } catch (error) {
        console.error(error);
        showAppAlert(error.message, { type: "error" });
      }
    }
  }
  const deleteBillingButton = event.target.closest("[data-delete-billing]");
  if (deleteBillingButton) {
    const billing = state.billings.find((item) => item.id === deleteBillingButton.dataset.deleteBilling);
    const hasLaterBilling = billing && billing.status !== "Cancelada" && state.billings.some((item) =>
      item.clientId === billing.clientId
      && item.id !== billing.id
      && item.createdAt > billing.createdAt
    );
    if (hasLaterBilling) {
      showAppAlert("Esta cobrança não pode ser excluída porque já existe uma cobrança mais recente para o cliente.", { type: "warning" });
    } else if (billing && await showAppConfirm(
      "Excluir definitivamente esta cobrança?\n\n"
      + "Os serviços e pagamentos continuarão registrados e ficarão disponíveis para um novo fechamento."
    )) {
      deleteBillingButton.disabled = true;
      try {
        await cancelClientAccess(billing);
        releaseRolledBillings(billing);
        state.services.forEach((item) => {
          if (item.billingId === billing.id) item.billingId = null;
        });
        state.payments.forEach((item) => {
          if (item.billingId === billing.id) item.billingId = null;
        });
        state.billings = state.billings.filter((item) => item.id !== billing.id);
        writeLocalStateCache();
        if (remoteReady && window.dataStore) await window.dataStore.upsertState(state);
        render();
        showAppAlert("Cobrança excluída. Os lançamentos foram liberados para um novo fechamento.", { type: "success" });
      } catch (error) {
        console.error(error);
        showAppAlert(error.message || "Não foi possível excluir a cobrança.", { type: "error" });
        deleteBillingButton.disabled = false;
      }
    }
  }
  const deleteClientBillingsButton = event.target.closest("#billingDeleteClientButton");
  if (deleteClientBillingsButton) {
    const targetClientId = deleteClientBillingsButton.dataset.clientId;
    const targetBillings = state.billings.filter((item) => item.clientId === targetClientId);
    if (targetClientId && targetBillings.length && await showAppConfirm(
      `Excluir definitivamente TODAS as ${targetBillings.length} cobrança(s) de ${escapeHtml(clientById(targetClientId)?.name || "este cliente")}?\n\n`
      + "Os serviços e pagamentos vinculados continuarão registrados e ficarão disponíveis para um novo fechamento. Esta ação não pode ser desfeita."
    )) {
      deleteClientBillingsButton.disabled = true;
      try {
        for (const billing of targetBillings) {
          try {
            await cancelClientAccess(billing);
          } catch (error) {
            console.error(`Falha ao cancelar acesso da cobrança ${billing.id}:`, error);
          }
          state.services.forEach((item) => {
            if (item.billingId === billing.id) item.billingId = null;
          });
          state.payments.forEach((item) => {
            if (item.billingId === billing.id) item.billingId = null;
          });
        }
        const targetIds = new Set(targetBillings.map((item) => item.id));
        state.billings = state.billings.filter((item) => !targetIds.has(item.id));
        writeLocalStateCache();
        if (remoteReady && window.dataStore) await window.dataStore.upsertState(state);
        render();
        showAppAlert(`${targetBillings.length} cobrança(s) excluída(s).`, { type: "success" });
      } catch (error) {
        console.error(error);
        showAppAlert(error.message || "Não foi possível excluir as cobranças deste cliente.", { type: "error" });
      } finally {
        deleteClientBillingsButton.disabled = false;
      }
    }
  }
  if (event.target.closest("[data-close-report]")) document.getElementById("reportDialog").close();
  if (event.target.closest("[data-print-report]")) window.print();
  const whatsappButton = event.target.closest("[data-share-whatsapp]");
  if (whatsappButton) {
    const billing = state.billings.find((item) => item.id === whatsappButton.dataset.shareWhatsapp);
    if (billing) {
      try {
        whatsappButton.disabled = true;
        whatsappButton.textContent = "Gerando link...";
        const mode = await shareBillingByWhatsApp(billing);
        billing.sendHistory ||= [];
        billing.sendHistory.push({ sentAt: new Date().toISOString(), channel: "WhatsApp", mode });
        saveState();
      } catch (error) {
        console.error(error);
        showAppAlert(error.message || "Não foi possível abrir o WhatsApp.", { type: "error" });
      } finally {
        whatsappButton.disabled = false;
        whatsappButton.textContent = "WhatsApp";
      }
    }
  }
  const sharePaymentLinkButton = event.target.closest("[data-share-payment-link]");
  if (sharePaymentLinkButton) {
    const billing = state.billings.find((item) => item.id === sharePaymentLinkButton.dataset.sharePaymentLink);
    if (billing) {
      try {
        sharePaymentLinkButton.disabled = true;
        sharePaymentLinkButton.textContent = "Gerando link...";
        const url = await issueClientMagicLink(billing);
        await copyText(url, "Link de pagamento");
      } catch (error) {
        console.error(error);
        showAppAlert(error.message || "Não foi possível gerar o link de pagamento.", { type: "error" });
      } finally {
        sharePaymentLinkButton.disabled = false;
        sharePaymentLinkButton.textContent = "Compartilhar link de pagamento";
      }
    }
  }
  const copyPaymentLinkButton = event.target.closest("[data-copy-payment-link]");
  if (copyPaymentLinkButton) {
    const url = document.getElementById("paymentLinkResultUrl").textContent;
    if (url) await copyText(url, "Link de pagamento");
  }
  const copyPendingPaymentLinkButton = event.target.closest("[data-copy-pending-payment-link]");
  if (copyPendingPaymentLinkButton) {
    await copyText(copyPendingPaymentLinkButton.dataset.copyPendingPaymentLink, "Link de pagamento");
  }
  const cancelPendingPaymentLinkButton = event.target.closest("[data-cancel-pending-payment-link]");
  if (cancelPendingPaymentLinkButton) {
    const id = cancelPendingPaymentLinkButton.dataset.cancelPendingPaymentLink;
    if (await showAppConfirm("Excluir este link de pagamento? Ele some da lista de pendentes; se o cliente já tiver aberto o link, o pagamento ainda será aceito normalmente se ele concluir.")) {
      try {
        cancelPendingPaymentLinkButton.disabled = true;
        await window.dataStore.cancelPaymentLink(id);
        const link = state.paymentLinks.find((item) => item.id === id);
        if (link) link.status = "cancelled";
        renderPaymentLinksPending();
        showAppAlert("Link de pagamento excluído.", { type: "success" });
      } catch (error) {
        console.error(error);
        showAppAlert(error.message || "Não foi possível excluir o link.", { type: "error" });
        cancelPendingPaymentLinkButton.disabled = false;
      }
    }
  }
  const sharePaymentLinkWhatsAppButton = event.target.closest("[data-share-payment-link-whatsapp]");
  if (sharePaymentLinkWhatsAppButton) {
    const url = document.getElementById("paymentLinkResultUrl").textContent;
    if (url) {
      const form = document.getElementById("paymentLinkForm");
      const client = clientById(form.elements.clientId.value);
      const phone = whatsappPhone(client);
      const text = `Olá, ${client?.name || ""}!\n\nSegue o link para pagamento:\n\n${url}`;
      openWhatsApp(
        `whatsapp://send?${phone ? `phone=${phone}&` : ""}text=${encodeURIComponent(text)}`,
        whatsappWebFallback(phone, text)
      );
    }
  }
  const shareReportButton = event.target.closest("[data-share-report]");
  if (shareReportButton) {
    const billing = state.billings.find((item) => item.id === shareReportButton.dataset.shareReport);
    if (billing) {
      try {
        const mode = await shareBillingReport(billing);
        if (!mode) return;
        billing.sendHistory ||= [];
        billing.sendHistory.push({ sentAt: new Date().toISOString(), channel: "Relatório", mode });
        saveState();
      } catch (error) {
        console.error(error);
        showAppAlert("Não foi possível compartilhar o relatório.", { type: "error" });
      }
    }
  }
});

document.querySelector('#clientForm input[name="document"]').addEventListener("input", (event) => {
  event.target.value = formatCpfCnpjInput(event.target.value);
});

// Gravacao do cadastro de cliente (dialogo antigo e React em src/adminDialogs). Recebe os campos
// ja lidos; devolve { ok:false, error, field } ou { ok:true }. Os obrigatorios sao os mesmos do
// formulario (Nome, WhatsApp, Tabela de precos).
const CLIENT_TEXT_FIELDS = ["name", "phone", "document", "email", "contactName", "zipCode", "address",
  "addressNumber", "addressComplement", "neighborhood", "city", "state", "notes"];

function saveClient(input, { onCommitted } = {}) {
  const text = (name) => String(input[name] ?? "").trim();
  if (!text("name")) return { ok: false, error: "Informe o nome do cliente.", field: "name" };
  if (!text("phone")) return { ok: false, error: "Informe o WhatsApp do cliente.", field: "phone" };
  if (!input.priceGroup) return { ok: false, error: "Selecione a tabela de preços.", field: "priceGroup" };
  const client = { id: input.clientId || crypto.randomUUID() };
  const existingClient = state.clients.find((item) => item.id === client.id);
  client.code = existingClient?.code || nextAutoCode(state.clients);
  CLIENT_TEXT_FIELDS.forEach((name) => { client[name] = text(name); });
  client.state = client.state.toUpperCase();
  client.priceGroup = input.priceGroup;
  client.billingFrequency = input.billingFrequency || "semanal";
  const index = state.clients.findIndex((item) => item.id === client.id);
  const isNewClient = index < 0;
  if (index >= 0) state.clients[index] = client;
  else state.clients.push(client);
  onCommitted?.();
  saveState();
  showAppAlert(isNewClient ? "Cliente cadastrado com sucesso." : "Cliente atualizado com sucesso.", { type: "success" });
  return { ok: true, client };
}

document.getElementById("clientForm").addEventListener("submit", (event) => {
  if (event.submitter?.value === "cancel") return;
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  const input = { clientId: data.get("clientId"), priceGroup: data.get("priceGroup"), billingFrequency: data.get("billingFrequency") };
  CLIENT_TEXT_FIELDS.forEach((name) => { input[name] = data.get(name); });
  const result = saveClient(input, {
    onCommitted: () => {
      form.reset();
      form.closest("dialog").close();
    }
  });
  if (!result.ok) {
    showAppAlert(result.error, { type: "warning" });
    setClientDialogTab("main");
    form.elements[result.field]?.focus();
  }
});

function openPriceTableForm(originalName = "") {
  if (reactDialogEnabled("gestor-servicos-react-tabela-precos", "openReactPriceTable")) {
    window.openReactPriceTable(originalName);
    return;
  }
  const form = document.getElementById("priceTableForm");
  form.reset();
  form.elements.originalName.value = originalName;
  form.elements.name.value = originalName;
  document.getElementById("priceTableDialogTitle").textContent = originalName ? "Editar tabela" : "Nova tabela";
  document.getElementById("priceTableDialog").showModal();
}

// Gravacao da tabela de precos (dialogo antigo e React). Recebe { originalName, name }; renomear
// leva junto os clientes e os precos do catalogo. Devolve { ok:false, error, field } ou { ok:true }.
function savePriceTable(input, { onCommitted } = {}) {
  const originalName = input.originalName || "";
  const name = String(input.name || "").trim();
  if (!name) return { ok: false, error: "Informe o nome da tabela.", field: "name" };
  if (state.priceTables.some((table) => table === name && table !== originalName)) {
    return { ok: false, error: "Já existe uma tabela com este nome.", field: "name" };
  }
  if (originalName) {
    state.priceTables = state.priceTables.map((table) => table === originalName ? name : table);
    state.clients = state.clients.map((client) => client.priceGroup === originalName ? { ...client, priceGroup: name } : client);
    state.catalog = state.catalog.map((item) => {
      const prices = { ...item.prices, [name]: item.prices[originalName] || 0 };
      if (name !== originalName) delete prices[originalName];
      return { ...item, prices };
    });
  } else {
    state.priceTables.push(name);
    state.catalog = state.catalog.map((item) => ({ ...item, prices: { ...item.prices, [name]: 0 } }));
  }
  onCommitted?.();
  saveState();
  showAppAlert(originalName ? "Tabela atualizada com sucesso." : "Tabela cadastrada com sucesso.", { type: "success" });
  return { ok: true };
}

document.getElementById("priceTableForm").addEventListener("submit", (event) => {
  if (event.submitter?.value === "cancel") return;
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  const result = savePriceTable({ originalName: data.get("originalName"), name: data.get("name") }, {
    onCommitted: () => { form.reset(); form.closest("dialog").close(); }
  });
  if (!result.ok) showAppAlert(result.error, { type: "warning" });
});

(() => {
  const catalogForm = document.getElementById("catalogForm");
  const refreshServiceOptions = () => renderCatalogSupplierServiceOptions();
  catalogForm.elements.linkSupplierSearch.addEventListener("input", refreshServiceOptions);
  catalogForm.elements.linkSupplierSearch.addEventListener("change", refreshServiceOptions);
  document.getElementById("addCatalogSupplierLinkButton").addEventListener("click", () => addCatalogSupplierLink());
  document.getElementById("catalogSupplierLinkList").addEventListener("click", (event) => {
    const button = event.target.closest("[data-remove-catalog-supplier-link]");
    if (!button) return;
    catalogSupplierLinkIds.splice(Number(button.dataset.removeCatalogSupplierLink), 1);
    renderCatalogSupplierLinks();
  });
  // Captura: roda antes do Enter do wizard e do Enter global dos dialogs.
  // Fornecedor + Enter -> vai pro servico. Servico com texto + Enter -> vincula e limpa pra o proximo.
  // Campo vazio + Enter -> segue o fluxo normal (proximo campo / etapa / salvar).
  catalogForm.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.shiftKey) return;
    const name = event.target.name;
    if (name !== "linkSupplierSearch" && name !== "linkSupplierServiceSearch") return;
    if (!event.target.value.trim()) return;
    event.preventDefault();
    event.stopPropagation();
    if (name === "linkSupplierSearch") {
      const supplier = catalogLinkSupplier(catalogForm);
      if (!supplier) {
        showAppAlert("Nenhum fornecedor encontrado com esse nome.", { type: "warning" });
        return;
      }
      event.target.value = catalogLinkSupplierLabel(supplier);
      renderCatalogSupplierServiceOptions();
      catalogForm.elements.linkSupplierServiceSearch.focus();
    } else {
      addCatalogSupplierLink();
    }
  }, true);
})();

// Gravacao do cadastro de servico (dialogo antigo e React em src/adminDialogs). Recebe
// { catalogId, code, name, prices: { tabela: valor }, supplierServiceIds } ja lidos; devolve
// { ok:false, error, field } ou { ok:true }. O servico de fornecedor digitado sem "+" e resolvido
// por quem chama, antes (no antigo, addCatalogSupplierLink).
function saveCatalogItem(input, { onCommitted } = {}) {
  // Codigo automatico: o campo da tela e so informativo. Editar mantem o codigo do servico
  // (so gera um se ele ainda nao tinha); servico novo recebe o proximo numero.
  const existingCatalogItem = state.catalog.find((catalogItem) => catalogItem.id === input.catalogId);
  const code = existingCatalogItem?.code || nextCatalogCode();
  if (!String(input.name || "").trim()) return { ok: false, error: "Informe o nome do serviço.", field: "name" };
  const missingPrice = state.priceTables.find((table) => input.prices?.[table] === "" || input.prices?.[table] == null || Number(input.prices[table]) < 0);
  if (missingPrice) return { ok: false, error: "Informe o preço para todas as tabelas.", field: `price:${missingPrice}` };
  const item = {
    id: input.catalogId || crypto.randomUUID(),
    code,
    name: input.name,
    prices: Object.fromEntries(state.priceTables.map((table) => [table, Number(input.prices[table])])),
    supplierServiceIds: [...(input.supplierServiceIds || [])]
  };
  const existingIndex = state.catalog.findIndex((catalogItem) => catalogItem.id === item.id);
  const isNewCatalogItem = existingIndex < 0;
  if (existingIndex >= 0) state.catalog[existingIndex] = item;
  else state.catalog.push(item);
  onCommitted?.();
  saveState();
  showAppAlert(isNewCatalogItem ? "Serviço cadastrado com sucesso." : "Serviço atualizado com sucesso.", { type: "success" });
  return { ok: true };
}

document.getElementById("catalogForm").addEventListener("submit", (event) => {
  if (event.submitter?.value === "cancel") return;
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  const code = String(data.get("code") || "").trim();
  if (code && state.catalog.some((catalogItem) =>
    catalogItem.code === code && catalogItem.id !== data.get("catalogId"))) {
    showAppAlert("Este código já está sendo usado por outro serviço.", { type: "warning" });
    return;
  }
  // Servico do fornecedor digitado sem apertar "+" entra no vinculo ao salvar; se for invalido, nao salva.
  if (!addCatalogSupplierLink({ silentWhenEmpty: true })) return;
  const result = saveCatalogItem({
    catalogId: data.get("catalogId"),
    code,
    name: data.get("name"),
    prices: Object.fromEntries([...form.querySelectorAll("[data-price-table]")].map((input) => [input.dataset.priceTable, input.value])),
    supplierServiceIds: catalogSupplierLinkIds
  }, {
    onCommitted: () => {
      form.reset();
      form.closest("dialog").close();
    }
  });
  if (!result.ok) showAppAlert(result.error, { type: "warning" });
});

function askEntryContinuation() {
  if (reactDialogEnabled("gestor-servicos-react-continuar-lancamento", "openReactContinueEntry")) {
    return new Promise((resolve) => window.openReactContinueEntry(resolve));
  }
  document.getElementById("continueEntryDialog").showModal();
  return new Promise((resolve) => {
    entryContinuationResolver = resolve;
  });
}

// Grava um lancamento de cliente (novo ou editado) a partir de dados ja lidos da tela.
// Nao toca no formulario: o submit do #serviceForm (vanilla) le os campos e chama isto,
// e a versao React do dialogo chama a mesma funcao - as regras de complementares,
// fornecedor, referencia repetida e preservacao de campos na edicao ficam num lugar so.
// input: { clientId, catalogId, amount, date, status, requestedBy, references (texto digitado,
//   uma por linha), pendingReferences (lista do "+", so lancamento novo), entryId, sourceRequestId,
//   additionalServices ([{id?, catalogId, amount}]), supplierSelection (null | lista | {error}),
//   editSupplierSelections (lista atual de fornecedor ao editar) }
// onCommitted(): chamado depois de gravar no estado e antes de criar os servicos de fornecedor
// (o dialogo fecha aqui, mesma ordem de antes).
// Retorna { ok:false, error, field } (field = nome do campo pra focar) ou
// { ok:true, existingEntry, savedClientId, createdEntries, createdSupplierEntries, persisted }.
async function saveServiceEntry(input, { onCommitted } = {}) {
  const catalogItem = state.catalog.find((item) => item.id === input.catalogId);
  if (!input.clientId || !state.clients.some((client) => client.id === input.clientId)) {
    return { ok: false, error: "Selecione um cliente válido da lista.", field: "clientSearch" };
  }
  if (!catalogItem) {
    return { ok: false, error: "O serviço é obrigatório. Escolha uma opção válida pelo código ou nome.", field: "catalogSearch", kind: "catalog" };
  }
  const existingEntry = state.services.find((item) => item.id === input.entryId);
  const sourceRequest = (state.serviceRequests || []).find((item) => item.id === input.sourceRequestId);
  const additionalServices = input.additionalServices || [];
  const now = new Date().toISOString();
  const typedReferences = String(input.references || "")
    .split(/\r?\n/)
    .map((reference) => reference.trim().toUpperCase())
    .filter(Boolean);
  const references = existingEntry
    ? [typedReferences.join(" ")]
    : [...new Set([...(input.pendingReferences || []), ...typedReferences])];
  const entryReferences = references.length ? references : [""];
  const supplierSelection = input.supplierSelection || null;
  if (supplierSelection?.error) {
    return { ok: false, error: supplierSelection.error, field: "supplierServiceSearch" };
  }
  if (input.hasAdditionalServices && !additionalServices.length) {
    return { ok: false, error: "Adicione pelo menos um serviço complementar ou desmarque a opção.", field: "additionalCatalogSearch" };
  }
  if (additionalServices.some((service) => service.catalogId === input.catalogId)) {
    return { ok: false, error: "O serviço principal também está na lista de complementares. Remova-o ou escolha outro serviço." };
  }
  const newAdditionalServiceValues = additionalServices.filter((service) => !service.id);
  const serviceDefinitions = [
    {
      catalogId: input.catalogId,
      description: catalogItem.name,
      amount: Number(input.amount),
      isSecondary: Boolean(existingEntry?.isSecondary)
    },
    ...newAdditionalServiceValues.map((service) => {
      const additionalCatalog = state.catalog.find((item) => item.id === service.catalogId);
      return {
        catalogId: service.catalogId,
        description: additionalCatalog.name,
        amount: Number(service.amount),
        isSecondary: true
      };
    })
  ];
  const duplicates = historicalReferenceMatches({
    entryId: existingEntry?.id || "",
    references: entryReferences
  });
  let finalReferences = entryReferences;
  if (duplicates.length) {
    const { duplicateReferenceSet, remainingReferences, allowRemoveDuplicates } =
      resolveReferenceDuplicateAction(entryReferences, duplicates, Boolean(existingEntry));
    const action = await confirmHistoricalReferenceReuse(duplicates, { allowRemoveDuplicates });
    if (action === "cancel") return { ok: false, cancelled: true };
    if (action === "remove") {
      finalReferences = remainingReferences;
      showToast(`${duplicateReferenceSet.size} referência(s) duplicada(s) removida(s). Lançando as demais.`);
    }
  }
  const requestedBy = String(input.requestedBy || "").trim().replace(/\s+/g, " ");
  if (requestedBy) addClientRequester(input.clientId, requestedBy);
  const existingSiblingIds = existingEntry && !existingEntry.isSecondary
    ? new Set(state.services.filter((service) => service.primaryEntryId === existingEntry.id && service.isSecondary).map((service) => service.id))
    : new Set();
  const createdEntries = [];
  finalReferences.forEach((reference, referenceIndex) => {
    const serviceGroupId = existingEntry?.serviceGroupId || crypto.randomUUID();
    const primaryEntryId = existingEntry && referenceIndex === 0
      ? existingEntry.id
      : crypto.randomUUID();
    serviceDefinitions.forEach((service, serviceIndex) => {
      const isPrimary = serviceIndex === 0;
      // Ao editar, parte do registro atual para nao perder campos que o formulario nao mostra
      // (vinculo com a cobranca, observacao, dados de cancelamento) - antes a edicao remontava
      // o lancamento do zero e tirava o servico da cobranca sem aviso.
      const preserved = isPrimary && existingEntry && referenceIndex === 0 ? existingEntry : {};
      const entry = {
        ...preserved,
        id: isPrimary ? primaryEntryId : crypto.randomUUID(),
        clientId: input.clientId,
        catalogId: service.catalogId,
        date: input.date,
        description: service.description,
        requestedBy,
        reference,
        amount: service.amount,
        status: input.status,
        serviceGroupId,
        primaryEntryId: isPrimary
          ? (existingEntry ? existingEntry.primaryEntryId || "" : "")
          : primaryEntryId,
        isSecondary: service.isSecondary,
        deliveryCode: isPrimary && existingEntry?.deliveryCode
          ? existingEntry.deliveryCode
          : randomDeliveryCode(),
        confirmationRequestedAt: isPrimary ? existingEntry?.confirmationRequestedAt || null : null,
        doneAt: ["Pronto", "Entregue"].includes(input.status)
          ? (isPrimary ? existingEntry?.doneAt : null) || now
          : null,
        deliveredAt: input.status === "Entregue"
          ? (isPrimary ? existingEntry?.deliveredAt : null) || now
          : null,
        deliverySource: input.status === "Entregue"
          ? (isPrimary ? existingEntry?.deliverySource : "") || adminDisplayName()
          : "",
        createdAt: isPrimary ? existingEntry?.createdAt || now : now,
        updatedAt: now
      };
      const index = state.services.findIndex((item) => item.id === entry.id);
      if (index >= 0) state.services[index] = entry;
      else state.services.push(entry);
      createdEntries.push(entry);
    });
  });
  let editedSupplierSelections = [];
  if (existingEntry && !existingEntry.isSecondary) {
    const keptComplementaryIds = new Set(additionalServices.filter((service) => service.id).map((service) => service.id));
    const complementaryToRemove = state.services.filter((service) =>
      existingSiblingIds.has(service.id) && !keptComplementaryIds.has(service.id) && !service.billingId);
    if (complementaryToRemove.length) {
      const removedIds = new Set(complementaryToRemove.map((service) => service.id));
      state.supplierEntries.forEach((entry) => {
        if (removedIds.has(entry.clientServiceEntryId) && entry.payableId) entry.clientServiceEntryId = null;
      });
      state.supplierEntries = state.supplierEntries.filter((entry) => !removedIds.has(entry.clientServiceEntryId) || entry.payableId);
      state.services = state.services.filter((service) => !removedIds.has(service.id));
    }
    state.services
      .filter((service) => existingSiblingIds.has(service.id) && keptComplementaryIds.has(service.id))
      .forEach((service) => {
        service.reference = createdEntries[0].reference;
        service.date = createdEntries[0].date;
        service.updatedAt = now;
      });
    // Servicos de fornecedor ja gerados a partir deste lancamento guardam sua propria copia de
    // referencia/data, feita no momento da criacao (createForClientEntries) - sem isso, editar a
    // placa/referencia do lancamento do cliente depois nao refletia no lancamento do fornecedor.
    state.supplierEntries.forEach((entry) => {
      if (entry.clientServiceEntryId === existingEntry.id) {
        entry.reference = createdEntries[0].reference;
        entry.date = createdEntries[0].date;
        entry.updatedAt = now;
      }
    });
    editedSupplierSelections = input.editSupplierSelections || [];
    const keptSupplierLinkIds = new Set(editedSupplierSelections.filter((selection) => selection.id).map((selection) => selection.id));
    const supplierLinkIdsToRemove = new Set(
      state.supplierEntries
        .filter((entry) => entry.clientServiceEntryId === existingEntry.id && !keptSupplierLinkIds.has(entry.id) && !entry.payableId)
        .map((entry) => entry.id)
    );
    if (supplierLinkIdsToRemove.size) {
      state.supplierEntries = state.supplierEntries.filter((entry) => !supplierLinkIdsToRemove.has(entry.id));
    }
    editedSupplierSelections = editedSupplierSelections.filter((selection) => !selection.id);
  }
  if (sourceRequest && !existingEntry) {
    sourceRequest.status = "Importado";
    sourceRequest.importedEntryIds = createdEntries.map((entry) => entry.id);
    sourceRequest.importedAt = now;
    sourceRequest.updatedAt = now;
  }
  onCommitted?.();
  const createdSupplierEntries = !existingEntry
    ? window.supplierModule?.createForClientEntries(createdEntries, supplierSelection) || []
    : (editedSupplierSelections.length
      ? window.supplierModule?.createForClientEntries([createdEntries[0]], editedSupplierSelections) || []
      : []);
  render();
  const persisted = (async () => {
    try {
      if (sourceRequest && !existingEntry) {
        await window.dataStore?.updateClientServiceRequest?.(sourceRequest.id, {
          status: "Importado",
          imported_entry_ids: sourceRequest.importedEntryIds,
          imported_at: sourceRequest.importedAt,
          updated_at: sourceRequest.updatedAt
        });
      }
      await persistStateNow();
      showAppAlert(existingEntry ? "Lançamento atualizado com sucesso." : "Lançamento salvo com sucesso.", { type: "success" });
    } catch (error) {
      console.error("Falha ao sincronizar o lançamento:", error);
      showAppAlert("O lançamento ficou salvo neste aparelho, mas a sincronização online falhou. O sistema tentará novamente.", { type: "error" });
      saveState();
    }
  })();
  return { ok: true, existingEntry, savedClientId: input.clientId, createdEntries, createdSupplierEntries, persisted };
}

// Depois de salvar um lancamento NOVO: oferece envio ao fornecedor e pergunta se continua lancando.
async function finishNewServiceEntry(result) {
  if (systemSettings.offerSupplierShare !== false) {
    await window.supplierModule?.offerSupplierRequestShare(result.createdSupplierEntries);
  }
  await result.persisted;
  if (systemSettings.askEntryContinuation === false) return;
  const next = await askEntryContinuation();
  if (next === "same") openEntryForm(null, result.savedClientId);
  if (next === "other") openEntryForm();
}

document.getElementById("serviceForm").addEventListener("submit", async (event) => {
  if (event.submitter?.value === "cancel") return;
  event.preventDefault();
  const form = event.currentTarget;
  syncServiceClientSelection();
  syncServiceCatalogSelection();
  setServiceCatalogError();
  const data = new FormData(form);
  const result = await saveServiceEntry({
    clientId: data.get("clientId"),
    catalogId: data.get("catalogId"),
    amount: data.get("amount"),
    date: data.get("date"),
    status: data.get("status"),
    requestedBy: form.elements.hasRequester.checked ? data.get("requestedBy") : "",
    references: data.get("reference"),
    pendingReferences: serviceReferenceValues,
    entryId: data.get("entryId"),
    sourceRequestId: data.get("sourceRequestId"),
    hasAdditionalServices: form.elements.hasAdditionalServices.checked,
    additionalServices: additionalServiceValues,
    supplierSelection: window.supplierModule?.clientEntrySelection(),
    editSupplierSelections: window.supplierModule?.currentClientSupplierServiceSelections() || []
  }, {
    onCommitted: () => {
      form.reset();
      form.closest("dialog").close();
    }
  });
  if (!result.ok) {
    if (result.cancelled) return;
    if (result.kind === "catalog") setServiceCatalogError(result.error);
    else showAppAlert(result.error, { type: "warning" });
    if (result.field) form.elements[result.field]?.focus();
    return;
  }
  if (result.existingEntry) { await result.persisted; return; }
  await finishNewServiceEntry(result);
});

// Gravacao de "Cancelar servico" (dialogo antigo e React). Recebe { entryId, reason,
// cancelComplementary, cancelSupplier }; devolve { ok:false, error, field } ou { ok:true }.
function cancelServiceEntry(input, { onCommitted } = {}) {
  const entry = state.services.find((item) => item.id === input.entryId);
  if (!entry) return { ok: false, error: "Lançamento não encontrado." };
  const reason = String(input.reason || "").trim();
  if (!reason) return { ok: false, error: "Informe o motivo do cancelamento.", field: "reason" };
  const group = cancellationGroup(entry);
  const targets = [entry];
  if (input.cancelComplementary && !entry.isSecondary) {
    targets.push(...group.filter((item) => item.id !== entry.id && item.isSecondary));
  }
  const targetIds = new Set(targets.map((item) => item.id));
  const now = new Date().toISOString();
  targets.forEach((item) => {
    if (item.status === "Cancelado") return;
    item.cancellationOriginalAmount = Number(item.amount);
    item.cancellationReason = reason;
    item.amount = 0;
    item.status = "Cancelado";
    item.updatedAt = now;
  });
  if (!entry.isSecondary && !input.cancelComplementary) {
    const activeComplementaryIds = new Set(group
      .filter((item) => item.id !== entry.id && item.isSecondary && item.status !== "Cancelado")
      .map((item) => item.id));
    group
      .filter((item) => activeComplementaryIds.has(item.id))
      .forEach((item) => {
        item.status = "Entregue";
        item.notes = `${entry.description || "Servi\u00E7o de origem"} cancelado por: ${reason}`;
        item.deliveredAt = item.deliveredAt || now;
        item.deliverySource = item.deliverySource || adminDisplayName();
        item.updatedAt = now;
      });
    state.supplierEntries
      .filter((item) => activeComplementaryIds.has(item.clientServiceEntryId) && item.status !== "Cancelado")
      .forEach((item) => {
        item.notes = `${entry.description || "Servi\u00E7o de origem"} cancelado por: ${reason}`;
        item.lastChangedBy = adminDisplayName();
        item.updatedAt = now;
      });
  }
  if (input.cancelSupplier) {
    state.supplierEntries
      .filter((item) => targetIds.has(item.clientServiceEntryId) && !item.payableId)
      .forEach((item) => {
        if (item.status === "Cancelado") return;
        item.cancellationOriginalAmount = Number(item.amount);
        item.cancellationReason = reason;
        item.amount = 0;
        item.status = "Cancelado";
        item.updatedAt = now;
      });
  } else {
    state.supplierEntries
      .filter((item) => targetIds.has(item.clientServiceEntryId) && item.status !== "Cancelado" && item.status !== "Entregue")
      .forEach((item) => {
        item.status = "Entregue";
        item.doneAt ||= now;
        item.deliveredAt = now;
        item.lastChangedBy = adminDisplayName();
        item.updatedAt = now;
      });
  }
  onCommitted?.();
  saveState();
  showAppAlert("Serviço cancelado com sucesso.", { type: "success" });
  return { ok: true };
}

// Gravacao de "Excluir lancamento" (dialogo antigo e React). Recebe { entryId, deleteComplementary,
// deleteSupplier }; lancamentos de fornecedor ja em conta a pagar sao preservados.
function deleteServiceEntry(input, { onCommitted } = {}) {
  const entry = state.services.find((item) => item.id === input.entryId);
  if (!entry) return { ok: false, error: "Lançamento não encontrado." };
  const group = cancellationGroup(entry);
  const targets = [entry];
  if (input.deleteComplementary && !entry.isSecondary) {
    targets.push(...group.filter((item) => item.id !== entry.id && item.isSecondary));
  }
  const targetIds = new Set(targets.map((item) => item.id));
  if (input.deleteSupplier) {
    state.supplierEntries = state.supplierEntries.filter((item) =>
      !targetIds.has(item.clientServiceEntryId) || Boolean(item.payableId)
    );
  }
  state.supplierEntries.forEach((item) => {
    if (targetIds.has(item.clientServiceEntryId)) item.clientServiceEntryId = null;
  });
  if (!entry.isSecondary && !input.deleteComplementary) {
    group.filter((item) => item.id !== entry.id && item.isSecondary).forEach((item) => {
      item.primaryEntryId = null;
      item.isSecondary = false;
      item.serviceGroupId = null;
      item.notes = [item.notes, "Serviço de origem excluído"].filter(Boolean).join(" · ");
    });
  }
  state.services = state.services.filter((item) => !targetIds.has(item.id));
  onCommitted?.();
  saveState();
  showAppAlert("Lançamento excluído com sucesso.", { type: "success" });
  return { ok: true };
}

document.getElementById("cancelServiceForm").addEventListener("submit", (event) => {
  if (event.submitter?.value === "cancel") return;
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  cancelServiceEntry({
    entryId: data.get("entryId"), reason: data.get("reason"),
    cancelComplementary: data.get("cancelComplementary") === "on", cancelSupplier: data.get("cancelSupplier") === "on"
  }, { onCommitted: () => form.closest("dialog").close() });
});

document.getElementById("deleteServiceForm").addEventListener("submit", (event) => {
  if (event.submitter?.value === "cancel") return;
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  deleteServiceEntry({
    entryId: data.get("entryId"),
    deleteComplementary: data.get("deleteComplementary") === "on", deleteSupplier: data.get("deleteSupplier") === "on"
  }, { onCommitted: () => form.closest("dialog").close() });
});

// Geracao do link de pagamento do Mercado Pago (dialogo antigo e React em src/adminDialogs). Recebe
// { clientId, amount }; devolve { ok:true, url } ou { ok:false, error, kind: "warning"|"error", field }.
async function generatePaymentLink(input) {
  if (!clientById(input.clientId)) return { ok: false, kind: "warning", error: "Selecione um cliente válido da lista.", field: "clientSearch" };
  if (input.amount === "" || Number(input.amount) <= 0) return { ok: false, kind: "warning", error: "Informe um valor válido.", field: "amount" };
  try {
    const { data } = await window.supabaseClient.auth.getSession();
    const accessToken = data.session?.access_token;
    if (!accessToken) throw new Error("Sua sessão administrativa expirou.");
    const response = await fetch("/.netlify/functions/admin-payment-link", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`
      },
      body: JSON.stringify({ clientId: input.clientId, amount: Number(input.amount) })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Não foi possível gerar o link de pagamento.");
    return { ok: true, url: result.initPoint };
  } catch (error) {
    console.error(error);
    return { ok: false, kind: "error", error: error.message };
  }
}

// Envia o link de pagamento gerado ao cliente pelo WhatsApp (mesmo texto do botao do dialogo antigo).
function sharePaymentLinkViaWhatsApp(clientId, url) {
  const client = clientById(clientId);
  const phone = whatsappPhone(client);
  const text = `Olá, ${client?.name || ""}!

Segue o link para pagamento:

${url}`;
  openWhatsApp(
    `whatsapp://send?${phone ? `phone=${phone}&` : ""}text=${encodeURIComponent(text)}`,
    whatsappWebFallback(phone, text)
  );
}

document.getElementById("paymentLinkForm").addEventListener("submit", async (event) => {
  if (event.submitter?.value === "cancel") return;
  event.preventDefault();
  const form = event.currentTarget;
  syncPaymentLinkClientSelection();
  const button = event.submitter;
  const valid = clientById(form.elements.clientId.value) && !(form.elements.amount.value === "" || Number(form.elements.amount.value) <= 0);
  if (valid) {
    button.disabled = true;
    button.textContent = "Gerando link...";
  }
  try {
    const result = await generatePaymentLink({ clientId: form.elements.clientId.value, amount: form.elements.amount.value });
    if (result.ok) {
      document.getElementById("paymentLinkResultUrl").textContent = result.url;
      document.getElementById("paymentLinkResult").classList.remove("hidden");
    } else {
      showAppAlert(result.error, { type: result.kind });
      if (result.field) form.elements[result.field]?.focus();
    }
  } finally {
    button.disabled = false;
    button.textContent = "Gerar link";
  }
});

// Gravacao do pagamento (dialogo antigo e React em src/adminDialogs). Recebe os dados ja lidos
// do formulario; devolve { ok:false, error, field } ou { ok:true }. Pagamento acima do saldo da
// cobranca vinculada aplica o devido e gera um credito com a diferenca.
function savePayment(input, { onCommitted } = {}) {
  const clientId = input.clientId || "";
  if (!clientById(clientId)) return { ok: false, error: "Selecione um cliente válido da lista.", field: "clientSearch" };
  const existingPayment = state.payments.find((item) => item.id === input.paymentId);
  const now = new Date().toISOString();
  const billingId = input.billingId || existingPayment?.billingId || null;
  const amount = Number(input.amount);
  const linkedBilling = state.billings.find((item) => item.id === billingId);
  let appliedAmount = amount;
  let creditAmount = 0;
  if (linkedBilling) {
    if (clientId !== linkedBilling.clientId) {
      return { ok: false, error: "O cliente do pagamento deve ser o mesmo da cobrança.", field: "clientSearch" };
    }
    const available = billingOpenAmount(linkedBilling) + Number(existingPayment?.amount || 0);
    if (amount > available + 0.001) {
      appliedAmount = available;
      creditAmount = amount - available;
    }
  }
  const payment = {
    id: input.paymentId || crypto.randomUUID(),
    clientId,
    billingId,
    date: input.date,
    amount: appliedAmount,
    method: input.method || "",
    note: input.note || "",
    externalPaymentId: existingPayment?.externalPaymentId || "",
    paymentSource: existingPayment?.paymentSource || "Manual",
    createdAt: existingPayment?.createdAt || now,
    updatedAt: now
  };
  const index = state.payments.findIndex((item) => item.id === payment.id);
  const isNewPayment = index < 0;
  if (index >= 0) state.payments[index] = payment;
  else state.payments.push(payment);
  if (creditAmount > 0.001) {
    state.payments.push({
      id: crypto.randomUUID(),
      clientId: payment.clientId,
      billingId: null,
      date: payment.date,
      amount: creditAmount,
      method: payment.method,
      note: `Crédito de ${money.format(creditAmount)} gerado por pagamento acima do saldo da ${billingNumberLabel(linkedBilling) || "cobrança"}`,
      paymentSource: "Credito de pagamento",
      externalPaymentId: "",
      createdAt: now,
      updatedAt: now
    });
  }
  updateBillingStatuses();
  onCommitted?.();
  saveState();
  showAppAlert(
    creditAmount > 0.001
      ? `Pagamento cadastrado. ${money.format(appliedAmount)} aplicado à cobrança e ${money.format(creditAmount)} viraram crédito para a próxima cobrança.`
      : (isNewPayment ? "Pagamento cadastrado com sucesso." : "Pagamento atualizado com sucesso."),
    { type: "success" }
  );
  return { ok: true };
}

document.getElementById("paymentForm").addEventListener("submit", (event) => {
  if (event.submitter?.value === "cancel") return;
  event.preventDefault();
  const form = event.currentTarget;
  syncPaymentClientSelection();
  const result = savePayment({
    paymentId: form.elements.paymentId.value,
    billingId: form.elements.billingId.value,
    clientId: form.elements.clientId.value,
    date: form.elements.date.value,
    amount: form.elements.amount.value,
    method: form.elements.method.value,
    note: form.elements.note.value
  }, {
    onCommitted: () => {
      form.reset();
      form.closest("dialog").close();
    }
  });
  if (!result.ok) {
    showAppAlert(result.error, { type: "warning" });
    if (result.field) form.elements[result.field]?.focus();
  }
});

// Gravacao da forma de pagamento (dialogo antigo e React em src/adminDialogs). Recebe
// { methodId, type, name, details, link, active }; devolve { ok:false, error, field } ou { ok:true }.
function savePaymentMethod(input, { onCommitted } = {}) {
  if (!String(input.name || "").trim()) return { ok: false, error: "Informe o nome para exibição.", field: "name" };
  const existingMethod = state.paymentMethods.find((item) => item.id === input.methodId);
  const method = {
    id: input.methodId || crypto.randomUUID(),
    code: existingMethod?.code || nextAutoCode(state.paymentMethods),
    type: input.type,
    name: input.name,
    details: input.details,
    link: input.link,
    active: Boolean(input.active)
  };
  const index = state.paymentMethods.findIndex((item) => item.id === method.id);
  const isNewMethod = index < 0;
  if (index >= 0) state.paymentMethods[index] = method;
  else state.paymentMethods.push(method);
  onCommitted?.();
  saveState();
  showAppAlert(isNewMethod ? "Forma de pagamento cadastrada com sucesso." : "Forma de pagamento atualizada com sucesso.", { type: "success" });
  return { ok: true };
}

document.getElementById("paymentMethodForm").addEventListener("submit", (event) => {
  if (event.submitter?.value === "cancel") return;
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  const result = savePaymentMethod({
    methodId: data.get("methodId"), type: data.get("type"), name: data.get("name"),
    details: data.get("details"), link: data.get("link"), active: data.get("active") === "on"
  }, { onCommitted: () => { form.reset(); form.closest("dialog").close(); } });
  if (!result.ok) {
    showAppAlert(result.error, { type: "warning" });
    form.elements[result.field]?.focus();
  }
});

// Geracao do link de acompanhamento (dialogo antigo e React em src/adminDialogs). Recebe
// { clientId, startDate, endDate, validDays, allowRequests, visibleServiceIds }. Abre o WhatsApp
// com a mensagem e devolve { ok:true, url, identifier, password } ou { ok:false, error, kind, field }.
async function generateTrackingLink(input) {
  if (!clientById(input.clientId)) return { ok: false, error: "Selecione um cliente válido da lista.", kind: "warning", field: "clientSearch" };
  if (input.endDate < input.startDate) return { ok: false, error: "A data final deve ser igual ou posterior à data inicial.", kind: "warning", field: "endDate" };
  try {
    const { data } = await window.supabaseClient.auth.getSession();
    const accessToken = data.session?.access_token;
    if (!accessToken) throw new Error("Sua sessão administrativa expirou.");
    const response = await fetch("/.netlify/functions/issue-service-tracking-link", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`
      },
      body: JSON.stringify({
        clientId: input.clientId,
        startDate: input.startDate,
        endDate: input.endDate,
        validDays: Number(input.validDays),
        allowRequests: Boolean(input.allowRequests),
        visibleServiceIds: input.visibleServiceIds || []
      })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Não foi possível gerar o link.");
    const client = clientById(input.clientId);
    const url = trackingLinkUrl(result.accessCode, result.fullAccessCode);
    const requestText = input.allowRequests
      ? "\n\nNeste link você também pode enviar novos pedidos."
      : "";
    const text = `Olá, ${client?.name || ""}!\n\nAcompanhe seus serviços de ${formatDate(input.startDate)} a ${formatDate(input.endDate)} pelo link abaixo:\n\n${url}${requestText}`;
    const phone = whatsappPhone(client);
    openWhatsApp(
      `whatsapp://send?${phone ? `phone=${phone}&` : ""}text=${encodeURIComponent(text)}`,
      whatsappWebFallback(phone, text)
    );
    if (activeRequestsTab === "links") renderTrackingLinksPanel();
    return { ok: true, url, identifier: result.identifier, password: result.password };
  } catch (error) {
    console.error(error);
    return { ok: false, error: error.message, kind: "error" };
  }
}

document.getElementById("trackingForm").addEventListener("submit", async (event) => {
  if (event.submitter?.value === "cancel") return;
  event.preventDefault();
  const form = event.currentTarget;
  syncTrackingClientSelection();
  const button = event.submitter;
  button.disabled = true;
  button.textContent = "Gerando link...";
  try {
    const result = await generateTrackingLink({
      clientId: form.elements.clientId.value,
      startDate: form.elements.startDate.value,
      endDate: form.elements.endDate.value,
      validDays: form.elements.validDays.value,
      allowRequests: form.elements.allowRequests.checked,
      visibleServiceIds: new FormData(form).getAll("visibleServiceId")
    });
    if (!result.ok) {
      showAppAlert(result.error, { type: result.kind });
      if (result.field) form.elements[result.field]?.focus();
      return;
    }
    document.getElementById("trackingAccessLink").textContent = result.url;
    document.getElementById("trackingAccessIdentifier").textContent = result.identifier;
    document.getElementById("trackingAccessPassword").textContent = result.password;
    document.getElementById("trackingAccessResult").classList.remove("hidden");
  } finally {
    button.disabled = false;
    button.textContent = "Gerar e compartilhar";
  }
});

// "Gerar cobranca" e "Gerar cobrancas em lote" em React (src/adminDialogs): ligados por padrao para
// todos desde 2026-12-22 (desktop = formulario completo, celular/tablet = etapa a etapa);
// ?newCobranca=0 volta aos dialogos antigos naquele aparelho. Sem o pacote React, cai nos antigos.
function reactBillingEnabled() {
  return localStorage.getItem("gestor-servicos-react-cobranca") !== "0"
    && typeof window.openReactBilling === "function";
}

// Gravacao de "Fechar periodo" (dialogo antigo e React em src/adminDialogs). Recebe os dados ja
// lidos: { clientId, startDate, endDate, paymentMethodIds, cardSurcharge, historyEnabled }.
// Devolve { ok:false, error, field } (nada gravado), { ok:false, cancelled:true } (desistiu no aviso
// de "A fazer"), { ok:false, failed:true } (erro ao gravar, ja desfeito e avisado) ou { ok:true }.
// onWorking: chamado quando comeca a gravar (para o botao mostrar "Gerando acesso...").
// onCommitted: chamado quando deu certo, antes do render/aviso (para fechar o dialogo).
async function generateBilling(input, { onWorking, onCommitted } = {}) {
  const clientId = input.clientId || "";
  if (!clientById(clientId)) return { ok: false, error: "Selecione um cliente válido da lista.", field: "clientSearch" };
  const { startDate, endDate } = input;
  const billingId = crypto.randomUUID();
  const paymentMethodIds = [...(input.paymentMethodIds || [])];
  if (!paymentMethodIds.length) return { ok: false, error: "Selecione pelo menos uma forma de pagamento." };
  const services = state.services.filter((item) =>
    !item.billingId && item.status !== "Cancelado"
    && item.clientId === clientId && item.date >= startDate && item.date <= endDate);
  const payments = availableAdvancePayments(clientId);
  const paymentsBeforeBilling = typeof structuredClone === "function"
    ? structuredClone(state.payments)
    : JSON.parse(JSON.stringify(state.payments));
  const servicesTotal = services.reduce((sum, item) => sum + item.amount, 0);
  const amount = Math.max(0, openPriorBalanceFor(clientId) + servicesTotal);
  const pendingServices = services.filter((item) => item.status === "A fazer");
  if (pendingServices.length) {
    const names = pendingServices.slice(0, 5)
      .map((item) => `• ${item.description}${item.reference ? ` (${item.reference})` : ""}`)
      .join("\n");
    const confirmed = await showAppConfirm(
      `Existem ${pendingServices.length} serviço(s) ainda marcados como "A fazer":\n\n${names}\n\nOK: gerar a cobrança mesmo assim.\nCancelar: voltar e atualizar os status.`
    );
    if (!confirmed) return { ok: false, cancelled: true };
  }

  const billing = {
    id: billingId,
    billingNumber: nextBillingNumber(),
    clientId,
    startDate,
    endDate,
    amount,
    previousBalance: amount - servicesTotal,
    servicesTotal,
    paymentsTotal: 0,
    paymentIds: [],
    creditGenerated: 0,
    statusReason: "Aguardando pagamento",
    calculationVersion: 2,
    identifier: "",
    password: "",
    status: "Aberta",
    active: true,
    paymentMethodIds,
    paymentMethods: state.paymentMethods
      .filter((method) => paymentMethodIds.includes(method.id))
      .map((method) => ({ ...method })),
    cardSurchargePercent: input.cardSurcharge ? 8 : 0,
    historyEnabled: Boolean(input.historyEnabled),
    sendHistory: [],
    createdAt: new Date().toISOString()
  };
  state.billings.push(billing);

  onWorking?.();
  let persisted = false;
  try {
    await (window.dataStore.saveNow?.(state) || window.dataStore.upsertState(state));
    const credentials = await issueClientAccess(billing);
    billing.identifier = credentials.identifier;
    billing.password = credentials.password;
    allocateAdvancePayments(billing, payments);
    consolidatePreviousBillings(billing);
    billing.status = billingCurrentStatus(billing);
    services.forEach((item) => { item.billingId = billingId; });
    await (window.dataStore.saveNow?.(state) || window.dataStore.upsertState(state));
    persisted = true;
    onCommitted?.();
    render();
    showAppAlert(`Cobrança criada.\n\nIdentificador: ${billing.identifier}\nSenha: ${billing.password}\n\nA senha será exibida somente agora. O relatório compartilhado não inclui esses dados.`, { type: "success" });
    return { ok: true };
  } catch (error) {
    console.error(error);
    if (!persisted) {
      releaseRolledBillings(billing);
      state.billings = state.billings.filter((item) => item.id !== billingId);
      services.forEach((item) => { item.billingId = null; });
      state.payments = paymentsBeforeBilling;
      try {
        await (window.dataStore.saveNow?.(state) || window.dataStore.upsertState(state));
      } catch (rollbackError) {
        console.error("Falha ao desfazer a cobrança incompleta:", rollbackError);
      }
    }
    showAppAlert(error.message, { type: "error" });
    render();
    return { ok: false, failed: true };
  }
}

// Gravacao de "Gerar para todos" (dialogo antigo e React). Recebe
// { startDate, endDate, paymentMethodIds, cardSurcharge, historyEnabled }; mesmo retorno de
// generateBilling.
async function generateBillingBatch(input, { onWorking, onCommitted } = {}) {
  const { startDate, endDate } = input;
  const paymentMethodIds = [...(input.paymentMethodIds || [])];
  if (!paymentMethodIds.length) return { ok: false, error: "Selecione pelo menos uma forma de pagamento." };

  const eligibleServices = state.services.filter((item) =>
    !item.billingId && item.status !== "Cancelado"
    && item.date >= startDate && item.date <= endDate
  );
  const clientIds = [...new Set(eligibleServices.map((item) => item.clientId))];
  if (!clientIds.length) return { ok: false, error: "Nenhum cliente possui serviços pendentes de cobrança neste período." };
  const pendingCount = eligibleServices.filter((item) => item.status === "A fazer").length;
  const warning = pendingCount ? `\n\nAtenção: ${pendingCount} serviço(s) ainda estão marcados como A fazer.` : "";
  if (!(await showAppConfirm(`Gerar ${clientIds.length} cobrança(s), uma para cada cliente com serviços no período?${warning}`))) return { ok: false, cancelled: true };

  const stateBeforeBatch = typeof structuredClone === "function"
    ? structuredClone(state)
    : JSON.parse(JSON.stringify(state));
  const selectedMethods = state.paymentMethods
    .filter((method) => paymentMethodIds.includes(method.id))
    .map((method) => ({ ...method }));
  const cardSurchargePercent = input.cardSurcharge ? 8 : 0;
  let nextBatchBillingNumber = nextBillingNumber();
  const drafts = clientIds.map((clientId, index) => {
    const services = eligibleServices.filter((item) => item.clientId === clientId);
    const payments = availableAdvancePayments(clientId);
    const servicesTotal = services.reduce((sum, item) => sum + Number(item.amount), 0);
    const amount = Math.max(0, openPriorBalanceFor(clientId) + servicesTotal);
    const billing = {
      id: crypto.randomUUID(), billingNumber: nextBatchBillingNumber++, clientId, startDate, endDate, amount,
      previousBalance: amount - servicesTotal, servicesTotal, paymentsTotal: 0,
      paymentIds: [], creditGenerated: 0, statusReason: "Aguardando pagamento",
      calculationVersion: 2, identifier: "", password: "", status: "Aberta", active: true,
      paymentMethodIds, paymentMethods: selectedMethods.map((method) => ({ ...method })),
      cardSurchargePercent,
      historyEnabled: Boolean(input.historyEnabled), sendHistory: [],
      createdAt: new Date(Date.now() + index).toISOString()
    };
    return { billing, services, payments };
  });

  onWorking?.();
  try {
    state.billings.push(...drafts.map((draft) => draft.billing));
    await (window.dataStore.saveNow?.(state) || window.dataStore.upsertState(state));

    const failures = [];
    for (const draft of drafts) {
      try {
        const credentials = await issueClientAccess(draft.billing);
        draft.billing.identifier = credentials.identifier;
        draft.billing.password = credentials.password;
        allocateAdvancePayments(draft.billing, draft.payments);
        consolidatePreviousBillings(draft.billing);
        draft.billing.status = billingCurrentStatus(draft.billing);
        draft.services.forEach((item) => { item.billingId = draft.billing.id; });
      } catch (error) {
        failures.push(`${clientById(draft.billing.clientId)?.name || "Cliente"}: ${error.message}`);
        state.billings = state.billings.filter((item) => item.id !== draft.billing.id);
      }
    }
    await (window.dataStore.saveNow?.(state) || window.dataStore.upsertState(state));
    onCommitted?.();
    render();
    const successCount = drafts.length - failures.length;
    showAppAlert(`${successCount} cobrança(s) gerada(s) com sucesso.${failures.length ? `\n\nFalhas:\n${failures.join("\n")}` : ""}`, { type: "success" });
    return { ok: true };
  } catch (error) {
    console.error(error);
    state = stateBeforeBatch;
    try {
      await (window.dataStore.saveNow?.(state) || window.dataStore.upsertState(state));
    } catch (rollbackError) {
      console.error("Falha ao desfazer o fechamento em lote:", rollbackError);
    }
    render();
    showAppAlert(`Não foi possível concluir o fechamento em lote. ${error.message}`, { type: "error" });
    return { ok: false, failed: true };
  }
}

// Formulario antigo: trava contra clique repetido, le os campos e chama a gravacao.
function wireBillingForm(formId, navId, idleLabel, workingLabel, generate, readInput) {
  document.getElementById(formId).addEventListener("submit", async (event) => {
    if (event.submitter?.value === "cancel") return;
    event.preventDefault();
    const form = event.currentTarget;
    if (form.dataset.submitting === "1") return;
    form.dataset.submitting = "1";
    const wizardNextButton = document.getElementById(navId)?.querySelector("[data-wizard-next]");
    if (wizardNextButton) wizardNextButton.disabled = true;
    const submitButton = event.submitter || form.querySelector('button[value="default"]');
    const dialog = form.closest("dialog");
    try {
      const result = await generate(readInput(form), {
        onWorking: () => {
          submitButton.disabled = true;
          submitButton.textContent = workingLabel;
        },
        onCommitted: () => {
          form.reset();
          dialog.close();
        }
      });
      if (!result.ok && result.error) {
        showAppAlert(result.error, { type: "warning" });
        if (result.field) form.elements[result.field]?.focus();
      }
    } finally {
      submitButton.disabled = false;
      submitButton.textContent = idleLabel;
      form.dataset.submitting = "";
      if (wizardNextButton) wizardNextButton.disabled = false;
    }
  });
}

function readBillingFormCommon(form) {
  const data = new FormData(form);
  return {
    startDate: data.get("startDate"),
    endDate: data.get("endDate"),
    paymentMethodIds: data.getAll("paymentMethodId"),
    cardSurcharge: data.get("cardSurcharge") === "on",
    historyEnabled: data.get("historyEnabled") === "on"
  };
}

wireBillingForm("billingForm", "billingWizardNav", "Fechar período", "Gerando acesso...", generateBilling, (form) => {
  syncBillingClientSelection();
  return { clientId: form.elements.clientId.value, ...readBillingFormCommon(form) };
});
wireBillingForm("billingBatchForm", "billingBatchWizardNav", "Gerar para todos", "Criando cobranças...", generateBillingBatch, readBillingFormCommon);

document.getElementById("whatsappForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = event.submitter;
  const data = new FormData(form);
  const resultBox = document.getElementById("whatsappConnectionResult");
  const status = document.getElementById("whatsappConnectionStatus");
  const message = document.getElementById("whatsappConnectionMessage");
  const qrCode = document.getElementById("whatsappQrCode");

  button.disabled = true;
  button.textContent = "Conectando...";
  resultBox.classList.remove("hidden");
  status.textContent = "Iniciando sessão";
  message.textContent = "Aguarde a resposta da APIBrasil.";
  qrCode.classList.add("hidden");
  qrCode.removeAttribute("src");

  try {
    await connectApiBrasilWhatsApp({
      number: data.get("number"),
      forceClearCache: data.get("forceClearCache") === "on"
    }, (update) => {
      status.textContent = update.status;
      message.textContent = update.message;
      if (update.qrSource) {
        qrCode.src = update.qrSource;
        qrCode.classList.remove("hidden");
      }
    });
  } catch (error) {
    console.error(error);
    status.textContent = "Falha ao conectar";
    message.textContent = error.message;
  } finally {
    button.disabled = false;
    button.textContent = "Iniciar sessão";
  }
});

[
  ["clientSearch", "input", renderClients],
  ["priceTableSearch", "input", renderPriceTables],
  ["catalogSearch", "input", renderCatalog],
  ["serviceClientNameFilter", "input", syncServiceClientFilter],
  ["serviceStatusFilter", "change", renderServices],
  ["serviceStartDate", "change", renderServices],
  ["serviceEndDate", "change", renderServices],
  ["serviceSearch", "input", renderServices],
  ["requestSearch", "input", renderServiceRequests],
  ["requestStatusFilter", "change", renderServiceRequests],
  ["paymentClientFilterSearch", "input", syncPaymentClientFilter],
  ["paymentStartFilter", "change", () => { setFinancePeriodFromInputs("payment"); refreshFinanceViews(); }],
  ["paymentEndFilter", "change", () => { setFinancePeriodFromInputs("payment"); refreshFinanceViews(); }],
  ["paymentSearch", "input", renderPayments],
  ["paymentMethodStatusFilter", "change", renderPaymentMethods],
  ["paymentMethodSearch", "input", renderPaymentMethods],
  ["billingClientFilterSearch", "input", syncBillingClientFilter],
  ["billingStatusFilter", "change", renderBillings],
  ["billingStartFilter", "change", () => { setFinancePeriodFromInputs("billing"); refreshFinanceViews(); }],
  ["billingEndFilter", "change", () => { setFinancePeriodFromInputs("billing"); refreshFinanceViews(); }],
  ["billingOverdueStartFilter", "input", renderBillings],
  ["billingOverdueEndFilter", "input", renderBillings],
  ["billingOverdueClearDates", "click", () => {
    document.getElementById("billingOverdueStartFilter").value = "";
    document.getElementById("billingOverdueEndFilter").value = "";
    renderBillings();
  }],
  ["billingSearch", "input", renderBillings],
  ["financeSummaryClientFilterSearch", "input", syncFinanceSummaryClientFilter],
  ["financeSummaryStartFilter", "change", () => { setFinancePeriodFromInputs("financeSummary"); refreshFinanceViews(); }],
  ["financeSummaryEndFilter", "change", () => { setFinancePeriodFromInputs("financeSummary"); refreshFinanceViews(); }],
  ["financeSummarySearch", "input", renderFinanceSummary],
  ["clientRequesterSearch", "input", () => {
    const form = document.querySelector("#clientRequesterDialog form");
    renderClientRequesterManager(form.elements.clientId.value);
  }]
].forEach(([id, eventName, handler]) => {
  document.getElementById(id).addEventListener(eventName, handler);
});
document.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" || event.shiftKey) return;
  if (!["INPUT", "SELECT"].includes(event.target.tagName)) return;
  const container = event.target.closest(".filters");
  if (!container) return;
  event.preventDefault();
  const fields = Array.from(container.querySelectorAll("input, select"))
    .filter((field) => !field.disabled && field.offsetParent !== null);
  const next = fields[fields.indexOf(event.target) + 1];
  if (next) next.focus();
});
document.addEventListener("click", (event) => {
  const periodButton = event.target.closest("[data-finance-period]");
  const shiftButton = event.target.closest("[data-finance-shift]");
  const overdueToggle = event.target.closest("[data-billing-overdue-toggle]");
  if (!periodButton && !shiftButton && !overdueToggle) return;
  if (overdueToggle) {
    billingOverdueOnly = !billingOverdueOnly;
    if (billingOverdueOnly) {
      document.getElementById("billingOverdueStartFilter").value = "";
      document.getElementById("billingOverdueEndFilter").value = "";
    }
    renderBillings();
    return;
  }
  billingOverdueOnly = false;
  if (periodButton) {
    const mode = periodButton.dataset.financePeriod;
    setFinancePeriod(mode === "month" ? monthPeriod() : currentOperationalWeek(), mode);
  } else {
    shiftFinancePeriod(Number(shiftButton.dataset.financeShift));
  }
  refreshFinanceViews();
});
document.addEventListener("click", (event) => {
  const filterButton = event.target.closest("[data-toggle-service-filters]");
  const actionButton = event.target.closest("[data-toggle-service-actions]");
  const compToggleButton = event.target.closest("[data-toggle-complementary]");
  if (compToggleButton) {
    const card = compToggleButton.closest(".timeline-item");
    const panel = card?.querySelector(`[data-complementary-for="${compToggleButton.dataset.toggleComplementary}"]`);
    if (panel) {
      const expanded = panel.classList.contains("hidden");
      panel.classList.toggle("hidden", !expanded);
      compToggleButton.setAttribute("aria-expanded", String(expanded));
    }
    return;
  }
  if (filterButton) {
    const section = document.getElementById("services");
    const expanded = !section.classList.contains("mobile-filters-open");
    section.classList.toggle("mobile-filters-open", expanded);
    filterButton.setAttribute("aria-expanded", String(expanded));
    const label = filterButton.querySelector("strong");
    if (label) label.textContent = expanded ? "Ocultar" : "Mostrar";
    return;
  }
  if (actionButton) {
    const card = actionButton.closest(".timeline-item");
    const expanded = !card.classList.contains("mobile-actions-open");
    card.classList.toggle("mobile-actions-open", expanded);
    actionButton.setAttribute("aria-expanded", String(expanded));
    actionButton.textContent = expanded ? "Ocultar opções" : "Mais opções";
  }
});
document.addEventListener("click", (event) => {
  const filterButton = event.target.closest("[data-toggle-finance-filters]");
  const detailButton = event.target.closest("[data-toggle-finance-card]");
  if (filterButton) {
    const section = document.getElementById(filterButton.dataset.toggleFinanceFilters);
    const expanded = !section.classList.contains("mobile-filters-open");
    section.classList.toggle("mobile-filters-open", expanded);
    filterButton.setAttribute("aria-expanded", String(expanded));
    const label = filterButton.querySelector("strong");
    if (label) label.textContent = expanded ? "Ocultar" : "Mostrar";
    return;
  }
  if (detailButton) {
    const card = detailButton.closest(".receivable-card, .billing-card");
    const expanded = !card.classList.contains("mobile-finance-expanded");
    card.classList.toggle("mobile-finance-expanded", expanded);
    detailButton.setAttribute("aria-expanded", String(expanded));
    detailButton.textContent = expanded ? "Ocultar detalhes" : "Ver detalhes";
  }
});
document.addEventListener("click", (event) => {
  const currentWeekButton = event.target.closest("[data-service-current-week]");
  if (!currentWeekButton) return;
  servicePendingOnly = false;
  const week = currentOperationalWeek();
  document.getElementById("serviceStartDate").value = week.startDate;
  document.getElementById("serviceEndDate").value = week.endDate;
  renderServices();
});
document.addEventListener("click", (event) => {
  const pendingToggle = event.target.closest("[data-service-pending-toggle]");
  if (!pendingToggle) return;
  servicePendingOnly = !servicePendingOnly;
  renderServices();
});
document.getElementById("serviceDisplayToggle").addEventListener("click", () => {
  serviceDisplayMode = serviceDisplayMode === "simple" ? "full" : "simple";
  localStorage.setItem(SERVICE_DISPLAY_KEY, serviceDisplayMode);
  renderServices();
});
document.getElementById("serviceSelectionToggle").addEventListener("click", () => {
  serviceSelectionMode = !serviceSelectionMode;
  if (!serviceSelectionMode) selectedServiceIds.clear();
  renderServices();
});
document.getElementById("serviceList").addEventListener("change", (event) => {
  const checkbox = event.target.closest("[data-select-entry]");
  if (checkbox) {
    if (checkbox.checked) selectedServiceIds.add(checkbox.dataset.selectEntry);
    else selectedServiceIds.delete(checkbox.dataset.selectEntry);
    renderServiceBulkActionsBar();
    return;
  }
  const selectAll = event.target.closest("[data-select-all-entries]");
  if (selectAll) {
    document.querySelectorAll('#serviceList [data-select-entry]').forEach((el) => {
      el.checked = selectAll.checked;
      if (selectAll.checked) selectedServiceIds.add(el.dataset.selectEntry);
      else selectedServiceIds.delete(el.dataset.selectEntry);
    });
    renderServiceBulkActionsBar();
  }
});
document.getElementById("serviceBulkActions").addEventListener("click", async (event) => {
  if (event.target.closest("[data-bulk-service-clear]")) {
    selectedServiceIds.clear();
    renderServices();
    return;
  }
  const statusButton = event.target.closest("[data-bulk-service-status]");
  if (!statusButton) return;
  const targetStatus = statusButton.dataset.bulkServiceStatus;
  const selectedPrimaries = [...selectedServiceIds].map((id) => serviceGroupsById.get(id)?.primary).filter(Boolean);
  const eligible = selectedPrimaries.filter((primary) =>
    (SERVICE_STATUS_NEXT_TARGETS[primary.status] || []).includes(targetStatus));
  if (!eligible.length) return;
  const confirmed = await showAppConfirm(`Aplicar "${serviceStatusLabel(targetStatus)}" a ${eligible.length} lançamento(s) selecionado(s)?`);
  if (!confirmed) return;
  const changedAt = new Date().toISOString();
  eligible.forEach((primary) => applyServiceStatus(primary, targetStatus, changedAt));
  const skipped = selectedPrimaries.length - eligible.length;
  selectedServiceIds.clear();
  saveState();
  showAppAlert(`${eligible.length} lançamento(s) atualizado(s).${skipped ? ` ${skipped} ignorado(s) por status incompatível.` : ""}`, { type: "success" });
});
document.getElementById("serviceQuickViewShareButton").addEventListener("click", (event) => {
  const ids = (event.currentTarget.dataset.entryIds || "").split(",").filter(Boolean);
  const entries = state.supplierEntries.filter((entry) => ids.includes(entry.id));
  if (!entries.length) return;
  document.getElementById("serviceQuickViewDialog").close();
  window.supplierModule?.offerSupplierRequestShare(entries);
});
document.getElementById("serviceQuickViewDialog").addEventListener("click", (event) => {
  if (event.target.closest("[data-edit-entry], [data-cancel-entry], [data-delete-entry], [data-service-status], [data-request-delivery]")) {
    document.getElementById("serviceQuickViewDialog").close();
  }
});
document.querySelector('#serviceForm input[name="clientSearch"]').addEventListener("input", syncServiceClientSelection);
document.querySelector('#serviceForm input[name="clientSearch"]').addEventListener("change", syncServiceClientSelection);
document.querySelector('#serviceForm input[name="hasRequester"]').addEventListener("change", toggleServiceRequesterSection);
document.querySelector('#serviceForm input[name="catalogSearch"]').addEventListener("input", () => setServiceCatalogError());
document.querySelector('#serviceForm input[name="catalogSearch"]').addEventListener("input", syncServiceCatalogSelection);
document.querySelector('#serviceForm input[name="catalogSearch"]').addEventListener("change", syncServiceCatalogSelection);
document.querySelector('#serviceForm input[name="catalogSearch"]').addEventListener("blur", (event) => {
  syncServiceCatalogSelection();
  if (!event.target.closest("form").elements.catalogId.value) {
    setServiceCatalogError("O serviço é obrigatório. Escolha uma opção válida da lista.");
  }
});
document.querySelector('#serviceForm input[name="catalogSearch"]').addEventListener("invalid", (event) => {
  event.preventDefault();
  setServiceCatalogError("O serviço é obrigatório. Digite o código ou nome e escolha uma opção da lista.");
  event.target.focus();
});
document.querySelector('#trackingForm input[name="clientSearch"]').addEventListener("input", syncTrackingClientSelection);
document.querySelector('#trackingForm input[name="clientSearch"]').addEventListener("change", syncTrackingClientSelection);
document.querySelector('#trackingForm [data-tracking-services-all]').addEventListener("click", () => {
  document.querySelectorAll('#trackingServiceOptions input[name="visibleServiceId"]').forEach((checkbox) => { checkbox.checked = true; });
});
document.querySelector('#trackingForm [data-tracking-services-none]').addEventListener("click", () => {
  document.querySelectorAll('#trackingServiceOptions input[name="visibleServiceId"]').forEach((checkbox) => { checkbox.checked = false; });
});
document.getElementById("trackingAccessResult").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-copy-tracking]");
  if (!button) return;
  const fieldId = { link: "trackingAccessLink", identifier: "trackingAccessIdentifier", password: "trackingAccessPassword" }[button.dataset.copyTracking];
  const label = { link: "Link", identifier: "Identificador", password: "Senha" }[button.dataset.copyTracking];
  const field = document.getElementById(fieldId);
  await copyText(field.textContent, label);
});
document.querySelector('#paymentForm input[name="clientSearch"]').addEventListener("input", syncPaymentClientSelection);
document.querySelector('#paymentForm input[name="clientSearch"]').addEventListener("change", syncPaymentClientSelection);
document.querySelector('#billingForm input[name="clientSearch"]').addEventListener("input", syncBillingClientSelection);
document.querySelector('#billingForm input[name="clientSearch"]').addEventListener("change", syncBillingClientSelection);
["dashboardStartDate", "dashboardEndDate"].forEach((id) => {
  document.getElementById(id).addEventListener("change", () => {
    const startDate = document.getElementById("dashboardStartDate").value;
    const endDate = document.getElementById("dashboardEndDate").value;
    if (!startDate || !endDate || endDate < startDate) return;
    dashboardPeriod = { startDate, endDate };
    document.querySelectorAll("[data-dashboard-period]").forEach((button) => button.classList.remove("active"));
    renderDashboardV2();
  });
});
function syncPeriodSettingsToRemote() {
  state.periodSettings = {
    periodMode: systemSettings.periodMode,
    weekStartDay: systemSettings.weekStartDay,
    weekEndDay: systemSettings.weekEndDay
  };
  saveState();
}
function getSystemSettings() {
  return { ...systemSettings };
}

function updateWeekDays(startDay, endDay) {
  systemSettings = { ...systemSettings, weekStartDay: startDay, weekEndDay: endDay };
  saveSystemSettings();
  syncPeriodSettingsToRemote();
  dashboardPeriod = currentOperationalWeek();
  document.querySelectorAll("[data-dashboard-period]").forEach((button) => {
    button.classList.toggle("active", button.dataset.dashboardPeriod === "week");
  });
  renderDashboardV2();
  setFinancePeriod(defaultPeriod(), "week");
  refreshFinanceViews();
  showToast("Período padrão atualizado.");
}

function updatePeriodMode(mode) {
  const periodMode = mode === "month" ? "month" : "week";
  systemSettings = { ...systemSettings, periodMode };
  saveSystemSettings();
  syncPeriodSettingsToRemote();
  document.getElementById("weekStartDay").disabled = periodMode === "month";
  document.getElementById("weekEndDay").disabled = periodMode === "month";
  dashboardPeriod = defaultPeriod();
  document.querySelectorAll("[data-dashboard-period]").forEach((button) => {
    button.classList.toggle("active", button.dataset.dashboardPeriod === periodMode);
  });
  renderDashboardV2();
  setFinancePeriod(defaultPeriod(), periodMode);
  refreshFinanceViews();
  showToast("Período padrão atualizado.");
}

function updateAskEntryContinuation(checked) {
  systemSettings = { ...systemSettings, askEntryContinuation: checked };
  saveSystemSettings();
}

function updateOfferSupplierShare(checked) {
  systemSettings = { ...systemSettings, offerSupplierShare: checked };
  saveSystemSettings();
}

["weekStartDay", "weekEndDay"].forEach((id) => {
  document.getElementById(id)?.addEventListener("change", () => {
    updateWeekDays(Number(document.getElementById("weekStartDay").value), Number(document.getElementById("weekEndDay").value));
  });
});
document.getElementById("periodMode")?.addEventListener("change", (event) => {
  updatePeriodMode(event.currentTarget.value);
});
document.getElementById("settingsAskEntryContinuation")?.addEventListener("change", (event) => {
  updateAskEntryContinuation(event.currentTarget.checked);
});
document.getElementById("settingsOfferSupplierShare")?.addEventListener("change", (event) => {
  updateOfferSupplierShare(event.currentTarget.checked);
});
document.getElementById("settingsPushToggle")?.addEventListener("click", async () => {
  const button = document.getElementById("settingsPushToggle");
  button.disabled = true;
  try {
    await togglePushNotifications();
  } catch (error) {
    showAppAlert(error.message, { type: "warning" });
  } finally {
    await updatePushToggleButton();
  }
});
document.addEventListener("click", (event) => {
  const themeButton = event.target.closest("[data-theme-option]");
  if (!themeButton) return;
  systemSettings = { ...systemSettings, theme: themeButton.dataset.themeOption };
  saveSystemSettings();
  applyTheme();
});
document.getElementById("addReferenceButton").addEventListener("click", addCurrentReference);
document.querySelector('#serviceForm input[name="hasAdditionalServices"]').addEventListener("change", toggleAdditionalServices);
document.querySelector('#serviceForm input[name="additionalCatalogSearch"]').addEventListener("input", syncAdditionalCatalogSelection);
document.querySelector('#serviceForm input[name="additionalCatalogSearch"]').addEventListener("change", syncAdditionalCatalogSelection);
document.getElementById("addAdditionalServiceButton").addEventListener("click", addAdditionalService);
function closeServiceDialog() {
  serviceReferenceValues = [];
  additionalServiceValues = [];
  document.getElementById("serviceForm").reset();
  document.getElementById("additionalServicesSection").classList.add("hidden");
  window.supplierModule?.resetClientEntryOptions();
  document.getElementById("serviceDialog").close();
}
document.querySelector("[data-cancel-service-entry]").addEventListener("click", closeServiceDialog);
document.querySelector("[data-close-service-dialog]").addEventListener("click", (event) => {
  event.preventDefault();
  closeServiceDialog();
});
document.getElementById("referenceHistoryCancel").addEventListener("click", () => settleReferenceHistoryDialog("cancel"));
document.getElementById("referenceHistoryClose").addEventListener("click", () => settleReferenceHistoryDialog("cancel"));
document.getElementById("referenceHistoryConfirm").addEventListener("click", () => settleReferenceHistoryDialog("keep"));
document.getElementById("referenceHistoryRemoveDuplicates").addEventListener("click", () => settleReferenceHistoryDialog("remove"));
document.getElementById("referenceHistoryDialog").addEventListener("cancel", (event) => {
  event.preventDefault();
  settleReferenceHistoryDialog("cancel");
});
document.getElementById("referenceHistoryDialog").addEventListener("close", () => {
  if (!referenceHistoryResolver) return;
  const resolver = referenceHistoryResolver;
  referenceHistoryResolver = null;
  resolver("cancel");
});
document.getElementById("continueEntryDialog").addEventListener("cancel", (event) => {
  event.preventDefault();
  if (!entryContinuationResolver) return;
  const resolve = entryContinuationResolver;
  entryContinuationResolver = null;
  event.currentTarget.close();
  resolve("close");
});

function keepServiceFieldVisible(field) {
  const form = document.getElementById("serviceForm");
  if (!field || !form.contains(field)) return;
  const adjustScroll = (behavior = "smooth") => {
    const viewport = window.visualViewport;
    const formRect = form.getBoundingClientRect();
    const actionBar = form.querySelector(".dialog-form-actions");
    const stickyActionHeight = actionBar && getComputedStyle(actionBar).position === "sticky"
      ? actionBar.getBoundingClientRect().height + 20
      : 0;
    const visibleTop = Math.max((viewport?.offsetTop || 0) + 18, formRect.top + 72);
    const visibleBottom = Math.min(
      (viewport?.offsetTop || 0) + (viewport?.height || window.innerHeight) - 18,
      formRect.bottom - stickyActionHeight - 12
    );
    const rect = field.getBoundingClientRect();
    if (rect.bottom > visibleBottom) {
      form.scrollBy({ top: rect.bottom - visibleBottom + 24, behavior });
    } else if (rect.top < visibleTop) {
      form.scrollBy({ top: rect.top - visibleTop - 16, behavior });
    }
  };

  requestAnimationFrame(() => adjustScroll("auto"));
  setTimeout(
    () => adjustScroll("smooth"),
    window.matchMedia("(max-width: 1024px)").matches ? 280 : 90
  );
}

document.getElementById("serviceForm").addEventListener("focusin", (event) => {
  if (event.target.matches("input, select, textarea")) keepServiceFieldVisible(event.target);
});

document.getElementById("serviceForm").addEventListener("keydown", (event) => {
  if (event.key !== "Enter" || event.shiftKey || event.target.tagName === "BUTTON") return;
  if (serviceWizardModeActive()) {
    const target = event.target;
    const wizardForm = document.getElementById("serviceForm");
    if (target.name === "clientSearch") {
      event.preventDefault();
      resolveServiceClientSearchOnEnter();
      document.querySelector("[data-wizard-next]").click();
      return;
    }
    if (target.name === "reference") {
      event.preventDefault();
      if (wizardForm.elements.entryId.value || !target.value.trim()) {
        document.querySelector("[data-wizard-next]").click();
      } else {
        addCurrentReference();
      }
      return;
    }
    if (target.name === "catalogSearch") {
      event.preventDefault();
      resolveServiceCatalogSearchOnEnter();
      document.querySelector("[data-wizard-next]").click();
      return;
    }
    if (target.name === "additionalCatalogSearch") {
      event.preventDefault();
      if (!target.value.trim() && additionalServiceValues.length) {
        document.querySelector("[data-wizard-next]").click();
        return;
      }
      resolveAdditionalCatalogSearchOnEnter();
      wizardForm.elements.additionalAmount.focus();
      return;
    }
    if (target.name === "additionalAmount") {
      event.preventDefault();
      addAdditionalService();
      return;
    }
    if (target.name === "supplierSearch") {
      event.preventDefault();
      window.supplierModule?.resolveSupplierSearchOnEnter(wizardForm);
      wizardForm.elements.supplierServiceSearch.focus();
      return;
    }
    if (target.name === "supplierServiceSearch") {
      event.preventDefault();
      if (!target.value.trim() && window.supplierModule?.hasClientSupplierServices()) {
        document.querySelector("[data-wizard-next]").click();
        return;
      }
      if (window.supplierModule?.resolveClientSupplierServiceSearchOnEnter()) wizardForm.elements.supplierAmount.focus();
      return;
    }
    if (target.name === "supplierAmount") {
      event.preventDefault();
      window.supplierModule?.addClientSupplierService();
      return;
    }
    event.preventDefault();
    document.querySelector("[data-wizard-next]").click();
    return;
  }
  const form = event.currentTarget;
  const supplierEnabled = form.elements.hasSupplierService.checked
    && !form.elements.hasSupplierService.disabled;
  const additionalEnabled = form.elements.hasAdditionalServices.checked
    && !form.elements.hasAdditionalServices.disabled;
  const requesterEnabled = form.elements.hasRequester.checked
    && !form.elements.hasRequester.disabled;

  function focusField(field) {
    if (!field) return;
    try {
      field.focus({ preventScroll: true });
    } catch {
      field.focus();
    }
    keepServiceFieldVisible(field);
  }

  function focusNextFrom(target) {
    const fields = [
      form.elements.clientSearch,
      ...(requesterEnabled ? [form.elements.requestedBy] : []),
      form.elements.date,
      form.elements.catalogSearch,
      form.elements.reference,
      form.elements.amount,
      form.elements.hasAdditionalServices,
      ...(additionalEnabled ? [
        form.elements.additionalCatalogSearch,
        form.elements.additionalAmount
      ] : []),
      form.elements.hasSupplierService,
      ...(supplierEnabled ? [
        form.elements.supplierSearch,
        form.elements.supplierServiceSearch,
        form.elements.supplierAmount
      ] : []),
      form.elements.status
    ].filter((field) => field && !field.disabled);
    const index = fields.indexOf(target);
    if (index < 0) return false;
    const next = fields.slice(index + 1).find((field) => field !== form.elements.date);
    if (next) {
      focusField(next);
      return true;
    }
    form.requestSubmit(form.querySelector('button[value="default"]'));
    return true;
  }

  if (event.target.name === "hasAdditionalServices") {
    event.preventDefault();
    if (additionalEnabled) focusField(form.elements.additionalCatalogSearch);
    else focusField(form.elements.hasSupplierService);
    return;
  }
  if (event.target.name === "hasSupplierService") {
    event.preventDefault();
    if (supplierEnabled) focusField(form.elements.supplierSearch);
    else focusField(form.elements.status);
    return;
  }
  if (event.target.name === "supplierSearch") {
    event.preventDefault();
    window.supplierModule?.resolveSupplierSearchOnEnter(form);
    focusNextFrom(event.target);
    return;
  }
  if (event.target.name === "supplierServiceSearch") {
    event.preventDefault();
    if (!event.target.value.trim() && window.supplierModule?.hasClientSupplierServices()) {
      focusField(form.elements.status);
      return;
    }
    if (!window.supplierModule?.resolveClientSupplierServiceSearchOnEnter()) return;
    focusField(form.elements.supplierAmount);
    return;
  }
  if (event.target.name === "supplierAmount") {
    event.preventDefault();
    const added = window.supplierModule?.addClientSupplierService();
    if (!added) return;
    return;
  }
  if (event.target.name === "additionalCatalogSearch") {
    event.preventDefault();
    if (!event.target.value.trim() && additionalServiceValues.length) {
      focusField(form.elements.hasSupplierService);
      return;
    }
    resolveAdditionalCatalogSearchOnEnter();
    focusField(form.elements.additionalAmount);
    return;
  }
  if (event.target.name === "additionalAmount") {
    event.preventDefault();
    addAdditionalService();
    return;
  }
  if (event.target.name === "reference") {
    event.preventDefault();
    if (!form.elements.entryId.value && event.target.value.trim()) {
      addCurrentReference();
      return;
    }
    focusField(form.elements.amount);
    return;
  }
  if (event.target.name === "catalogSearch") {
    event.preventDefault();
    resolveServiceCatalogSearchOnEnter();
    focusNextFrom(event.target);
    return;
  }
  event.preventDefault();
  if (event.target.name === "clientSearch") resolveServiceClientSearchOnEnter();
  focusNextFrom(event.target);
});

document.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" || event.shiftKey || event.target.tagName === "BUTTON") return;
  const form = event.target.closest("dialog form");
  if (!form || form.id === "serviceForm" || form.id === "supplierEntryForm") return;
  if (event.target.tagName === "TEXTAREA") return;
  const fields = Array.from(form.querySelectorAll("input, select, textarea, button"))
    .filter((field) => !field.disabled && field.type !== "hidden" && field.offsetParent !== null);
  const index = fields.indexOf(event.target);
  if (index < 0) return;
  event.preventDefault();
  const next = fields.slice(index + 1).find((field) =>
    field.name !== "date" && (field.tagName !== "BUTTON" || field.type === "submit" || field.value === "default"));
  if (next && next.tagName !== "BUTTON") next.focus();
  else {
    const submitButton = form.querySelector('button[value="default"], button[type="submit"]');
    if (submitButton) form.requestSubmit(submitButton);
  }
});

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  deferredInstallPrompt = event;
  document.getElementById("installButton").classList.remove("hidden");
  document.getElementById("mobileInstallButton")?.classList.remove("hidden");
});

document.getElementById("installButton").addEventListener("click", async () => {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
  document.getElementById("installButton").classList.add("hidden");
  document.getElementById("mobileInstallButton")?.classList.add("hidden");
});

document.getElementById("mobileMenuButton")?.addEventListener("click", () => {
  setMobileMenuOpen(!document.body.classList.contains("mobile-menu-open"));
});
document.getElementById("mobileInstallButton")?.addEventListener("click", () => {
  document.getElementById("installButton")?.click();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") setMobileMenuOpen(false);
});

const EXTRAS_MAX_BYTES = 10 * 1024 * 1024;
const EXTRAS_UNDO_LIMIT = 20;
const EXTRAS_BRUSH_TOOLS = new Set(["erase", "restore", "marker", "pencil", "signature"]);
const EXTRAS_TIP_TOOLS = new Set(["marker", "pencil", "signature"]);
const EXTRAS_PAINT_TOOLS = new Set(["marker", "pencil", "signature"]);
const EXTRAS_COLOR_TOOLS = new Set(["marker", "pencil", "signature", "rect", "ellipse", "text", "sticker"]);
const EXTRAS_OPACITY_TOOLS = new Set(["marker"]);
const EXTRAS_FILL_TOOLS = new Set(["rect", "ellipse"]);
const EXTRAS_OBJECT_TOOLS = new Set(["text", "rect", "ellipse", "pencil", "signature"]);
const EXTRAS_TOOL_LABELS = {
  select: "Seleção",
  erase: "Apagar",
  restore: "Restaurar",
  marker: "Marcador",
  pencil: "Lápis",
  signature: "Caneta (assinatura)",
  rect: "Retângulo",
  ellipse: "Elipse",
  text: "Texto",
  crop: "Recortar",
  background: "Fundo",
  adjust: "Brilho e contraste",
  filters: "Filtros",
  frame: "Molduras",
  stickers: "Adesivos",
  sticker: "Adesivo",
  zoom: "Zoom"
};
// Fase B do projeto de aparencia profissional (ver plano polished-strolling-
// starlight): cada preset e so uma combinacao pronta dos mesmos sliders do Ajuste
// manual (+ grayscale/sepia, sem controle visivel proprio) - "1 clique" aplica os
// valores e comita direto via extrasApplyAdjust(), reaproveitando 100% do pipeline
// que ja existia pro ajuste manual.
const EXTRAS_FILTER_PRESETS = {
  original: { brightness: 100, contrast: 100, saturate: 100, hue: 0, blur: 0, grayscale: 0, sepia: 0 },
  bw: { brightness: 100, contrast: 110, saturate: 0, hue: 0, blur: 0, grayscale: 100, sepia: 0 },
  vintage: { brightness: 98, contrast: 105, saturate: 120, hue: 0, blur: 0, grayscale: 0, sepia: 40 },
  vivid: { brightness: 102, contrast: 112, saturate: 160, hue: 0, blur: 0, grayscale: 0, sepia: 0 },
  warm: { brightness: 102, contrast: 104, saturate: 115, hue: 350, blur: 0, grayscale: 0, sepia: 12 },
  cool: { brightness: 100, contrast: 104, saturate: 108, hue: 14, blur: 0, grayscale: 0, sepia: 0 },
  soft: { brightness: 106, contrast: 92, saturate: 104, hue: 0, blur: 0.6, grayscale: 0, sepia: 0 }
};

// Fase E (adesivos): pontos de um poligono estrela de N pontas alternando raio
// externo/interno - gerador puro em vez de path SVG decorado, sem risco de sintaxe
// de path malformada.
function extrasStarPoints(spikes, outerRadius, innerRadius) {
  const points = [];
  const step = Math.PI / spikes;
  let rot = -Math.PI / 2;
  const cx = outerRadius;
  const cy = outerRadius;
  for (let i = 0; i < spikes; i++) {
    points.push({ x: cx + Math.cos(rot) * outerRadius, y: cy + Math.sin(rot) * outerRadius });
    rot += step;
    points.push({ x: cx + Math.cos(rot) * innerRadius, y: cy + Math.sin(rot) * innerRadius });
    rot += step;
  }
  return points;
}

// Galeria pequena de adesivos (Fase E, "recursos resumidos"): cada um e um unico
// fabric.Polygon/Path colorivel (nunca fabric.Group) - sem imagem/asset nenhum,
// tudo gerado por coordenadas (evita reabrir Supabase Storage/egress, decisao ja
// tomada no modulo de remocao de fundo) ou por um path SVG unico bem conhecido
// (o coracao, icone Material Design "favorite", confianca alta na exatidao).
const EXTRAS_STICKERS = {
  arrow: { label: "Seta", icon: "➜", points: [
    { x: 0, y: 20 }, { x: 55, y: 20 }, { x: 55, y: 0 }, { x: 100, y: 30 }, { x: 55, y: 60 }, { x: 55, y: 40 }, { x: 0, y: 40 }
  ] },
  star: { label: "Estrela", icon: "★", points: extrasStarPoints(5, 50, 20) },
  heart: { label: "Coração", icon: "♥", path: "M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" },
  check: { label: "Check", icon: "✔", points: [
    { x: 0, y: 38 }, { x: 14, y: 24 }, { x: 38, y: 48 }, { x: 88, y: 0 }, { x: 100, y: 14 }, { x: 38, y: 74 }
  ] },
  banner: { label: "Faixa", icon: "🎗️", points: [
    { x: 0, y: 0 }, { x: 100, y: 0 }, { x: 88, y: 16 }, { x: 100, y: 32 }, { x: 0, y: 32 }, { x: 12, y: 16 }
  ] },
  speech: { label: "Balão", icon: "💬", points: [
    { x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 60 }, { x: 30, y: 60 }, { x: 20, y: 80 }, { x: 20, y: 60 }, { x: 0, y: 60 }
  ] }
};

const extrasState = {
  tool: "erase",
  brushSize: 30,
  tipShape: "round",
  drawColor: "#e5342b",
  opacity: 60,
  shapeFill: "filled",
  strokeColor: "#000000",
  strokeWidth: 3,
  fontFamily: "Arial, sans-serif",
  textBold: false,
  textItalic: false,
  textUnderline: false,
  textOutline: false,
  textShadow: false,
  backgroundColor: "",
  backgroundImage: null,
  cropping: false,
  zoom: 1,
  zoomPanArmed: false,
  originalImageData: null,
  pristineImageData: null,
  undoStack: [],
  redoStack: [],
  colorPickTarget: null
};
const EXTRAS_TEXT_STYLE_STATE_KEYS = { bold: "textBold", italic: "textItalic", underline: "textUnderline", outline: "textOutline", shadow: "textShadow" };
let extrasCropRect = null;
let extrasCropBounds = null;
let extrasDrawing = false;
let extrasLastPoint = null;
let extrasStrokeFrame = null;
let extrasLastCursorEvent = null;
let extrasBaseScale = 1;
let extrasPanActive = false;
let extrasPanStart = null;
let extrasPanScrollStart = null;
let extrasPendingFile = null;
let extrasRawResultCanvas = null;
let extrasSensitivity = 0;
// Qual acao produziu o resultado atual da tela antes/depois - so "generate-handwriting"
// faz sentido salvar como assinatura (remove-bg processa fotos de qualquer assunto,
// nao so assinaturas).
let extrasBeforeAfterSource = null;
let extrasPreviewObjectUrl = null;
let extrasObjectSeq = 1;
// Camada de objetos (Fabric.js), sobreposta ao <canvas id="extrasCanvas"> de pixel puro
// - ver plano da reescrita (arquitetura hibrida: apagar/restaurar/marcador continuam no
// canvas cru de baixo, so texto/formas/lapis/assinatura vivem no Fabric por cima).
let extrasFabricCanvas = null;
let extrasFabricObjectPatched = false;

function extrasClamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

const EXTRAS_PANEL_IDS = {
  upload: "extrasUploadPanel",
  preview: "extrasPreviewPanel",
  loading: "extrasLoadingPanel",
  beforeAfter: "extrasBeforeAfterPanel",
  error: "extrasErrorPanel",
  editor: "extrasEditorPanel"
};

function extrasShowPanel(name) {
  Object.keys(EXTRAS_PANEL_IDS).forEach((panelName) => {
    document.getElementById(EXTRAS_PANEL_IDS[panelName]).classList.toggle("hidden", panelName !== name);
  });
}

function extrasHandlePickedFile(file) {
  if (!file) return;
  if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) {
    showAppAlert("Envie uma imagem PNG, JPG ou WEBP.", { type: "warning" });
    return;
  }
  if (file.size > EXTRAS_MAX_BYTES) {
    showAppAlert("Imagem muito grande. O limite é 10MB.", { type: "warning" });
    return;
  }
  extrasPendingFile = file;
  extrasRawResultCanvas = null;
  extrasSensitivity = 0;
  if (extrasPreviewObjectUrl) URL.revokeObjectURL(extrasPreviewObjectUrl);
  extrasPreviewObjectUrl = URL.createObjectURL(file);
  document.getElementById("extrasPreviewImage").src = extrasPreviewObjectUrl;
  document.getElementById("extrasHandwritingForm").classList.add("hidden");
  document.getElementById("extrasPreviewActions").classList.remove("hidden");
  document.getElementById("extrasHandwritingText").value = "";
  extrasShowPanel("preview");
}

function extrasCancelPreview() {
  extrasPendingFile = null;
  if (extrasPreviewObjectUrl) {
    URL.revokeObjectURL(extrasPreviewObjectUrl);
    extrasPreviewObjectUrl = null;
  }
  document.getElementById("extrasHandwritingForm").classList.add("hidden");
  document.getElementById("extrasPreviewActions").classList.remove("hidden");
  document.getElementById("extrasHandwritingText").value = "";
  document.getElementById("extrasFileInput").value = "";
  extrasShowPanel("upload");
}

async function extrasProceedEdit() {
  if (!extrasPendingFile) return;
  extrasShowPanel("loading");
  try {
    await extrasLoadResultBlob(extrasPendingFile);
    extrasShowPanel("editor");
    extrasApplyZoomStyle();
  } catch (error) {
    document.getElementById("extrasErrorMessage").textContent = "Não foi possível abrir essa imagem.";
    extrasShowPanel("error");
  }
}

function extrasTrimTransparentEdges(canvas, alphaThreshold = 10, paddingRatio = 0.04) {
  const { width, height } = canvas;
  const ctx = canvas.getContext("2d");
  const data = ctx.getImageData(0, 0, width, height).data;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > alphaThreshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) return canvas;
  const contentW = maxX - minX + 1;
  const contentH = maxY - minY + 1;
  const padX = Math.round(contentW * paddingRatio);
  const padY = Math.round(contentH * paddingRatio);
  const cropX = Math.max(0, minX - padX);
  const cropY = Math.max(0, minY - padY);
  const cropW = Math.min(width, maxX + padX + 1) - cropX;
  const cropH = Math.min(height, maxY + padY + 1) - cropY;
  if (cropX === 0 && cropY === 0 && cropW === width && cropH === height) return canvas;
  const trimmed = document.createElement("canvas");
  trimmed.width = cropW;
  trimmed.height = cropH;
  trimmed.getContext("2d").drawImage(canvas, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
  return trimmed;
}

function extrasSensitivityAlpha(alpha, sensitivity) {
  if (sensitivity <= 0) return alpha;
  const threshold = (sensitivity / 100) * 200;
  if (alpha <= threshold) return 0;
  return Math.round(((alpha - threshold) / (255 - threshold)) * 255);
}

function extrasApplySensitivityToCanvas(sourceCanvas, sensitivity) {
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const imgData = sourceCanvas.getContext("2d").getImageData(0, 0, w, h);
  if (sensitivity > 0) {
    for (let i = 3; i < imgData.data.length; i += 4) {
      imgData.data[i] = extrasSensitivityAlpha(imgData.data[i], sensitivity);
    }
  }
  const out = document.createElement("canvas");
  out.width = w;
  out.height = h;
  out.getContext("2d").putImageData(imgData, 0, 0);
  return out;
}

function extrasRenderSensitivityPreview() {
  if (!extrasRawResultCanvas) return;
  const preview = extrasApplySensitivityToCanvas(extrasRawResultCanvas, extrasSensitivity);
  document.getElementById("extrasAfterImage").src = preview.toDataURL("image/png");
}

// Cor de tinta, faixa de suavizacao da borda e limites usados por
// extrasDigitizeSignatureCanvas - mesma logica de "limpar assinatura fotografada",
// 100% local (sem IA/API), pensada pra reproduzir a MESMA assinatura enviada, so
// corrigida (fundo removido, ruido de foto/papel limpo, borda sem serrilhado) - nao
// e a mesma coisa que "Remover fundo" (que usa IA generica pra separar sujeito/fundo
// de qualquer foto): aqui o alvo e especificamente tinta em papel, com despeckle e
// suavizacao pensados pra esse tipo de imagem.
const SIGNATURE_DIGITIZE_INK_COLOR = { r: 17, g: 17, b: 17 };
const SIGNATURE_DIGITIZE_EDGE_BAND = 18;
const SIGNATURE_DIGITIZE_MAX_DIMENSION = 2200;
const SIGNATURE_DIGITIZE_BLUR_RADIUS = 2;
const SIGNATURE_DIGITIZE_CONTRAST = 2.4;

// Metodo de Otsu: acha o limiar de luminancia que melhor separa tinta de papel a partir
// do proprio histograma da imagem - se adapta sozinho a fotos com iluminacao/contraste
// diferentes, em vez de depender de um limiar fixo que funcionaria bem so em alguns casos.
function extrasOtsuThreshold(histogram, totalPixels) {
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * histogram[t];
  let sumB = 0;
  let weightBackground = 0;
  let maxVariance = -1;
  // Fotos de assinatura costumam ter tinta e papel bem uniformes, o que cria um platô
  // inteiro de variância máxima igual (não um único pico) - pegar só o primeiro t do
  // platô colocaria o limiar colado na propria tinta. Guarda a faixa toda e usa o meio.
  let thresholdLow = 128;
  let thresholdHigh = 128;
  for (let t = 0; t < 256; t++) {
    weightBackground += histogram[t];
    if (weightBackground === 0) continue;
    const weightForeground = totalPixels - weightBackground;
    if (weightForeground === 0) break;
    sumB += t * histogram[t];
    const meanBackground = sumB / weightBackground;
    const meanForeground = (sum - sumB) / weightForeground;
    const variance = weightBackground * weightForeground * (meanBackground - meanForeground) ** 2;
    if (variance > maxVariance) {
      maxVariance = variance;
      thresholdLow = t;
      thresholdHigh = t;
    } else if (variance === maxVariance) {
      thresholdHigh = t;
    }
  }
  return Math.round((thresholdLow + thresholdHigh) / 2);
}

// Filtro de mediana 3x3 sobre a mascara binarizada (limiar 128) - remove ruido tipo
// "sal e pimenta" (pontinhos isolados de textura do papel virando "tinta", ou furos
// isolados dentro do traco) que sobra da compressao JPEG/granulacao da foto. Sem isso
// o resultado fica com pontinhos espalhados, parecendo defeito.
function extrasDespeckleAlpha(alpha, width, height) {
  const out = new Uint8ClampedArray(alpha.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let opaqueNeighbors = 0;
      let total = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const sy = y + dy;
        if (sy < 0 || sy >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const sx = x + dx;
          if (sx < 0 || sx >= width) continue;
          total++;
          if (alpha[sy * width + sx] >= 128) opaqueNeighbors++;
        }
      }
      out[y * width + x] = opaqueNeighbors * 2 >= total ? 255 : 0;
    }
  }
  return out;
}

// Desfoque em caixa separavel (horizontal, depois vertical) sobre o canal alfa -
// suaviza o serrilhado de pixel a pixel da mascara binarizada, deixando a borda com
// aparencia de traco real em vez de "escada". Feito na mao (sem lib externa).
function extrasBoxBlurAlpha(alpha, width, height, radius) {
  const pass1 = new Float32Array(alpha.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      let count = 0;
      for (let dx = -radius; dx <= radius; dx++) {
        const sx = x + dx;
        if (sx < 0 || sx >= width) continue;
        sum += alpha[y * width + sx];
        count++;
      }
      pass1[y * width + x] = sum / count;
    }
  }
  const pass2 = new Float32Array(alpha.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      let count = 0;
      for (let dy = -radius; dy <= radius; dy++) {
        const sy = y + dy;
        if (sy < 0 || sy >= height) continue;
        sum += pass1[sy * width + x];
        count++;
      }
      pass2[y * width + x] = sum / count;
    }
  }
  return pass2;
}

function extrasDigitizeSignatureCanvas(bitmap) {
  // Fotos de celular podem vir com varios megapixels - limitar o lado maior mantem o
  // processamento rapido e o resultado consistente, sem perder nitidez pra uma
  // assinatura (que nao precisa de mais resolucao que isso).
  const scale = Math.min(1, SIGNATURE_DIGITIZE_MAX_DIMENSION / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bitmap, 0, 0, width, height);
  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;
  const totalPixels = width * height;

  // Le o alfa de origem e a luminancia juntos, contando so os pixels JA opacos (>=200)
  // pro histograma - uma imagem gerada por IA ou ja processada antes pode ter um pouco
  // de transparencia incidental (ex.: cantos) MESMO tendo um fundo "de papel" opaco de
  // verdade que ainda precisa ser separado da tinta por luminancia (bug relatado: uma
  // imagem assim virava toda preta, porque a versao anterior tratava "existe alguma
  // transparencia" como "a imagem inteira ja veio pronta, so preservar o alfa" - sem
  // perceber que o fundo branco opaco continuava precisando virar transparente).
  const sourceAlpha = new Uint8ClampedArray(totalPixels);
  const luminances = new Float32Array(totalPixels);
  const histogram = new Array(256).fill(0);
  let opaqueSourcePixels = 0;
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    sourceAlpha[p] = data[i + 3];
    const luminance = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    luminances[p] = luminance;
    if (sourceAlpha[p] >= 200) {
      histogram[Math.round(luminance)]++;
      opaqueSourcePixels++;
    }
  }

  let alpha = new Uint8ClampedArray(totalPixels);
  if (opaqueSourcePixels < totalPixels * 0.05) {
    // Quase nada da imagem esta opaco - nesse caso e mesmo um recorte que ja veio
    // pronto (sem "papel" nenhum pra comparar, so o traco/objeto em si), entao so
    // preserva a transparencia que ja existia.
    for (let p = 0; p < totalPixels; p++) alpha[p] = sourceAlpha[p];
  } else {
    const threshold = extrasOtsuThreshold(histogram, opaqueSourcePixels);
    for (let p = 0; p < totalPixels; p++) {
      const distance = threshold - luminances[p];
      let inkAlpha;
      if (distance >= SIGNATURE_DIGITIZE_EDGE_BAND) inkAlpha = 255;
      else if (distance <= -SIGNATURE_DIGITIZE_EDGE_BAND) inkAlpha = 0;
      else inkAlpha = Math.round(((distance + SIGNATURE_DIGITIZE_EDGE_BAND) / (SIGNATURE_DIGITIZE_EDGE_BAND * 2)) * 255);
      // Nunca fica mais opaco do que a origem ja era - respeita transparencia
      // incidental que ja existia (ex.: cantos de uma imagem gerada por IA).
      alpha[p] = Math.min(inkAlpha, sourceAlpha[p]);
    }
  }

  // Limpa ruido isolado, depois suaviza a borda e reforca o contraste de volta (senao
  // o desfoque sozinho deixaria tudo esmaecido em vez de limpo/nitido).
  alpha = extrasDespeckleAlpha(alpha, width, height);
  const blurred = extrasBoxBlurAlpha(alpha, width, height, SIGNATURE_DIGITIZE_BLUR_RADIUS);

  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const contrasted = (blurred[p] - 128) * SIGNATURE_DIGITIZE_CONTRAST + 128;
    data[i] = SIGNATURE_DIGITIZE_INK_COLOR.r;
    data[i + 1] = SIGNATURE_DIGITIZE_INK_COLOR.g;
    data[i + 2] = SIGNATURE_DIGITIZE_INK_COLOR.b;
    data[i + 3] = extrasClamp(Math.round(contrasted), 0, 255);
  }
  ctx.putImageData(imgData, 0, 0);
  return canvas;
}

function extrasBase64ToBlob(base64, mime) {
  const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  return new Blob([bytes], { type: mime });
}

const EXTRAS_HANDWRITING_POLL_INTERVAL_MS = 3000;
const EXTRAS_HANDWRITING_POLL_MAX_ATTEMPTS = 40; // ~2 minutos no total

// A geracao de imagem na OpenAI costuma passar do limite de 60s de uma function
// sincrona da Netlify - por isso o pedido vai pra uma Background Function (ate 15min)
// e o navegador fica consultando o andamento aqui ate ficar pronto ou dar erro.
async function extrasPollHandwritingJob(jobId, accessToken) {
  for (let attempt = 0; attempt < EXTRAS_HANDWRITING_POLL_MAX_ATTEMPTS; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, EXTRAS_HANDWRITING_POLL_INTERVAL_MS));
    const response = await fetch(`/.netlify/functions/handwriting-job-status?jobId=${encodeURIComponent(jobId)}`, {
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Não foi possível consultar o andamento.");
    if (result.status === "done") return result.imageBase64;
    if (result.status === "error") throw new Error(result.errorMessage || "Não foi possível gerar a imagem.");
  }
  throw new Error("A geração demorou demais. Tente novamente mais tarde.");
}

// Experimental: gera um texto novo "na caligrafia" de uma imagem de referencia via IA
// de geracao de imagem (OpenAI, fora do escopo da Claude - ela nao gera imagem). Sem
// garantia de fidelidade ao estilo da referencia, ja avisado na propria tela. Pede fundo
// branco na IA e reaproveita `extrasDigitizeSignatureCanvas` (Otsu + despeckle +
// suavizacao) pra limpar/tornar transparente o resultado, em vez de duplicar logica.
async function extrasProceedGenerateHandwriting() {
  if (!extrasPendingFile) return;
  const text = document.getElementById("extrasHandwritingText").value.trim();
  if (!text) return showAppAlert("Digite o texto a ser gerado.", { type: "warning" });
  document.getElementById("extrasLoadingTitle").textContent = "Gerando com IA (experimental)…";
  document.getElementById("extrasLoadingSubtitle").textContent = "Isso pode levar até 2 minutos.";
  extrasShowPanel("loading");
  try {
    const { data } = await window.supabaseClient.auth.getSession();
    const accessToken = data.session?.access_token;
    if (!accessToken) throw new Error("Sua sessão administrativa expirou.");
    const dataUrl = await readFileAsDataUrl(extrasPendingFile);
    const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
    const jobId = crypto.randomUUID();
    // Dispara a Background Function (sempre responde 202 vazio na hora, por design da
    // Netlify) e passa a consultar o andamento por polling.
    await fetch("/.netlify/functions/generate-handwriting-background", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ jobId, imageBase64: base64, mediaType: extrasPendingFile.type, text })
    });
    const resultBase64 = await extrasPollHandwritingJob(jobId, accessToken);

    const rawBitmap = await createImageBitmap(extrasBase64ToBlob(resultBase64, "image/png"));
    const rawAiCanvas = document.createElement("canvas");
    rawAiCanvas.width = rawBitmap.width;
    rawAiCanvas.height = rawBitmap.height;
    rawAiCanvas.getContext("2d").drawImage(rawBitmap, 0, 0);

    const cleaned = extrasDigitizeSignatureCanvas(rawBitmap);
    extrasRawResultCanvas = extrasTrimTransparentEdges(cleaned);
    extrasSensitivity = 0;
    document.getElementById("extrasSensitivity").value = 0;
    // "Antes" aqui mostra o que a IA gerou (antes da limpeza local), nao a foto de
    // referencia original - sao conteudos diferentes (texto novo x assinatura de
    // referencia), so a comparacao bruto/limpo faz sentido nesta tela.
    document.getElementById("extrasBeforeImage").src = rawAiCanvas.toDataURL("image/png");
    extrasRenderSensitivityPreview();
    extrasSetBeforeAfterSource("generate-handwriting");
    extrasShowPanel("beforeAfter");
  } catch (error) {
    console.error("Falha ao gerar caligrafia com IA:", error);
    document.getElementById("extrasErrorMessage").textContent = error.message || "Não foi possível gerar a imagem.";
    extrasShowPanel("error");
  } finally {
    document.getElementById("extrasLoadingTitle").textContent = "Processando a imagem…";
    document.getElementById("extrasLoadingSubtitle").textContent = "Isso leva alguns segundos.";
  }
}

const EXTRAS_REMOVE_BG_SAFE_BYTES = 5 * 1024 * 1024;
const EXTRAS_REMOVE_BG_MAX_DIMENSION = 3000;
const EXTRAS_REMOVE_BG_QUALITY = 0.92;

async function extrasPrepareRemoveBgUpload(file) {
  if (file.size <= EXTRAS_REMOVE_BG_SAFE_BYTES) return file;
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, EXTRAS_REMOVE_BG_MAX_DIMENSION / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d").drawImage(bitmap, 0, 0, width, height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", EXTRAS_REMOVE_BG_QUALITY));
  if (!blob) return file;
  const baseName = (file.name || "imagem").replace(/\.\w+$/, "");
  return new File([blob], `${baseName}.jpg`, { type: "image/jpeg" });
}

// Remocao de fundo 100% no navegador (a API do remove.bg foi encerrada em 01/12/2026).
// Modelo ormbg (Apache-2.0) via transformers.js, carregado sob demanda do CDN so quando
// o usuario clica "Remover fundo" - nao pesa no carregamento normal do painel. O modelo
// fica guardado no Cache Storage do navegador (cache "transformers-cache"), entao o
// download so acontece no primeiro uso de cada aparelho.
// WebGPU (fp16, ~88MB, ~5s/imagem) quando o aparelho suporta; senao WASM (uint8, ~44MB,
// ~15s/imagem, roda numa thread so porque o site nao e cross-origin isolated).
const EXTRAS_BG_TRANSFORMERS_URL = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js";
const EXTRAS_BG_MODEL_ID = "onnx-community/ormbg-ONNX";
let extrasBgSegmenterPromise = null;

async function extrasBgWebGpuAvailable() {
  try {
    return Boolean(navigator.gpu && await navigator.gpu.requestAdapter());
  } catch {
    return false;
  }
}

function extrasBgLoadSegmenter(device, onProgress) {
  return import(EXTRAS_BG_TRANSFORMERS_URL).then(({ pipeline }) => pipeline("background-removal", EXTRAS_BG_MODEL_ID, {
    device,
    dtype: device === "webgpu" ? "fp16" : "uint8",
    progress_callback: onProgress
  }));
}

async function extrasBgRemoveLocally(file, onProgress) {
  const imageUrl = URL.createObjectURL(file);
  try {
    if (!extrasBgSegmenterPromise) {
      const device = await extrasBgWebGpuAvailable() ? "webgpu" : "wasm";
      extrasBgSegmenterPromise = extrasBgLoadSegmenter(device, onProgress).then((segmenter) => ({ segmenter, device }));
      // Falha de carga (rede/CDN) nao pode ficar "presa" - limpa pra tentar de novo no proximo clique.
      extrasBgSegmenterPromise.catch(() => { extrasBgSegmenterPromise = null; });
    }
    let { segmenter, device } = await extrasBgSegmenterPromise;
    let output;
    try {
      output = await segmenter(imageUrl);
    } catch (error) {
      if (device !== "webgpu") throw error;
      // Alguns drivers/GPUs anunciam WebGPU mas falham ao executar o modelo - cai pro WASM.
      console.warn("Remoção de fundo via WebGPU falhou, usando WASM:", error);
      extrasBgSegmenterPromise = extrasBgLoadSegmenter("wasm", onProgress).then((s) => ({ segmenter: s, device: "wasm" }));
      extrasBgSegmenterPromise.catch(() => { extrasBgSegmenterPromise = null; });
      ({ segmenter } = await extrasBgSegmenterPromise);
      output = await segmenter(imageUrl);
    }
    // transformers.js 4.x devolve a imagem direto; 3.x devolvia uma lista.
    const resultImage = Array.isArray(output) ? output[0] : output;
    const resultCanvas = resultImage.toCanvas();
    const rawCanvas = document.createElement("canvas");
    rawCanvas.width = resultCanvas.width;
    rawCanvas.height = resultCanvas.height;
    rawCanvas.getContext("2d").drawImage(resultCanvas, 0, 0);
    return rawCanvas;
  } finally {
    URL.revokeObjectURL(imageUrl);
  }
}

async function extrasProceedRemoveBg() {
  if (!extrasPendingFile) return;
  const loadingTitle = document.getElementById("extrasLoadingTitle");
  const loadingSubtitle = document.getElementById("extrasLoadingSubtitle");
  loadingTitle.textContent = "Removendo o fundo…";
  loadingSubtitle.textContent = "Processando no próprio aparelho. Pode levar alguns segundos.";
  extrasShowPanel("loading");
  // Progresso do download do modelo (so aparece no primeiro uso do aparelho).
  const onProgress = (info) => {
    if (info.status === "progress" && /\.onnx$/.test(info.file || "")) {
      loadingTitle.textContent = "Baixando a IA de remoção de fundo…";
      loadingSubtitle.textContent = `${Math.round(info.progress || 0)}% — só na primeira vez neste aparelho.`;
    } else if (info.status === "ready") {
      loadingTitle.textContent = "Removendo o fundo…";
      loadingSubtitle.textContent = "Processando no próprio aparelho. Pode levar alguns segundos.";
    }
  };
  try {
    const uploadFile = await extrasPrepareRemoveBgUpload(extrasPendingFile);
    let rawCanvas;
    try {
      rawCanvas = await extrasBgRemoveLocally(uploadFile, onProgress);
    } catch (error) {
      console.error("Falha ao remover fundo localmente:", error);
      throw new Error(navigator.onLine === false
        ? "Sem internet para baixar a IA de remoção de fundo. Conecte-se e tente novamente."
        : "Não foi possível remover o fundo da imagem neste aparelho.");
    }
    extrasRawResultCanvas = extrasTrimTransparentEdges(rawCanvas);
    extrasSensitivity = 0;
    document.getElementById("extrasSensitivity").value = 0;
    document.getElementById("extrasBeforeImage").src = extrasPreviewObjectUrl;
    extrasRenderSensitivityPreview();
    extrasSetBeforeAfterSource("remove-bg");
    extrasShowPanel("beforeAfter");
  } catch (error) {
    document.getElementById("extrasErrorMessage").textContent = error.message;
    extrasShowPanel("error");
  } finally {
    loadingTitle.textContent = "Processando a imagem…";
    loadingSubtitle.textContent = "Isso leva alguns segundos.";
  }
}

function extrasSetBeforeAfterSource(source) {
  extrasBeforeAfterSource = source;
  // "Salvar assinatura" so faz sentido pros dois fluxos pensados pra assinatura -
  // "Remover fundo" processa foto de qualquer assunto, entao fica escondido ali.
  document.getElementById("extrasSaveSignatureButton").classList.toggle(
    "hidden",
    source !== "generate-handwriting"
  );
  // Dica so pro "Remover fundo": partes da mesma cor do fundo (ex.: branco de desenho
  // sobre fundo branco) a IA local apaga junto - o pincel Restaurar recupera.
  document.getElementById("extrasRestoreTip")?.classList.toggle("hidden", source !== "remove-bg");
  extrasShowSaveSignatureForm(false);
}

function extrasShowSaveSignatureForm(show) {
  document.getElementById("extrasSaveSignatureForm").classList.toggle("hidden", !show);
  if (show) document.getElementById("extrasSaveSignatureName").focus();
  else document.getElementById("extrasSaveSignatureName").value = "";
}

async function extrasConfirmSaveSignature() {
  if (!extrasRawResultCanvas) return;
  const name = document.getElementById("extrasSaveSignatureName").value.trim();
  if (!name) return showAppAlert("Digite um nome para a assinatura.", { type: "warning" });
  const button = document.getElementById("extrasSaveSignatureConfirmButton");
  button.disabled = true;
  try {
    const finalCanvas = extrasApplySensitivityToCanvas(extrasRawResultCanvas, extrasSensitivity);
    const dataUrl = finalCanvas.toDataURL("image/png");
    const now = new Date().toISOString();
    const item = {
      id: crypto.randomUUID(),
      name,
      source: "generated",
      imageData: dataUrl.slice(dataUrl.indexOf(",") + 1),
      imageMime: "image/png",
      thumbnailData: extrasGenerateThumbnail(finalCanvas, 160),
      createdAt: now,
      updatedAt: now
    };
    state.savedSignatures = state.savedSignatures || [];
    state.savedSignatures.push(item);
    await window.persistStateNow();
    extrasShowSaveSignatureForm(false);
    showAppAlert("Assinatura salva com sucesso. Veja em Assinaturas > Meus modelos.", { type: "success" });
  } catch (error) {
    console.error("Falha ao salvar assinatura:", error);
    showAppAlert(error.message || "Não foi possível salvar a assinatura.", { type: "error" });
  } finally {
    button.disabled = false;
  }
}

function extrasCancelBeforeAfter() {
  extrasRawResultCanvas = null;
  extrasSensitivity = 0;
  extrasShowSaveSignatureForm(false);
  extrasShowPanel(extrasPendingFile ? "preview" : "upload");
}

async function extrasProceedToEditorFromBeforeAfter() {
  if (!extrasRawResultCanvas) return;
  extrasShowPanel("loading");
  try {
    const finalCanvas = extrasApplySensitivityToCanvas(extrasRawResultCanvas, extrasSensitivity);
    const blob = await new Promise((resolve) => finalCanvas.toBlob(resolve, "image/png"));
    await extrasLoadResultBlob(blob);
    extrasShowPanel("editor");
    extrasApplyZoomStyle();
  } catch (error) {
    document.getElementById("extrasErrorMessage").textContent = "Não foi possível abrir o resultado.";
    extrasShowPanel("error");
  }
}

async function extrasLoadResultBlob(blob) {
  const bitmap = await createImageBitmap(blob);
  const canvas = document.getElementById("extrasCanvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0);
  const original = ctx.getImageData(0, 0, canvas.width, canvas.height);
  extrasState.originalImageData = original;
  extrasState.pristineImageData = new ImageData(new Uint8ClampedArray(original.data), original.width, original.height);
  extrasState.undoStack = [];
  extrasState.redoStack = [];
  extrasResetLiveObjects();
  extrasExitCropMode();
  extrasResetToolsUI();
}

function extrasResetToolsUI() {
  document.getElementById("extrasBrushSize").value = 30;
  document.getElementById("extrasOpacity").value = 60;
  document.getElementById("extrasTextSize").value = 28;
  document.getElementById("extrasFontFamily").value = "Arial, sans-serif";
  document.getElementById("extrasStrokeWidth").value = 3;
  extrasCancelAdjust();
  extrasState.tool = "select";
  extrasState.brushSize = 30;
  extrasState.tipShape = "round";
  extrasState.drawColor = "#e5342b";
  extrasState.opacity = 60;
  extrasState.shapeFill = "filled";
  extrasState.strokeColor = "#000000";
  extrasState.strokeWidth = 3;
  extrasState.fontFamily = "Arial, sans-serif";
  extrasState.textBold = false;
  extrasState.textItalic = false;
  extrasState.textUnderline = false;
  extrasState.textOutline = false;
  extrasState.textShadow = false;
  extrasState.colorPickTarget = null;
  extrasState.zoom = 1;
  extrasState.zoomPanArmed = false;
  document.getElementById("extrasZoomPanToggle").classList.remove("active");
  document.querySelectorAll("[data-extras-tool]").forEach((btn) => btn.classList.toggle("active", btn.dataset.extrasTool === "select"));
  document.querySelectorAll("#extrasTipShapeOptions button").forEach((btn) => btn.classList.toggle("active", btn.dataset.extrasTipShape === "round"));
  document.querySelectorAll("#extrasFillOptions button").forEach((btn) => btn.classList.toggle("active", btn.dataset.extrasFill === "filled"));
  document.querySelectorAll("#extrasDrawColorOptions button").forEach((btn) => btn.classList.toggle("active", btn.dataset.extrasDrawColor === extrasState.drawColor));
  const drawColorInput = document.getElementById("extrasDrawColorInput");
  if (drawColorInput) drawColorInput.value = extrasState.drawColor;
  document.querySelectorAll("#extrasStrokeColorOptions button").forEach((btn) => btn.classList.toggle("active", btn.dataset.extrasStrokeColor === extrasState.strokeColor));
  const strokeColorInput = document.getElementById("extrasStrokeColorInput");
  if (strokeColorInput) strokeColorInput.value = extrasState.strokeColor;
  extrasSyncTextStyleButtons(null);
  document.getElementById("extrasBackgroundColorInput").value = "#ffffff";
  extrasSetBackground("");
  extrasResetLiveObjects();
  extrasSyncToolOptionsVisibility();
  extrasApplyZoomStyle();
}

// Enquanto a ferramenta ativa e "select" e algo esta selecionado (Fabric ou legado),
// a barra de propriedades mostra os controles do TIPO do objeto selecionado (cor,
// contorno, fonte etc.), nao um painel vazio de "select" - sem precisar trocar
// extrasState.tool de verdade pra isso (trocar pra "pencil"/"signature" ligaria
// isDrawingMode e quebraria a selecao/arraste do Fabric).
function extrasPanelToolFor(tool) {
  if (tool !== "select") return tool;
  const fabricObj = extrasSelectedFabricObject();
  if (fabricObj) {
    // Checa adesivo ANTES do tipo generico - o coracao e um fabric.Path, mesmo tipo
    // usado pelo lapis/assinatura, mas nao deve mostrar o painel de pincel.
    if (fabricObj.extrasSticker) return "sticker";
    if (fabricObj.type === "rect") return "rect";
    if (fabricObj.type === "ellipse") return "ellipse";
    if (fabricObj.type === "textbox") return "text";
    if (fabricObj.type === "path") return "pencil";
  }
  return tool;
}

function extrasSyncToolOptionsVisibility() {
  const tool = extrasState.tool;
  const panelTool = extrasPanelToolFor(tool);
  const titleEl = document.getElementById("extrasToolPropertiesTitle");
  if (titleEl) titleEl.textContent = EXTRAS_TOOL_LABELS[panelTool] || EXTRAS_TOOL_LABELS[tool] || "";
  document.getElementById("extrasBrushSizeGroup").classList.toggle("hidden", !EXTRAS_BRUSH_TOOLS.has(panelTool));
  document.getElementById("extrasTipShapeGroup").classList.toggle("hidden", !EXTRAS_TIP_TOOLS.has(panelTool));
  document.getElementById("extrasOpacityGroup").classList.toggle("hidden", !EXTRAS_OPACITY_TOOLS.has(panelTool));
  document.getElementById("extrasFillGroup").classList.toggle("hidden", !EXTRAS_FILL_TOOLS.has(panelTool));
  document.getElementById("extrasStrokeGroup").classList.toggle("hidden", !EXTRAS_FILL_TOOLS.has(panelTool));
  document.getElementById("extrasColorGroup").classList.toggle("hidden", !EXTRAS_COLOR_TOOLS.has(panelTool));
  document.getElementById("extrasTextSizeGroup").classList.toggle("hidden", panelTool !== "text");
  document.getElementById("extrasTextStyleGroup").classList.toggle("hidden", panelTool !== "text");
  document.getElementById("extrasCropGroup").classList.toggle("hidden", tool !== "crop");
  document.getElementById("extrasBackgroundGroup").classList.toggle("hidden", tool !== "background");
  document.getElementById("extrasAdjustGroup").classList.toggle("hidden", tool !== "adjust");
  document.getElementById("extrasFiltersGroup").classList.toggle("hidden", tool !== "filters");
  document.getElementById("extrasFrameGroup").classList.toggle("hidden", tool !== "frame");
  document.getElementById("extrasStickersGroup").classList.toggle("hidden", tool !== "stickers");
  document.getElementById("extrasZoomGroup").classList.toggle("hidden", tool !== "zoom");
  document.getElementById("extrasSelectGroup").classList.toggle("hidden", tool !== "select" || panelTool !== "select");
  if (tool === "crop") extrasEnterCropMode(); else if (extrasState.cropping) extrasExitCropMode();
  if (tool !== "zoom") {
    extrasState.zoomPanArmed = false;
    document.getElementById("extrasZoomPanToggle").classList.remove("active");
  }
  const canvas = document.getElementById("extrasCanvas");
  if (canvas) {
    if (extrasState.colorPickTarget) canvas.style.cursor = "crosshair";
    else if (tool === "zoom") canvas.style.cursor = extrasState.zoomPanArmed ? "grab" : "default";
    else if (tool === "rect" || tool === "ellipse" || tool === "text") canvas.style.cursor = "crosshair";
    else if (tool === "background" || tool === "adjust" || tool === "filters" || tool === "frame" || tool === "stickers" || tool === "crop" || tool === "select") canvas.style.cursor = "default";
    else canvas.style.cursor = "none";
  }
  document.getElementById("extrasBrushCursor")?.classList.add("hidden");
}

function extrasSelectTool(tool) {
  if (tool !== extrasState.tool) {
    if (extrasState.tool === "adjust") extrasCancelAdjust();
    // Trocar de ferramenta so desseleciona - nao apaga mais os objetos so por trocar
    // (bug do sistema antigo, corrigido na Fase 2: so recorte/rotacao/ajuste ainda
    // apagam objetos, e so no proprio commit deles, nao so por ativar a ferramenta).
    if (extrasFabricCanvas) extrasFabricCanvas.discardActiveObject();
    extrasSyncPropertiesForSelection();
  }
  extrasActivateToolForSelection(tool);
}

function extrasActivateToolForSelection(tool) {
  extrasCancelTextInput();
  extrasState.colorPickTarget = null;
  extrasState.tool = tool;
  document.querySelectorAll("[data-extras-tool]").forEach((btn) => btn.classList.toggle("active", btn.dataset.extrasTool === tool));
  extrasSyncToolOptionsVisibility();
  extrasSyncFabricToolMode();
  if (extrasLastCursorEvent) extrasUpdateBrushCursor(extrasLastCursorEvent);
}

function extrasResetLiveObjects() {
  if (extrasFabricCanvas) extrasFabricCanvas.clear();
}

// Largura do texto com o espacamento extra entre caracteres ja somado - usada tanto
// pra medir a caixa do canvas em branco quanto pra desenhar a previa de assinatura,
// garantindo que as duas contas batem mesmo com letterSpacing preenchido (modelos de
// assinatura).
function extrasTextWidthWithSpacing(ctx, text, letterSpacing) {
  if (!letterSpacing) return ctx.measureText(text).width;
  let width = 0;
  for (const char of text) width += ctx.measureText(char).width + letterSpacing;
  return Math.max(0, width - letterSpacing);
}

// Usada so pela previa de "Escrita personalizada" (#signaturePreviewCanvas, fora do
// editor Fabric) - o unico lugar que ainda desenha texto com shear/letter-spacing
// direto no pixel, pra um objeto ad-hoc {text,x,y,size,color,fontFamily,slant,...}.
function extrasTextFontString(obj) {
  const parts = [];
  if (obj.italic) parts.push("italic");
  if (obj.bold) parts.push("bold");
  parts.push(`${obj.size}px`);
  parts.push(obj.fontFamily || "Arial, sans-serif");
  return parts.join(" ");
}

function extrasDrawStyledText(ctx, obj) {
  ctx.font = extrasTextFontString(obj);
  ctx.fillStyle = obj.color;
  ctx.textBaseline = "top";
  if (obj.slant) {
    // Inclinacao (assinatura estilizada): shear em torno do proprio ponto de ancora
    // do texto (obj.x, obj.y).
    const shear = Math.tan((obj.slant * Math.PI) / 180);
    ctx.transform(1, 0, shear, 1, -shear * obj.y, 0);
  }
  if (obj.letterSpacing) {
    let cursorX = obj.x;
    for (const char of obj.text) {
      ctx.fillText(char, cursorX, obj.y);
      cursorX += ctx.measureText(char).width + obj.letterSpacing;
    }
  } else {
    ctx.fillText(obj.text, obj.x, obj.y);
  }
  if (obj.underline) {
    const lineY = obj.y + obj.size * 1.05;
    const thickness = Math.max(1, obj.size * 0.06);
    ctx.fillRect(obj.x, lineY, obj.w, thickness);
  }
}

function extrasSyncTextStyleButtons(obj) {
  document.querySelectorAll("#extrasTextStyleOptions button").forEach((btn) => {
    const style = btn.dataset.extrasTextStyle;
    const active = obj ? !!obj[style] : !!extrasState[EXTRAS_TEXT_STYLE_STATE_KEYS[style]];
    btn.classList.toggle("active", active);
  });
}

function extrasSyncPropertiesForSelection() {
  const style = extrasCurrentSelectionStyle();

  const colorForUI = style ? style.color : extrasState.drawColor;
  document.querySelectorAll("#extrasDrawColorOptions button").forEach((btn) => btn.classList.toggle("active", (btn.dataset.extrasDrawColor || "") === colorForUI));
  const drawColorInput = document.getElementById("extrasDrawColorInput");
  if (drawColorInput) drawColorInput.value = colorForUI;

  const isShape = !!style && style.isShape;
  const strokeColorForUI = isShape ? style.strokeColor : extrasState.strokeColor;
  document.querySelectorAll("#extrasStrokeColorOptions button").forEach((btn) => btn.classList.toggle("active", (btn.dataset.extrasStrokeColor || "") === strokeColorForUI));
  const strokeColorInput = document.getElementById("extrasStrokeColorInput");
  if (strokeColorInput) strokeColorInput.value = strokeColorForUI;
  const strokeWidthInput = document.getElementById("extrasStrokeWidth");
  if (strokeWidthInput) strokeWidthInput.value = isShape ? style.strokeWidth : extrasState.strokeWidth;
  if (isShape) {
    document.querySelectorAll("#extrasFillOptions button").forEach((btn) => btn.classList.toggle("active", btn.dataset.extrasFill === style.fill));
  }

  const isText = !!style && style.isText;
  const fontSelect = document.getElementById("extrasFontFamily");
  if (fontSelect) fontSelect.value = isText ? style.fontFamily : extrasState.fontFamily;
  const textSizeInput = document.getElementById("extrasTextSize");
  if (textSizeInput && isText) textSizeInput.value = Math.round(style.size);
  extrasSyncTextStyleButtons(isText ? style : null);
}

function extrasBeginLiveEdit() {
  if (extrasSelectedFabricObject()) extrasPushUndo();
}

function extrasWireGestureInput(inputId, applyFn) {
  let dragStarted = false;
  document.addEventListener("input", (event) => {
    if (event.target.id !== inputId) return;
    if (!dragStarted) {
      dragStarted = true;
      extrasBeginLiveEdit();
    }
    applyFn(event.target.value);
  });
  document.addEventListener("change", (event) => {
    if (event.target.id !== inputId) return;
    dragStarted = false;
  });
}

function extrasSetDrawColor(color) {
  extrasState.drawColor = color;
  document.querySelectorAll("#extrasDrawColorOptions button").forEach((btn) => btn.classList.toggle("active", (btn.dataset.extrasDrawColor || "") === color));
  const input = document.getElementById("extrasDrawColorInput");
  if (input) input.value = color;
  extrasApplyToSelection(
    (obj) => {
      if (obj.type === "textbox") obj.set({ fill: color });
      else if (obj.type === "rect" || obj.type === "ellipse") obj.set({ fill: extrasState.shapeFill === "filled" ? color : "" });
      else if (obj.extrasSticker) obj.set({ fill: color });
      else obj.set({ stroke: color }); // path (lapis/assinatura)
    }
  );
  if (extrasFabricCanvas?.freeDrawingBrush) extrasFabricCanvas.freeDrawingBrush.color = color;
}

function extrasSetStrokeColor(color) {
  extrasState.strokeColor = color;
  document.querySelectorAll("#extrasStrokeColorOptions button").forEach((btn) => btn.classList.toggle("active", (btn.dataset.extrasStrokeColor || "") === color));
  const input = document.getElementById("extrasStrokeColorInput");
  if (input) input.value = color;
  extrasApplyToSelection((obj) => { if (obj.type === "rect" || obj.type === "ellipse") obj.set({ stroke: color }); });
}

function extrasSetStrokeWidth(width) {
  extrasState.strokeWidth = width;
  extrasApplyToSelection((obj) => { if (obj.type === "rect" || obj.type === "ellipse") obj.set({ strokeWidth: width }); });
}

function extrasSetFontFamily(fontFamily) {
  extrasState.fontFamily = fontFamily;
  extrasApplyToSelection((obj) => { if (obj.type === "textbox") obj.set({ fontFamily }); });
}

// Contorno automatico: preto pra texto claro, branco pra texto escuro - sem precisar
// de um seletor de cor proprio (Fase D, "recursos resumidos").
function extrasTextOutlineColorFor(fillColor) {
  const rgb = extrasHexToRgb(fillColor || "#000000");
  const luminance = (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255;
  return luminance > 0.55 ? "#000000" : "#ffffff";
}

function extrasToggleTextStyle(style) {
  const fabricObj = extrasSelectedFabricObject();
  if (fabricObj && fabricObj.type === "textbox") {
    extrasPushUndo();
    if (style === "bold") fabricObj.set({ fontWeight: fabricObj.fontWeight === "bold" ? "normal" : "bold" });
    else if (style === "italic") fabricObj.set({ fontStyle: fabricObj.fontStyle === "italic" ? "normal" : "italic" });
    else if (style === "underline") fabricObj.set({ underline: !fabricObj.underline });
    else if (style === "outline") {
      if (fabricObj.stroke) fabricObj.set({ stroke: null, strokeWidth: 0 });
      else fabricObj.set({ stroke: extrasTextOutlineColorFor(fabricObj.fill), strokeWidth: Math.max(1, Math.round(fabricObj.fontSize / 16)) });
    } else {
      fabricObj.set({ shadow: fabricObj.shadow ? null : new fabric.Shadow({
        color: "rgba(0,0,0,.45)",
        blur: Math.max(4, fabricObj.fontSize * 0.12),
        offsetX: 0,
        offsetY: Math.max(2, fabricObj.fontSize * 0.06)
      }) });
    }
    extrasFabricCanvas.requestRenderAll();
    extrasSyncPropertiesForSelection();
    return;
  }
  const key = EXTRAS_TEXT_STYLE_STATE_KEYS[style];
  extrasState[key] = !extrasState[key];
  extrasSyncTextStyleButtons(null);
}

function extrasStartColorPick(target) {
  extrasState.colorPickTarget = target;
  document.getElementById("extrasCanvas").style.cursor = "crosshair";
}

function extrasSampleColorAt(event) {
  const canvas = document.getElementById("extrasCanvas");
  const pt = extrasCanvasPoint(event);
  const x = extrasClamp(Math.round(pt.x), 0, canvas.width - 1);
  const y = extrasClamp(Math.round(pt.y), 0, canvas.height - 1);
  const data = canvas.getContext("2d").getImageData(x, y, 1, 1).data;
  if (data[3] === 0) return null;
  return `#${[data[0], data[1], data[2]].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

// Excluir o objeto selecionado (botao da barra de acoes/tecla Delete) - so cobre a
// camada Fabric (unica forma de criar/selecionar objeto desde a Fase 2 da reescrita).
function extrasDeleteSelectedObject() {
  const obj = extrasSelectedFabricObject();
  if (!obj) return;
  extrasPushUndo();
  extrasFabricCanvas.remove(obj);
  extrasFabricCanvas.requestRenderAll();
}

function extrasSetBackground(color) {
  extrasState.backgroundColor = color || "";
  extrasState.backgroundImage = null;
  const canvas = document.getElementById("extrasCanvas");
  canvas.style.backgroundColor = color || "transparent";
  canvas.style.backgroundImage = "";
  canvas.style.backgroundSize = "";
  canvas.classList.toggle("extras-canvas-checkered", !color);
  document.querySelectorAll("#extrasBackgroundOptions button").forEach((btn) => btn.classList.toggle("active", (btn.dataset.extrasBg || "") === (color || "")));
  extrasUpdateBackgroundImageUI();
}

function extrasSetBackgroundImage(dataUrl) {
  extrasState.backgroundColor = "";
  extrasState.backgroundImage = dataUrl;
  const canvas = document.getElementById("extrasCanvas");
  canvas.style.backgroundColor = "transparent";
  canvas.classList.remove("extras-canvas-checkered");
  canvas.style.backgroundImage = `url(${dataUrl})`;
  canvas.style.backgroundSize = "100% 100%";
  document.querySelectorAll("#extrasBackgroundOptions button").forEach((btn) => btn.classList.remove("active"));
  extrasUpdateBackgroundImageUI();
}

function extrasUpdateBackgroundImageUI() {
  const wrap = document.getElementById("extrasBackgroundImagePreview");
  const thumb = document.getElementById("extrasBackgroundImageThumb");
  if (!wrap || !thumb) return;
  if (extrasState.backgroundImage) {
    thumb.src = extrasState.backgroundImage;
    wrap.classList.remove("hidden");
  } else {
    thumb.src = "";
    wrap.classList.add("hidden");
  }
}

function extrasCanvasPoint(event) {
  const canvas = document.getElementById("extrasCanvas");
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  return { x: (event.clientX - rect.left) * scaleX, y: (event.clientY - rect.top) * scaleY };
}

function extrasCursorContentPosition(event) {
  const canvas = document.getElementById("extrasCanvas");
  const rect = canvas.getBoundingClientRect();
  return { x: canvas.offsetLeft + (event.clientX - rect.left), y: canvas.offsetTop + (event.clientY - rect.top) };
}

function extrasUpdateBrushCursor(event) {
  const cursor = document.getElementById("extrasBrushCursor");
  const canvas = document.getElementById("extrasCanvas");
  if (!cursor) return;
  if (extrasState.cropping || !EXTRAS_BRUSH_TOOLS.has(extrasState.tool)) {
    cursor.classList.add("hidden");
    return;
  }
  cursor.classList.remove("hidden");
  const rect = canvas.getBoundingClientRect();
  const displayScale = rect.width / canvas.width;
  const size = Math.max(4, extrasState.brushSize * displayScale);
  const pos = extrasCursorContentPosition(event);
  cursor.style.left = `${pos.x}px`;
  cursor.style.top = `${pos.y}px`;
  cursor.style.width = `${size}px`;
  cursor.style.height = `${size}px`;
  cursor.classList.toggle("extras-brush-cursor-square", EXTRAS_TIP_TOOLS.has(extrasState.tool) && extrasState.tipShape === "square");
}

function extrasHexToRgb(hex) {
  const value = String(hex || "#000000").replace("#", "");
  return [
    parseInt(value.substring(0, 2), 16) || 0,
    parseInt(value.substring(2, 4), 16) || 0,
    parseInt(value.substring(4, 6), 16) || 0
  ];
}

function extrasBlendPixel(frame, idx, rgb, alpha01) {
  if (alpha01 >= 1) {
    frame.data[idx] = rgb[0];
    frame.data[idx + 1] = rgb[1];
    frame.data[idx + 2] = rgb[2];
    frame.data[idx + 3] = 255;
    return;
  }
  const er = frame.data[idx];
  const eg = frame.data[idx + 1];
  const eb = frame.data[idx + 2];
  const ea = frame.data[idx + 3] / 255;
  const outA = alpha01 + ea * (1 - alpha01);
  if (outA <= 0) {
    frame.data[idx + 3] = 0;
    return;
  }
  frame.data[idx] = Math.round((rgb[0] * alpha01 + er * ea * (1 - alpha01)) / outA);
  frame.data[idx + 1] = Math.round((rgb[1] * alpha01 + eg * ea * (1 - alpha01)) / outA);
  frame.data[idx + 2] = Math.round((rgb[2] * alpha01 + eb * ea * (1 - alpha01)) / outA);
  frame.data[idx + 3] = Math.round(outA * 255);
}

function extrasStampBrush(frame, cx, cy) {
  const radius = extrasState.brushSize / 2;
  const tool = extrasState.tool;
  const pristine = extrasState.pristineImageData;
  if (tool === "restore" && (!pristine || pristine.width !== frame.width || pristine.height !== frame.height)) return;
  const isPaintTool = EXTRAS_PAINT_TOOLS.has(tool);
  const square = isPaintTool && extrasState.tipShape === "square";
  const rgb = isPaintTool ? extrasHexToRgb(extrasState.drawColor) : null;
  const alpha01 = tool === "marker" ? extrasState.opacity / 100 : 1;
  const minX = Math.max(0, Math.floor(cx - radius));
  const maxX = Math.min(frame.width - 1, Math.ceil(cx + radius));
  const minY = Math.max(0, Math.floor(cy - radius));
  const maxY = Math.min(frame.height - 1, Math.ceil(cy + radius));
  const radiusSq = radius * radius;
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const dx = x - cx;
      const dy = y - cy;
      if (square) {
        if (Math.abs(dx) > radius || Math.abs(dy) > radius) continue;
      } else if (dx * dx + dy * dy > radiusSq) {
        continue;
      }
      const idx = (y * frame.width + x) * 4;
      if (tool === "restore") {
        frame.data[idx] = pristine.data[idx];
        frame.data[idx + 1] = pristine.data[idx + 1];
        frame.data[idx + 2] = pristine.data[idx + 2];
        frame.data[idx + 3] = pristine.data[idx + 3];
      } else if (isPaintTool) {
        extrasBlendPixel(frame, idx, rgb, alpha01);
      } else {
        frame.data[idx + 3] = 0;
      }
    }
  }
}

function extrasStrokeLine(frame, from, to) {
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  const steps = Math.max(1, Math.ceil(distance / Math.max(4, extrasState.brushSize / 4)));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    extrasStampBrush(frame, from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t);
  }
}

function extrasPanPointerDown(event) {
  event.preventDefault();
  extrasPanActive = true;
  extrasPanStart = { x: event.clientX, y: event.clientY };
  const scroll = document.getElementById("extrasCanvasScroll");
  extrasPanScrollStart = { left: scroll.scrollLeft, top: scroll.scrollTop };
  document.getElementById("extrasCanvas").setPointerCapture(event.pointerId);
  scroll.classList.add("extras-panning");
}

function extrasPanPointerMove(event) {
  if (!extrasPanActive) return;
  const scroll = document.getElementById("extrasCanvasScroll");
  scroll.scrollLeft = extrasPanScrollStart.left - (event.clientX - extrasPanStart.x);
  scroll.scrollTop = extrasPanScrollStart.top - (event.clientY - extrasPanStart.y);
}

function extrasPanPointerUp() {
  extrasPanActive = false;
  document.getElementById("extrasCanvasScroll")?.classList.remove("extras-panning");
}

// extrasTextInputOverlay (HTML) so era mostrado/focado pelo antigo fluxo de criar/
// editar texto no canvas cru, substituido pelo fabric.Textbox com edicao inline nativa
// na Fase 2 da reescrita - mantido so como no-op defensivo (extrasActivateToolForSelection
// ainda chama isso a cada troca de ferramenta).
function extrasCancelTextInput() {
  document.getElementById("extrasTextInputOverlay")?.classList.add("hidden");
}

function extrasPointerDown(event) {
  if (extrasState.colorPickTarget) {
    event.preventDefault();
    const hex = extrasSampleColorAt(event);
    const target = extrasState.colorPickTarget;
    extrasState.colorPickTarget = null;
    if (hex) {
      if (target === "background") extrasSetBackground(hex);
      else {
        extrasBeginLiveEdit();
        if (target === "stroke") extrasSetStrokeColor(hex); else extrasSetDrawColor(hex);
      }
    }
    extrasSyncToolOptionsVisibility();
    return;
  }
  if (extrasState.cropping) return;
  const tool = extrasState.tool;
  if (tool === "background" || tool === "adjust" || tool === "filters" || tool === "frame" || tool === "stickers") return;
  if (tool === "zoom") {
    if (extrasState.zoomPanArmed) extrasPanPointerDown(event);
    return;
  }
  // Ferramentas de objeto (EXTRAS_OBJECT_TOOLS) e "select" nunca chegam aqui - a
  // camada Fabric por cima fica com pointer-events:auto nesse estado e captura o
  // clique primeiro (ver extrasSyncFabricToolMode/CSS .extras-objects-interactive).
  event.preventDefault();
  const canvas = document.getElementById("extrasCanvas");
  canvas.setPointerCapture(event.pointerId);
  extrasPushUndo();
  extrasDrawing = true;
  const ctx = canvas.getContext("2d");
  extrasStrokeFrame = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const point = extrasCanvasPoint(event);
  extrasStampBrush(extrasStrokeFrame, point.x, point.y);
  ctx.putImageData(extrasStrokeFrame, 0, 0);
  extrasLastPoint = point;
}

function extrasPointerMove(event) {
  if (extrasPanActive) {
    extrasPanPointerMove(event);
    return;
  }
  if (!extrasDrawing || !extrasStrokeFrame) return;
  const point = extrasCanvasPoint(event);
  extrasStrokeLine(extrasStrokeFrame, extrasLastPoint, point);
  document.getElementById("extrasCanvas").getContext("2d").putImageData(extrasStrokeFrame, 0, 0);
  extrasLastPoint = point;
}

function extrasPointerUp(event) {
  if (extrasPanActive) {
    extrasPanPointerUp();
    return;
  }
  extrasDrawing = false;
  extrasStrokeFrame = null;
  extrasLastPoint = null;
}

function extrasCaptureSnapshot() {
  const canvas = document.getElementById("extrasCanvas");
  return {
    width: canvas.width,
    height: canvas.height,
    data: canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height),
    pristine: extrasState.pristineImageData,
    // Camada Fabric (arquitetura hibrida) - toJSON() ja inclui "id" gracas ao patch em
    // initializeExtrasFabricLayer(). null quando a camada ainda nao existe.
    fabricJson: extrasFabricCanvas ? extrasFabricCanvas.toJSON() : null
  };
}

// Assincrona porque fabricCanvas.loadFromJSON() e assincrono (achado do spike da Fase
// 0) - antes disso, desfazer/refazer eram 100% sincronos. Chamadores devem tratar como
// promise; extrasUndo/extrasRedo ja tem uma trava contra chamadas sobrepostas.
async function extrasRestoreSnapshot(entry) {
  const canvas = document.getElementById("extrasCanvas");
  canvas.width = entry.width;
  canvas.height = entry.height;
  canvas.getContext("2d").putImageData(entry.data, 0, 0);
  extrasState.pristineImageData = entry.pristine;
  extrasSyncPropertiesForSelection();
  extrasCancelAdjust();
  extrasApplyZoomStyle();
  if (extrasFabricCanvas) {
    if (entry.fabricJson) await extrasFabricCanvas.loadFromJSON(entry.fabricJson);
    else extrasFabricCanvas.clear();
    extrasFabricCanvas.requestRenderAll();
  }
}

function extrasPushUndo() {
  extrasState.undoStack.push(extrasCaptureSnapshot());
  if (extrasState.undoStack.length > EXTRAS_UNDO_LIMIT) extrasState.undoStack.shift();
  extrasState.redoStack = [];
}

// extrasUndoRedoBusy: sem isso, apertar Ctrl+Z rapido demais dispara restauracoes
// sobrepostas (loadFromJSON e assincrono) - so possivel desde que o desfazer passou a
// cobrir a camada Fabric tambem.
let extrasUndoRedoBusy = false;

async function extrasUndo() {
  if (extrasUndoRedoBusy) return;
  const entry = extrasState.undoStack.pop();
  if (!entry) return;
  extrasUndoRedoBusy = true;
  try {
    extrasState.redoStack.push(extrasCaptureSnapshot());
    if (extrasState.redoStack.length > EXTRAS_UNDO_LIMIT) extrasState.redoStack.shift();
    await extrasRestoreSnapshot(entry);
  } finally {
    extrasUndoRedoBusy = false;
  }
}

async function extrasRedo() {
  if (extrasUndoRedoBusy) return;
  const entry = extrasState.redoStack.pop();
  if (!entry) return;
  extrasUndoRedoBusy = true;
  try {
    extrasState.undoStack.push(extrasCaptureSnapshot());
    if (extrasState.undoStack.length > EXTRAS_UNDO_LIMIT) extrasState.undoStack.shift();
    await extrasRestoreSnapshot(entry);
  } finally {
    extrasUndoRedoBusy = false;
  }
}

function extrasImageDataToCanvas(imageData) {
  const canvas = document.createElement("canvas");
  canvas.width = imageData.width;
  canvas.height = imageData.height;
  canvas.getContext("2d").putImageData(imageData, 0, 0);
  return canvas;
}

function extrasRotateImageData(imageData) {
  const src = extrasImageDataToCanvas(imageData);
  const dst = document.createElement("canvas");
  dst.width = imageData.height;
  dst.height = imageData.width;
  const dctx = dst.getContext("2d");
  dctx.translate(dst.width / 2, dst.height / 2);
  dctx.rotate(Math.PI / 2);
  dctx.drawImage(src, -src.width / 2, -src.height / 2);
  return dctx.getImageData(0, 0, dst.width, dst.height);
}

function extrasCropImageData(imageData, rect) {
  const src = extrasImageDataToCanvas(imageData);
  const dst = document.createElement("canvas");
  dst.width = rect.w;
  dst.height = rect.h;
  dst.getContext("2d").drawImage(src, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);
  return dst.getContext("2d").getImageData(0, 0, rect.w, rect.h);
}

// Fase C (molduras): "simples" e uma cor solida; "sombra" e um degrade radial do
// centro (transparente, some sob a foto) ate a borda externa (quase preto) - da um
// efeito de vinheta sem precisar desenhar cada lado/canto da moldura separado.
// "sombra": um degrade radial calibrado pela DISTANCIA ATE O CENTRO nao cobre uma
// moldura de espessura UNIFORME em retangulo - o meio de cada lado fica bem mais
// perto do centro que os cantos, entao ficava translucido (quadriculado do "sem
// fundo" aparecia atraves) enquanto os cantos ficavam opacos. Trocado por um efeito
// mais robusto e mais parecido com "sombra" de verdade: fundo solido neutro (mesmo
// tom escuro do editor) + a foto desenhada por cima com sombra suave do proprio
// canvas 2D (shadowColor/shadowBlur/shadowOffsetY), como uma foto flutuando.
function extrasDrawFrameBackground(ctx, w, h, style, color) {
  ctx.fillStyle = style === "shadow" ? "#161f1a" : color;
  ctx.fillRect(0, 0, w, h);
}

function extrasCompositeFramePhoto(ctx, source, offsetX, offsetY, width, style) {
  if (style === "shadow") {
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,.55)";
    ctx.shadowBlur = Math.max(10, width * 0.7);
    ctx.shadowOffsetY = Math.max(4, width * 0.3);
    ctx.drawImage(source, offsetX, offsetY);
    ctx.restore();
  } else {
    ctx.drawImage(source, offsetX, offsetY);
  }
}

// Reaproveitada tanto pro canvas visivel quanto pro pristineImageData (Restaurar
// continua funcionando dentro da foto original depois de aplicar uma moldura,
// mesmo padrao de extrasCropImageData/extrasRotateImageData pro Restaurar sobreviver
// a recorte/rotacao).
function extrasExpandImageData(imageData, offsetX, offsetY, newW, newH, style, color) {
  const src = extrasImageDataToCanvas(imageData);
  const dst = document.createElement("canvas");
  dst.width = newW;
  dst.height = newH;
  const dctx = dst.getContext("2d");
  extrasDrawFrameBackground(dctx, newW, newH, style, color);
  dctx.drawImage(src, offsetX, offsetY);
  return dctx.getImageData(0, 0, newW, newH);
}

function extrasSetFrameStyle(style) {
  document.querySelectorAll("#extrasFrameStyleOptions button").forEach((btn) => btn.classList.toggle("active", btn.dataset.extrasFrameStyle === style));
  document.getElementById("extrasFrameColorGroup").classList.toggle("hidden", style !== "solid");
}

function extrasSetFrameColor(color) {
  document.querySelectorAll("#extrasFrameColorOptions button").forEach((btn) => btn.classList.toggle("active", (btn.dataset.extrasFrameColor || "") === color));
  const input = document.getElementById("extrasFrameColorInput");
  if (input) input.value = color;
}

function extrasApplyFrame() {
  const width = Math.round(Number(document.getElementById("extrasFrameWidth").value)) || 0;
  if (width <= 0) return;
  const style = document.querySelector("#extrasFrameStyleOptions button.active")?.dataset.extrasFrameStyle || "solid";
  const color = document.getElementById("extrasFrameColorInput").value;
  extrasPushUndo();
  const canvas = document.getElementById("extrasCanvas");
  const newWidth = canvas.width + width * 2;
  const newHeight = canvas.height + width * 2;
  const temp = document.createElement("canvas");
  temp.width = newWidth;
  temp.height = newHeight;
  const tctx = temp.getContext("2d");
  extrasDrawFrameBackground(tctx, newWidth, newHeight, style, color);
  extrasCompositeFramePhoto(tctx, canvas, width, width, width, style);
  canvas.width = newWidth;
  canvas.height = newHeight;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, newWidth, newHeight);
  ctx.drawImage(temp, 0, 0);
  if (extrasState.pristineImageData) {
    extrasState.pristineImageData = extrasExpandImageData(extrasState.pristineImageData, width, width, newWidth, newHeight, style, color);
  }
  extrasTranslateFabricObjects(width, width, newWidth, newHeight);
  extrasSyncLayers();
  extrasApplyZoomStyle();
}

// Fase E (adesivos): cria o objeto Fabric a partir da tabela EXTRAS_STICKERS,
// normaliza pro mesmo tamanho de exibicao (a escala nativa de cada path/poligono
// varia) e centraliza no canvas - mesmo fluxo de signatureAddToEditor() (pushUndo
// -> criar objeto Fabric -> add -> setActiveObject), sem trocar de ferramenta
// (fica em "stickers" pra facilitar adicionar varios em sequencia, mesmo
// comportamento ja usado por retangulo/elipse/texto).
function extrasNormalizeStickerSize(obj, targetSize) {
  const scale = targetSize / Math.max(obj.width, obj.height);
  obj.set({ scaleX: scale, scaleY: scale });
}

function extrasInsertSticker(key) {
  const config = EXTRAS_STICKERS[key];
  if (!config || !extrasFabricCanvas) return;
  extrasPushUndo();
  const canvas = document.getElementById("extrasCanvas");
  const color = extrasState.drawColor;
  const obj = config.path ? new fabric.Path(config.path, { fill: color }) : new fabric.Polygon(config.points, { fill: color });
  obj.extrasSticker = true;
  obj.id = `obj-${extrasObjectSeq++}`;
  extrasNormalizeStickerSize(obj, Math.min(canvas.width, canvas.height) * 0.25);
  obj.set({
    left: (canvas.width - obj.getScaledWidth()) / 2,
    top: (canvas.height - obj.getScaledHeight()) / 2
  });
  extrasFabricCanvas.add(obj);
  extrasFabricCanvas.setActiveObject(obj);
  extrasFabricCanvas.requestRenderAll();
}

// Gira os objetos Fabric 90 graus em volta do MESMO centro que a rotacao de pixel usa
// (ver extrasRotate) - formula direta de rotacao 90 graus horaria num sistema y-pra-
// baixo: um ponto (x,y) num canvas de altura H vira (H - y, x). oldHeight e a altura
// do canvas ANTES da rotacao (capturada antes de canvas.width/height trocarem).
function extrasRotateFabricObjects(oldHeight) {
  if (!extrasFabricCanvas) return;
  extrasFabricCanvas.getObjects().forEach((obj) => {
    const center = obj.getCenterPoint();
    obj.set({ angle: (obj.angle || 0) + 90 });
    obj.setPositionByOrigin(new fabric.Point(oldHeight - center.y, center.x), "center", "center");
    obj.setCoords();
  });
  extrasFabricCanvas.requestRenderAll();
}

function extrasRotate() {
  extrasExitCropMode();
  const canvas = document.getElementById("extrasCanvas");
  extrasPushUndo();
  const w = canvas.width;
  const h = canvas.height;
  const temp = document.createElement("canvas");
  temp.width = h;
  temp.height = w;
  const tctx = temp.getContext("2d");
  tctx.translate(h / 2, w / 2);
  tctx.rotate(Math.PI / 2);
  tctx.drawImage(canvas, -w / 2, -h / 2);
  canvas.width = h;
  canvas.height = w;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(temp, 0, 0);
  if (extrasState.pristineImageData) extrasState.pristineImageData = extrasRotateImageData(extrasState.pristineImageData);
  extrasRotateFabricObjects(h);
  extrasApplyZoomStyle();
}

function extrasCanvasBoundsInScroll() {
  const canvas = document.getElementById("extrasCanvas");
  return {
    left: canvas.offsetLeft,
    top: canvas.offsetTop,
    right: canvas.offsetLeft + canvas.offsetWidth,
    bottom: canvas.offsetTop + canvas.offsetHeight
  };
}

function initializeExtrasFabricLayer() {
  if (extrasFabricCanvas || typeof fabric === "undefined") return;
  if (!document.getElementById("extrasObjectsCanvas")) return;
  if (!extrasFabricObjectPatched) {
    // Fabric so serializa as props conhecidas de cada classe - sem isso, o "id" que o
    // app usa pra ligar objeto<->selecao<->desfazer some silenciosamente do
    // toJSON()/toObject() (achado no spike da Fase 0, ver plano da reescrita).
    // "extrasSticker" (Fase E) entra pelo mesmo motivo - sem isso, um adesivo perderia
    // a marcacao ao passar por desfazer/refazer (loadFromJSON) e passaria a ser tratado
    // como objeto generico (cor deixaria de aplicar em fill).
    const baseToObject = fabric.Object.prototype.toObject;
    fabric.Object.prototype.toObject = function (propertiesToInclude) {
      return baseToObject.call(this, (propertiesToInclude || []).concat(["id", "extrasSticker"]));
    };
    extrasFabricObjectPatched = true;
  }
  extrasFabricCanvas = new fabric.Canvas("extrasObjectsCanvas", {
    selection: true,
    preserveObjectStacking: true,
    backgroundColor: "" // transparente - a foto de verdade fica na camada de baixo
  });
  // O proprio Fabric envolve o <canvas> num <div class="canvas-container"> com
  // position:relative inline - sobrescreve pra ficar exatamente por cima da camada da
  // foto (confirmado no spike: precisa ser depois da construcao, senao o Fabric
  // reescreve o inline style dele mesmo).
  extrasFabricCanvas.wrapperEl.style.position = "absolute";
  extrasFabricCanvas.wrapperEl.style.top = "0";
  extrasFabricCanvas.wrapperEl.style.left = "0";
  extrasFabricCanvas.wrapperEl.classList.remove("extras-objects-interactive");
  extrasSyncLayers();
  extrasWireFabricObjectCreation();
  const extrasOnFabricSelectionChange = () => {
    extrasSyncToolOptionsVisibility();
    extrasSyncPropertiesForSelection();
  };
  extrasFabricCanvas.on("selection:created", extrasOnFabricSelectionChange);
  extrasFabricCanvas.on("selection:updated", extrasOnFabricSelectionChange);
  extrasFabricCanvas.on("selection:cleared", extrasOnFabricSelectionChange);
  // O anel do cursor do pincel (#extrasBrushCursor) e posicionado a partir de
  // #extrasCanvas (camada de baixo) - continua correto mesmo pro lapis/assinatura
  // desenhando na camada Fabric por cima, ja que as duas ficam sempre alinhadas
  // (extrasSyncLayers), mas precisa de listener proprio aqui porque o Fabric, quando
  // interativo, intercepta o pointermove antes dele chegar em #extrasCanvas.
  extrasFabricCanvas.on("mouse:move", (opt) => {
    extrasLastCursorEvent = opt.e;
    extrasUpdateBrushCursor(opt.e);
  });
  extrasFabricCanvas.wrapperEl.addEventListener("pointerleave", () => {
    document.getElementById("extrasBrushCursor").classList.add("hidden");
  });
}

let extrasFabricDrawingShape = null;
// Clicar fora de um texto em edicao dispara "text:editing:exited" E o mouse:down
// desse MESMO clique (Fabric processa a saida da edicao antes de emitir o evento
// publico) - sem essa trava, esse clique tambem seria interpretado como "criar texto
// novo aqui", deixando uma caixa de texto vazia extra pra tras.
let extrasFabricSuppressNextTextCreate = false;

// Ferramentas de objeto (Fase 2 da reescrita): texto/retangulo/elipse na camada
// Fabric via clique/arraste direto nela; lapis/caneta-assinatura via isDrawingMode
// nativo do Fabric (extrasSyncFabricToolMode liga o pincel). Apagar/Restaurar/
// Marcador continuam 100% na camada de baixo, sem nenhuma mudanca (arquitetura
// hibrida - ver plano).
function extrasWireFabricObjectCreation() {
  extrasFabricCanvas.on("mouse:down", (opt) => {
    const tool = extrasState.tool;
    if (extrasFabricCanvas.isDrawingMode) {
      // Lapis/assinatura: deixa o proprio PencilBrush do Fabric conduzir o traco,
      // so garante que da pra desfazer o traco inteiro depois.
      extrasPushUndo();
      return;
    }
    if (opt.target) return; // clicou num objeto existente - deixa o Fabric selecionar
    if (tool === "text") {
      if (extrasFabricSuppressNextTextCreate) { extrasFabricSuppressNextTextCreate = false; return; }
      const pointer = extrasFabricCanvas.getScenePoint(opt.e);
      extrasPushUndo();
      const fontSize = Number(document.getElementById("extrasTextSize").value) || 28;
      const textbox = new fabric.Textbox("Texto", {
        left: pointer.x,
        top: pointer.y,
        fontSize,
        fill: extrasState.drawColor,
        fontFamily: extrasState.fontFamily,
        fontWeight: extrasState.textBold ? "bold" : "normal",
        fontStyle: extrasState.textItalic ? "italic" : "normal",
        underline: extrasState.textUnderline,
        stroke: extrasState.textOutline ? extrasTextOutlineColorFor(extrasState.drawColor) : null,
        strokeWidth: extrasState.textOutline ? Math.max(1, Math.round(fontSize / 16)) : 0,
        shadow: extrasState.textShadow ? new fabric.Shadow({
          color: "rgba(0,0,0,.45)",
          blur: Math.max(4, fontSize * 0.12),
          offsetX: 0,
          offsetY: Math.max(2, fontSize * 0.06)
        }) : null
      });
      textbox.id = `obj-${extrasObjectSeq++}`;
      extrasFabricCanvas.add(textbox);
      extrasFabricCanvas.setActiveObject(textbox);
      extrasFabricCanvas.requestRenderAll();
      textbox.enterEditing();
      textbox.selectAll();
      return;
    }
    if (tool === "rect" || tool === "ellipse") {
      const pointer = extrasFabricCanvas.getScenePoint(opt.e);
      extrasPushUndo();
      const fill = extrasState.shapeFill === "filled" ? extrasState.drawColor : "";
      const commonProps = {
        left: pointer.x, top: pointer.y, width: 1, height: 1,
        fill, stroke: extrasState.strokeColor, strokeWidth: extrasState.strokeWidth,
        selectable: false
      };
      const shape = tool === "rect" ? new fabric.Rect(commonProps) : new fabric.Ellipse({ ...commonProps, rx: 0.5, ry: 0.5 });
      shape.id = `obj-${extrasObjectSeq++}`;
      extrasFabricCanvas.add(shape);
      extrasFabricDrawingShape = { shape, startX: pointer.x, startY: pointer.y };
      return;
    }
  });

  extrasFabricCanvas.on("mouse:move", (opt) => {
    if (!extrasFabricDrawingShape) return;
    const pointer = extrasFabricCanvas.getScenePoint(opt.e);
    const { shape, startX, startY } = extrasFabricDrawingShape;
    const left = Math.min(startX, pointer.x);
    const top = Math.min(startY, pointer.y);
    const width = Math.max(1, Math.abs(pointer.x - startX));
    const height = Math.max(1, Math.abs(pointer.y - startY));
    const props = { left, top, width, height };
    if (shape.type === "ellipse") { props.rx = width / 2; props.ry = height / 2; }
    shape.set(props);
    shape.setCoords();
    extrasFabricCanvas.requestRenderAll();
  });

  extrasFabricCanvas.on("mouse:up", () => {
    if (!extrasFabricDrawingShape) return;
    const { shape } = extrasFabricDrawingShape;
    extrasFabricDrawingShape = null;
    if (shape.width < 4 && shape.height < 4) {
      extrasFabricCanvas.remove(shape);
      return;
    }
    shape.set({ selectable: true });
    shape.setCoords();
    extrasFabricCanvas.setActiveObject(shape);
    extrasFabricCanvas.requestRenderAll();
  });

  // Texto vazio ao sair da edicao (usuario apagou tudo) - remove o objeto, mesmo
  // comportamento do fluxo antigo (overlay HTML) pra texto novo deixado em branco.
  extrasFabricCanvas.on("text:editing:exited", (opt) => {
    if (extrasState.tool === "text") extrasFabricSuppressNextTextCreate = true;
    const textbox = opt.target;
    if (textbox && !textbox.text.trim()) {
      extrasFabricCanvas.remove(textbox);
      extrasFabricCanvas.requestRenderAll();
    }
  });

  extrasFabricCanvas.on("path:created", (opt) => {
    opt.path.id = `obj-${extrasObjectSeq++}`;
  });
}

// Liga/desliga a camada Fabric conforme a ferramenta ativa - so "select" e as 5
// ferramentas de objeto (EXTRAS_OBJECT_TOOLS) capturam clique; nas demais (apagar/
// restaurar/marcador/recortar/fundo/ajustar/zoom) a camada fica transparente a
// eventos, deixando tudo passar pra camada da foto embaixo, como sempre.
function extrasSyncFabricToolMode() {
  if (!extrasFabricCanvas) return;
  const tool = extrasState.tool;
  const interactive = tool === "select" || EXTRAS_OBJECT_TOOLS.has(tool);
  extrasFabricCanvas.wrapperEl.classList.toggle("extras-objects-interactive", interactive);
  extrasFabricCanvas.selection = tool === "select";
  const isFreehand = tool === "pencil" || tool === "signature";
  extrasFabricCanvas.isDrawingMode = isFreehand;
  if (isFreehand) {
    const brush = new fabric.PencilBrush(extrasFabricCanvas);
    brush.width = extrasState.brushSize;
    brush.color = extrasState.drawColor;
    extrasFabricCanvas.freeDrawingBrush = brush;
  }
  if (!interactive) extrasFabricCanvas.discardActiveObject();
  extrasFabricCanvas.requestRenderAll();
}

function extrasSelectedFabricObject() {
  return extrasFabricCanvas ? extrasFabricCanvas.getActiveObject() : null;
}

// Le o estilo atual do objeto Fabric selecionado num formato comum, pra alimentar a
// barra de propriedades sem duplicar logica em cada lugar que exibe/aplica estilo.
function extrasCurrentSelectionStyle() {
  const fabricObj = extrasSelectedFabricObject();
  if (!fabricObj) return null;
  const isShape = fabricObj.type === "rect" || fabricObj.type === "ellipse";
  const isText = fabricObj.type === "textbox";
  const isSticker = !!fabricObj.extrasSticker;
  return {
    color: isText ? fabricObj.fill : (isShape ? (fabricObj.fill || extrasState.drawColor) : (isSticker ? fabricObj.fill : fabricObj.stroke)),
    isShape,
    strokeColor: fabricObj.stroke,
    strokeWidth: fabricObj.strokeWidth,
    fill: isShape ? (fabricObj.fill ? "filled" : "outline") : null,
    isText,
    fontFamily: fabricObj.fontFamily,
    size: fabricObj.fontSize,
    bold: fabricObj.fontWeight === "bold",
    italic: fabricObj.fontStyle === "italic",
    underline: !!fabricObj.underline,
    outline: !!fabricObj.stroke,
    shadow: !!fabricObj.shadow
  };
}

// Aplica uma mudanca de propriedade no objeto Fabric selecionado - no-op se nada
// estiver selecionado.
function extrasApplyToSelection(fabricMutate) {
  const fabricObj = extrasSelectedFabricObject();
  if (!fabricObj) return false;
  fabricMutate(fabricObj);
  fabricObj.setCoords();
  extrasFabricCanvas.requestRenderAll();
  return true;
}

// Mantem a camada de objetos (Fabric) com o MESMO tamanho de pixel e a MESMA escala
// de exibicao (CSS) da camada da foto - chamada sempre que extrasApplyZoomStyle roda,
// que por sua vez ja e chamada por todo caminho que redimensiona a foto (carregar
// imagem, recortar, girar, resetar, zoom). Ponto central pra evitar desalinhamento
// entre as duas camadas (o risco #1 identificado no plano da reescrita).
function extrasSyncLayers() {
  if (!extrasFabricCanvas) return;
  const canvas = document.getElementById("extrasCanvas");
  const width = canvas.width;
  const height = canvas.height;
  const cssWidth = parseFloat(canvas.style.width) || width;
  const cssHeight = parseFloat(canvas.style.height) || height;
  if (extrasFabricCanvas.width !== width || extrasFabricCanvas.height !== height) {
    extrasFabricCanvas.setDimensions({ width, height });
  }
  extrasFabricCanvas.setDimensions({ width: `${cssWidth}px`, height: `${cssHeight}px` }, { cssOnly: true });
  extrasFabricCanvas.requestRenderAll();
}

function extrasComputeBaseScale() {
  const canvas = document.getElementById("extrasCanvas");
  const scroll = document.getElementById("extrasCanvasScroll");
  const availableWidth = Math.max(80, scroll.clientWidth - 40);
  const availableHeight = Math.max(80, Math.min(window.innerHeight * 0.55, 560));
  return Math.min(1, availableWidth / canvas.width, availableHeight / canvas.height);
}

function extrasApplyZoomStyle() {
  const canvas = document.getElementById("extrasCanvas");
  extrasBaseScale = extrasComputeBaseScale();
  const scale = extrasBaseScale * extrasState.zoom;
  canvas.style.width = `${canvas.width * scale}px`;
  canvas.style.height = `${canvas.height * scale}px`;
  const label = document.getElementById("extrasZoomLabel");
  if (label) label.textContent = `${Math.round(extrasState.zoom * 100)}%`;
  extrasSyncLayers();
}

function extrasSetZoom(value) {
  extrasState.zoom = extrasClamp(value, 0.5, 4);
  extrasApplyZoomStyle();
}

function extrasRenderCropOverlay() {
  const overlay = document.getElementById("extrasCropOverlay");
  overlay.style.left = `${extrasCropRect.left}px`;
  overlay.style.top = `${extrasCropRect.top}px`;
  overlay.style.width = `${extrasCropRect.width}px`;
  overlay.style.height = `${extrasCropRect.height}px`;
}

function extrasEnterCropMode() {
  if (extrasState.cropping) return;
  extrasState.cropping = true;
  document.getElementById("extrasBrushCursor")?.classList.add("hidden");
  extrasCropBounds = extrasCanvasBoundsInScroll();
  const w = (extrasCropBounds.right - extrasCropBounds.left) * 0.8;
  const h = (extrasCropBounds.bottom - extrasCropBounds.top) * 0.8;
  extrasCropRect = {
    left: extrasCropBounds.left + (extrasCropBounds.right - extrasCropBounds.left - w) / 2,
    top: extrasCropBounds.top + (extrasCropBounds.bottom - extrasCropBounds.top - h) / 2,
    width: w,
    height: h
  };
  document.getElementById("extrasCropOverlay").classList.remove("hidden");
  extrasRenderCropOverlay();
}

function extrasExitCropMode() {
  extrasState.cropping = false;
  extrasCropRect = null;
  extrasCropBounds = null;
  document.getElementById("extrasCropOverlay")?.classList.add("hidden");
}

// Translada os objetos Fabric pelo mesmo deslocamento do recorte (-x,-y) e remove so
// os que ficarem TOTALMENTE fora da nova area (0..newWidth, 0..newHeight) - o oposto
// do bug antigo, que apagava todos os objetos so por recortar (Fase 3 da reescrita).
function extrasTranslateFabricObjects(dx, dy, newWidth, newHeight) {
  if (!extrasFabricCanvas) return;
  const toRemove = [];
  extrasFabricCanvas.getObjects().forEach((obj) => {
    obj.set({ left: obj.left + dx, top: obj.top + dy });
    obj.setCoords();
    const box = obj.getBoundingRect();
    const outside = box.left + box.width <= 0 || box.top + box.height <= 0 || box.left >= newWidth || box.top >= newHeight;
    if (outside) toRemove.push(obj);
  });
  toRemove.forEach((obj) => extrasFabricCanvas.remove(obj));
  extrasFabricCanvas.requestRenderAll();
}

function extrasApplyCrop() {
  if (!extrasCropRect) return;
  const canvas = document.getElementById("extrasCanvas");
  const canvasBox = extrasCanvasBoundsInScroll();
  const scaleX = canvas.width / (canvasBox.right - canvasBox.left);
  const scaleY = canvas.height / (canvasBox.bottom - canvasBox.top);
  const x = extrasClamp(Math.round((extrasCropRect.left - canvasBox.left) * scaleX), 0, canvas.width - 1);
  const y = extrasClamp(Math.round((extrasCropRect.top - canvasBox.top) * scaleY), 0, canvas.height - 1);
  const w = extrasClamp(Math.round(extrasCropRect.width * scaleX), 1, canvas.width - x);
  const h = extrasClamp(Math.round(extrasCropRect.height * scaleY), 1, canvas.height - y);
  if (w < 4 || h < 4) {
    extrasExitCropMode();
    return;
  }
  extrasPushUndo();
  const temp = document.createElement("canvas");
  temp.width = w;
  temp.height = h;
  temp.getContext("2d").drawImage(canvas, x, y, w, h, 0, 0, w, h);
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(temp, 0, 0);
  if (extrasState.pristineImageData) extrasState.pristineImageData = extrasCropImageData(extrasState.pristineImageData, { x, y, w, h });
  extrasTranslateFabricObjects(-x, -y, w, h);
  extrasExitCropMode();
  extrasSelectTool("erase");
  extrasApplyZoomStyle();
}

function extrasAdjustFilterString() {
  const brightness = document.getElementById("extrasBrightness").value;
  const contrast = document.getElementById("extrasContrast").value;
  const saturate = document.getElementById("extrasSaturate").value;
  const hue = document.getElementById("extrasHue").value;
  const blur = document.getElementById("extrasBlur").value;
  const grayscale = document.getElementById("extrasGrayscale").value;
  const sepia = document.getElementById("extrasSepia").value;
  return `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturate}%) hue-rotate(${hue}deg) blur(${blur}px) grayscale(${grayscale}%) sepia(${sepia}%)`;
}

function extrasAdjustIsNeutral() {
  return Number(document.getElementById("extrasBrightness").value) === 100
    && Number(document.getElementById("extrasContrast").value) === 100
    && Number(document.getElementById("extrasSaturate").value) === 100
    && Number(document.getElementById("extrasHue").value) === 0
    && Number(document.getElementById("extrasBlur").value) === 0
    && Number(document.getElementById("extrasGrayscale").value) === 0
    && Number(document.getElementById("extrasSepia").value) === 0;
}

// Mexer manualmente num slider deixa de corresponder a um preset nomeado - limpa
// o destaque de filtro ativo (se houver) pra nao sugerir que ainda e "Vintage" etc.
function extrasPreviewAdjust() {
  document.getElementById("extrasCanvas").style.filter = extrasAdjustFilterString();
  extrasSetActiveFilterButton(null);
}

function extrasSetActiveFilterButton(key) {
  document.querySelectorAll("#extrasFilterOptions button").forEach((btn) => btn.classList.toggle("active", btn.dataset.extrasFilter === key));
}

function extrasCancelAdjust() {
  document.getElementById("extrasBrightness").value = 100;
  document.getElementById("extrasContrast").value = 100;
  document.getElementById("extrasSaturate").value = 100;
  document.getElementById("extrasHue").value = 0;
  document.getElementById("extrasBlur").value = 0;
  document.getElementById("extrasGrayscale").value = 0;
  document.getElementById("extrasSepia").value = 0;
  document.getElementById("extrasCanvas").style.filter = "";
}

// Fase B: aplica um preset de filtro (grade de botoes na categoria "Filtros") -
// so preenche os mesmos sliders do Ajuste manual (+ grayscale/sepia escondidos)
// e comita direto via extrasApplyAdjust(), sem nenhum pipeline de renderizacao novo.
// O destaque do botao e setado DEPOIS de aplicar (extrasApplyAdjust -> extrasCancelAdjust
// zera os sliders mas nao mexe no destaque) pra continuar marcado como "o filtro
// atual da foto" mesmo com os sliders ja de volta ao neutro.
function extrasApplyFilterPreset(key) {
  const preset = EXTRAS_FILTER_PRESETS[key];
  if (!preset) return;
  document.getElementById("extrasBrightness").value = preset.brightness;
  document.getElementById("extrasContrast").value = preset.contrast;
  document.getElementById("extrasSaturate").value = preset.saturate;
  document.getElementById("extrasHue").value = preset.hue;
  document.getElementById("extrasBlur").value = preset.blur;
  document.getElementById("extrasGrayscale").value = preset.grayscale;
  document.getElementById("extrasSepia").value = preset.sepia;
  extrasApplyAdjust();
  extrasSetActiveFilterButton(key);
}

function extrasApplyAdjust() {
  if (extrasAdjustIsNeutral()) return;
  extrasPushUndo();
  // Ajuste so mexe em pixel da foto (brilho/contraste/etc.), o canvas nao muda de
  // tamanho nem de posicao - nao ha motivo pra apagar objetos aqui (Fase 3 da
  // reescrita corrigiu esse apagamento desnecessario, ver plano).
  const canvas = document.getElementById("extrasCanvas");
  const temp = document.createElement("canvas");
  temp.width = canvas.width;
  temp.height = canvas.height;
  const tctx = temp.getContext("2d");
  tctx.filter = extrasAdjustFilterString();
  tctx.drawImage(canvas, 0, 0);
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(temp, 0, 0);
  extrasCancelAdjust();
}

function extrasReset() {
  if (!extrasState.originalImageData) return;
  extrasExitCropMode();
  const canvas = document.getElementById("extrasCanvas");
  const original = extrasState.originalImageData;
  canvas.width = original.width;
  canvas.height = original.height;
  canvas.getContext("2d").putImageData(original, 0, 0);
  extrasState.pristineImageData = new ImageData(new Uint8ClampedArray(original.data), original.width, original.height);
  extrasState.undoStack = [];
  extrasState.redoStack = [];
  extrasResetToolsUI();
}

function extrasClear() {
  const canvas = document.getElementById("extrasCanvas");
  if (!canvas.width || !canvas.height) return;
  extrasExitCropMode();
  extrasPushUndo();
  extrasResetLiveObjects();
  extrasCancelAdjust();
  canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
}

function extrasNewImage() {
  extrasExitCropMode();
  extrasState.originalImageData = null;
  extrasState.pristineImageData = null;
  extrasState.undoStack = [];
  extrasState.redoStack = [];
  if (extrasPreviewObjectUrl) URL.revokeObjectURL(extrasPreviewObjectUrl);
  extrasPreviewObjectUrl = null;
  extrasPendingFile = null;
  extrasRawResultCanvas = null;
  extrasSensitivity = 0;
  extrasShowPanel("upload");
}

function extrasDownload() {
  if (!extrasAdjustIsNeutral()) extrasApplyAdjust();
  const canvas = document.getElementById("extrasCanvas");
  const output = document.createElement("canvas");
  output.width = canvas.width;
  output.height = canvas.height;
  const octx = output.getContext("2d");
  if (extrasState.backgroundImage) {
    const bgImg = document.getElementById("extrasBackgroundImageThumb");
    octx.drawImage(bgImg, 0, 0, output.width, output.height);
  } else if (extrasState.backgroundColor) {
    octx.fillStyle = extrasState.backgroundColor;
    octx.fillRect(0, 0, output.width, output.height);
  }
  octx.drawImage(canvas, 0, 0);
  // Camada de objetos (Fabric) - desenha so o conteudo de verdade (lowerCanvasEl,
  // sempre do mesmo tamanho de pixel que #extrasCanvas gracas a extrasSyncLayers).
  // As alcas/redimensionar ficam num canvas separado (upperCanvasEl, so UI), mas o
  // objeto ATIVO ganha um destaque de selecao desenhado no proprio lowerCanvasEl -
  // precisa desselecionar e re-renderizar antes de capturar, senao esse destaque vaza
  // pro PNG. Restaura a selecao depois, pra nao surpreender o usuario.
  if (extrasFabricCanvas) {
    const activeObject = extrasFabricCanvas.getActiveObject();
    if (activeObject) {
      extrasFabricCanvas.discardActiveObject();
      extrasFabricCanvas.renderAll();
    }
    octx.drawImage(extrasFabricCanvas.lowerCanvasEl, 0, 0, output.width, output.height);
    if (activeObject) {
      extrasFabricCanvas.setActiveObject(activeObject);
      extrasFabricCanvas.requestRenderAll();
    }
  }
  output.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `extras-sem-fundo-${Date.now()}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }, "image/png");
}

function extrasToggleZoomPan() {
  extrasState.zoomPanArmed = !extrasState.zoomPanArmed;
  document.getElementById("extrasZoomPanToggle").classList.toggle("active", extrasState.zoomPanArmed);
  const canvas = document.getElementById("extrasCanvas");
  if (canvas) canvas.style.cursor = extrasState.zoomPanArmed ? "grab" : "default";
}

function extrasHandleAction(action) {
  if (extrasState.cropping && !["crop-apply", "crop-cancel"].includes(action)) extrasSelectTool("erase");
  switch (action) {
    case "retry": extrasShowPanel(extrasPendingFile ? "preview" : "upload"); break;
    case "rotate": extrasRotate(); break;
    case "crop-apply": extrasApplyCrop(); break;
    case "crop-cancel": extrasExitCropMode(); extrasSelectTool("erase"); break;
    case "apply-adjust": extrasApplyAdjust(); break;
    case "adjust-cancel": extrasCancelAdjust(); break;
    case "apply-frame": extrasApplyFrame(); break;
    case "background-image-remove": extrasSetBackground(""); break;
    case "pick-draw-color": extrasStartColorPick("draw"); break;
    case "pick-stroke-color": extrasStartColorPick("stroke"); break;
    case "pick-background-color": extrasStartColorPick("background"); break;
    case "undo": extrasUndo(); break;
    case "redo": extrasRedo(); break;
    case "reset": extrasReset(); break;
    case "clear": extrasClear(); break;
    case "delete-object": extrasDeleteSelectedObject(); break;
    case "new": extrasNewImage(); break;
    case "download": extrasDownload(); break;
    case "zoom-in": extrasSetZoom(extrasState.zoom * 1.25); break;
    case "zoom-out": extrasSetZoom(extrasState.zoom / 1.25); break;
    case "zoom-reset": extrasSetZoom(1); break;
    case "zoom-pan-toggle": extrasToggleZoomPan(); break;
    case "continue-edit": extrasProceedToEditorFromBeforeAfter(); break;
    case "cancel-before-after": extrasCancelBeforeAfter(); break;
    default: break;
  }
}

function extrasResizeCropRect(rectStart, key, dx, dy) {
  let { left, top, width, height } = rectStart;
  const minSize = 24;
  const bounds = extrasCropBounds;
  if (key.includes("w")) {
    const newLeft = extrasClamp(left + dx, bounds.left, left + width - minSize);
    width += left - newLeft;
    left = newLeft;
  }
  if (key.includes("e")) {
    width = extrasClamp(width + dx, minSize, bounds.right - left);
  }
  if (key.includes("n")) {
    const newTop = extrasClamp(top + dy, bounds.top, top + height - minSize);
    height += top - newTop;
    top = newTop;
  }
  if (key.includes("s")) {
    height = extrasClamp(height + dy, minSize, bounds.bottom - top);
  }
  return { left, top, width, height };
}

function extrasInitCropHandlers() {
  const overlay = document.getElementById("extrasCropOverlay");
  if (!overlay) return;
  const handles = overlay.querySelectorAll("[data-extras-crop-handle]");
  let dragMode = null;
  let dragKey = null;
  let dragStart = null;
  let rectStart = null;

  overlay.addEventListener("pointerdown", (event) => {
    if (event.target.closest("[data-extras-crop-handle]") || !extrasCropRect) return;
    dragMode = "move";
    dragStart = { x: event.clientX, y: event.clientY };
    rectStart = { ...extrasCropRect };
    overlay.setPointerCapture(event.pointerId);
  });
  handles.forEach((handle) => {
    handle.addEventListener("pointerdown", (event) => {
      event.stopPropagation();
      if (!extrasCropRect) return;
      dragMode = "resize";
      dragKey = handle.dataset.extrasCropHandle;
      dragStart = { x: event.clientX, y: event.clientY };
      rectStart = { ...extrasCropRect };
      handle.setPointerCapture(event.pointerId);
    });
  });
  window.addEventListener("pointermove", (event) => {
    if (!dragMode || !extrasCropRect || !extrasCropBounds) return;
    const dx = event.clientX - dragStart.x;
    const dy = event.clientY - dragStart.y;
    if (dragMode === "move") {
      extrasCropRect.left = extrasClamp(rectStart.left + dx, extrasCropBounds.left, extrasCropBounds.right - extrasCropRect.width);
      extrasCropRect.top = extrasClamp(rectStart.top + dy, extrasCropBounds.top, extrasCropBounds.bottom - extrasCropRect.height);
    } else if (dragMode === "resize") {
      const next = extrasResizeCropRect(rectStart, dragKey, dx, dy);
      extrasCropRect.left = next.left;
      extrasCropRect.top = next.top;
      extrasCropRect.width = next.width;
      extrasCropRect.height = next.height;
    }
    extrasRenderCropOverlay();
  });
  window.addEventListener("pointerup", () => {
    dragMode = null;
    dragKey = null;
  });
}

// ---- Relatorios ----------------------------------------------------------

let reportPeriod = null;
const REPORT_ROW_WARNING_LIMIT = 500;

function reportColumnStorageKey(typeId) {
  return `gestor-servicos-report-columns-${typeId}-v1`;
}

const REPORT_DEFINITIONS = [
  {
    id: "periodSummary",
    group: "Resumo",
    label: "Resumo do período",
    description: "Visão geral do período escolhido em uma única tabela: quantidade e valor dos serviços A fazer, Feitos e Entregues, serviços de fornecedores, total lançado, pagamentos recebidos (pela data do pagamento), saldo do período e cobranças geradas (pela data de fim da cobrança). Cancelados não entram.",
    searchable: false,
    columns: [
      { key: "metric", label: "Métrica", value: (row) => row.label },
      { key: "count", label: "Quantidade", align: "right", value: (row) => row.count == null ? "—" : String(row.count) },
      { key: "amount", label: "Valor", align: "right", value: (row) => money.format(Number(row.amount || 0)) }
    ],
    getRows(filters) {
      const sm = serviceMetrics(filters.period);
      const fm = financeMetrics(filters.period);
      return [
        { label: "Serviços A fazer", count: sm.pending.length, amount: sm.pending.reduce((sum, item) => sum + Number(item.amount), 0) },
        { label: "Serviços Feitos", count: sm.done.length, amount: sm.done.reduce((sum, item) => sum + Number(item.amount), 0) },
        { label: "Serviços Entregues", count: sm.delivered.length, amount: sm.delivered.reduce((sum, item) => sum + Number(item.amount), 0) },
        { label: "Total de serviços (principais)", count: sm.primaryServices.length, amount: sm.primaryTotal },
        { label: "Serviços de fornecedores", count: sm.supplierEntries.length, amount: sm.supplierTotal },
        { label: "Serviços lançados (produção do período)", count: null, amount: fm.servicesTotal },
        { label: "Pagamentos recebidos", count: null, amount: fm.paymentTotal },
        { label: "Saldo do período", count: null, amount: fm.balance },
        { label: "Cobranças geradas", count: fm.billings.length, amount: fm.billings.reduce((sum, item) => sum + Number(item.amount), 0) }
      ];
    }
  },
  {
    id: "clientSummary",
    group: "Resumo",
    label: "Resumo por cliente",
    description: "Uma linha por cliente com: Saldo anterior (o que ele já devia de cobranças anteriores ao início do período, mesmo que tenha pago depois), Consumo (serviços lançados no período), Pago (pagamentos com data no período) e Saldo em aberto = anterior + consumo − pago. Valor negativo significa crédito a favor do cliente.",
    needsClient: true,
    columns: [
      { key: "client", label: "Cliente", value: (row) => row.client.name },
      { key: "previousBalance", label: "Saldo anterior", align: "right", summable: true, raw: (row) => row.previousBalance, value: (row) => money.format(row.previousBalance) },
      { key: "periodServiceTotal", label: "Consumo período", align: "right", summable: true, raw: (row) => row.periodServiceTotal, value: (row) => money.format(row.periodServiceTotal) },
      { key: "periodPaymentTotal", label: "Pago período", align: "right", summable: true, raw: (row) => row.periodPaymentTotal, value: (row) => money.format(row.periodPaymentTotal) },
      { key: "openBalance", label: "Saldo em aberto", align: "right", summable: true, raw: (row) => row.openBalance, value: (row) => money.format(row.openBalance) }
    ],
    getRows(filters) {
      return state.clients
        .filter((client) => !filters.clientId || client.id === filters.clientId)
        .map((client) => {
          const previousBalance = previousBalanceFor(client.id, filters.period.startDate);
          const periodServiceTotal = state.services
            .filter((item) => item.clientId === client.id && item.status !== "Cancelado"
              && item.date >= filters.period.startDate && item.date <= filters.period.endDate)
            .reduce((sum, item) => sum + Number(item.amount), 0);
          const periodPaymentTotal = state.payments
            .filter((item) => item.clientId === client.id && item.date >= filters.period.startDate && item.date <= filters.period.endDate)
            .reduce((sum, item) => sum + Number(item.amount), 0);
          return { client, previousBalance, periodServiceTotal, periodPaymentTotal, openBalance: previousBalance + periodServiceTotal - periodPaymentTotal };
        })
        .filter((row) => row.previousBalance || row.periodServiceTotal || row.periodPaymentTotal || Math.abs(row.openBalance) > 0.005)
        .filter((row) => matchesSearch(filters.search, row.client.name))
        .sort((a, b) => b.openBalance - a.openBalance);
    }
  },
  {
    id: "clientEntries",
    group: "Clientes",
    label: "Lançamentos de clientes",
    description: "Lista cada serviço lançado para clientes com data dentro do período, incluindo complementares e cancelados (use o filtro de status para separar). Mostra cliente, serviço, placa/referência, solicitante, status, valor, número da cobrança em que entrou e se tem fornecedor vinculado. A busca procura em cliente, serviço, referência e solicitante.",
    needsClient: true,
    statusOptions: [
      { value: "A fazer", label: "A fazer" },
      { value: "Pronto", label: "Feito" },
      { value: "Entregue", label: "Entregue" },
      { value: "Cancelado", label: "Cancelado" }
    ],
    extraFilter: {
      label: "Fornecedor vinculado",
      options: [{ value: "with", label: "Com fornecedor" }, { value: "without", label: "Sem fornecedor" }]
    },
    columns: [
      { key: "date", label: "Data", value: (row) => formatDate(row.date), pdfWidth: 0.8 },
      { key: "client", label: "Cliente", value: (row) => clientById(row.clientId)?.name || "", pdfWidth: 1.4 },
      { key: "service", label: "Serviço", value: (row) => row.description || "", pdfWidth: 1.6 },
      { key: "type", label: "Tipo", value: (row) => row.isSecondary ? "Complementar" : "Principal" },
      { key: "reference", label: "Placa/Referência", value: (row) => row.reference || "—" },
      { key: "requester", label: "Solicitante", value: (row) => row.requestedBy || "—" },
      { key: "status", label: "Status", value: (row) => serviceStatusLabel(row.status) },
      { key: "amount", label: "Valor", align: "right", summable: true, raw: (row) => Number(row.amount), value: (row) => money.format(Number(row.amount)), pdfWidth: 0.8 },
      { key: "billing", label: "Cobrança", value: (row) => { const billing = state.billings.find((item) => item.id === row.billingId); return billing ? billingNumberLabel(billing) : "—"; } },
      { key: "supplierLinked", label: "Fornecedor vinculado", value: (row) => state.supplierEntries.some((item) => item.clientServiceEntryId === row.id) ? "Sim" : "Não" }
    ],
    getRows(filters) {
      return state.services
        .filter((item) => inPeriod(item.date, filters.period))
        .filter((item) => !filters.clientId || item.clientId === filters.clientId)
        .filter((item) => !filters.status || item.status === filters.status)
        .filter((item) => {
          if (filters.extra === "with") return state.supplierEntries.some((entry) => entry.clientServiceEntryId === item.id);
          if (filters.extra === "without") return !state.supplierEntries.some((entry) => entry.clientServiceEntryId === item.id);
          return true;
        })
        .filter((item) => matchesSearch(filters.search, clientById(item.clientId)?.name, item.description, item.reference, item.requestedBy))
        .sort((a, b) => a.date.localeCompare(b.date) || String(a.createdAt || "").localeCompare(String(b.createdAt || "")));
    }
  },
  {
    id: "payments",
    group: "Pagamentos",
    label: "Pagamentos",
    description: "Lista cada pagamento recebido com data dentro do período, mostrando valor, forma, observação e a situação: crédito disponível, adiantamento ainda sem cobrança, vinculado a uma cobrança em aberto ou quitação. O total soma tudo o que entrou no caixa no período.",
    needsClient: true,
    statusOptions: [
      { value: "credit", label: "Crédito disponível" },
      { value: "loose", label: "Adiantamento sem cobrança" },
      { value: "linked-open", label: "Vinculado (cobrança em aberto)" },
      { value: "linked-paid", label: "Vinculado (quitação)" }
    ],
    columns: [
      { key: "date", label: "Data", value: (row) => formatDate(row.date), pdfWidth: 0.8 },
      { key: "client", label: "Cliente", value: (row) => clientById(row.clientId)?.name || "", pdfWidth: 1.6 },
      { key: "amount", label: "Valor", align: "right", summable: true, raw: (row) => Number(row.amount), value: (row) => money.format(Number(row.amount)), pdfWidth: 0.8 },
      { key: "method", label: "Forma", value: (row) => row.method || "—" },
      { key: "situation", label: "Situação", value: (row) => paymentAllocationLabel(row), pdfWidth: 1.6 },
      { key: "billing", label: "Cobrança", value: (row) => { const billing = state.billings.find((item) => item.id === row.billingId); return billing ? billingNumberLabel(billing) : "—"; } },
      { key: "note", label: "Observação", value: (row) => row.note || "—", pdfWidth: 1.6 }
    ],
    getRows(filters) {
      return state.payments
        .filter((item) => inPeriod(item.date, filters.period))
        .filter((item) => !filters.clientId || item.clientId === filters.clientId)
        .filter((item) => !filters.status || paymentAllocationState(item) === filters.status)
        .filter((item) => matchesSearch(filters.search, clientById(item.clientId)?.name, item.method, item.note))
        .sort((a, b) => a.date.localeCompare(b.date) || String(a.createdAt || "").localeCompare(String(b.createdAt || "")));
    }
  },
  {
    id: "billings",
    group: "Financeiro",
    label: "Cobranças",
    description: "Lista as cobranças cuja data de fim cai dentro do período, com número, período coberto, valor, saldo anterior incluído, quanto já foi pago, saldo em aberto, status atual e se está atrasada (passou do fim do período e ainda tem saldo). Use \"Só atrasadas\" para ver apenas as vencidas.",
    needsClient: true,
    statusOptions: [
      { value: "Aberta", label: "Aberta" },
      { value: "Parcial", label: "Parcial" },
      { value: "Paga", label: "Quitada" },
      { value: "Cancelada", label: "Cancelada" },
      { value: "Consolidada", label: "Consolidada" }
    ],
    extraFilter: { label: "Atraso", options: [{ value: "overdue", label: "Só atrasadas" }] },
    columns: [
      { key: "number", label: "Número", value: (row) => billingNumberLabel(row) },
      { key: "client", label: "Cliente", value: (row) => clientById(row.clientId)?.name || "", pdfWidth: 1.4 },
      { key: "period", label: "Período", value: (row) => periodLabel({ startDate: row.startDate, endDate: row.endDate }), pdfWidth: 1.4 },
      { key: "amount", label: "Valor", align: "right", summable: true, raw: (row) => Number(row.amount), value: (row) => money.format(Number(row.amount)) },
      { key: "previousBalance", label: "Saldo anterior", align: "right", summable: true, raw: (row) => Number(row.previousBalance || 0), value: (row) => money.format(Number(row.previousBalance || 0)) },
      { key: "paid", label: "Pago", align: "right", summable: true, raw: (row) => billingPaidAmount(row), value: (row) => money.format(billingPaidAmount(row)) },
      { key: "open", label: "Saldo em aberto", align: "right", summable: true, raw: (row) => billingOpenAmount(row), value: (row) => money.format(billingOpenAmount(row)) },
      { key: "status", label: "Status", value: (row) => billingStatusLabel(row) },
      { key: "overdue", label: "Atrasada", value: (row) => isBillingOverdue(row) ? "Sim" : "Não" }
    ],
    getRows(filters) {
      return state.billings
        .filter((item) => inPeriod(item.endDate, filters.period))
        .filter((item) => !filters.clientId || item.clientId === filters.clientId)
        .filter((item) => !filters.status || billingCurrentStatus(item) === filters.status)
        .filter((item) => filters.extra !== "overdue" || isBillingOverdue(item))
        .filter((item) => matchesSearch(filters.search, clientById(item.clientId)?.name))
        .sort((a, b) => a.endDate.localeCompare(b.endDate));
    }
  },
  {
    id: "supplierEntries",
    group: "Fornecedores",
    label: "Lançamentos de fornecedores",
    description: "Lista cada serviço lançado para fornecedores com data dentro do período, com fornecedor, cliente (quando veio de um lançamento de cliente), serviço, referência, status, origem (Cliente, Direto ou lançado pelo próprio Fornecedor no portal), custo e se já entrou numa conta a pagar.",
    needsSupplier: true,
    needsClient: true,
    statusOptions: [
      { value: "A fazer", label: "A fazer" },
      { value: "Feito", label: "Feito" },
      { value: "Entregue", label: "Entregue" },
      { value: "Cancelado", label: "Cancelado" }
    ],
    extraFilter: {
      label: "Origem",
      options: [{ value: "Cliente", label: "Cliente" }, { value: "Direto", label: "Direto" }, { value: "Fornecedor", label: "Fornecedor" }]
    },
    columns: [
      { key: "date", label: "Data", value: (row) => formatDate(row.date), pdfWidth: 0.8 },
      { key: "supplier", label: "Fornecedor", value: (row) => state.suppliers.find((item) => item.id === row.supplierId)?.name || "", pdfWidth: 1.3 },
      { key: "client", label: "Cliente", value: (row) => row.clientId ? (clientById(row.clientId)?.name || "") : "—", pdfWidth: 1.3 },
      { key: "service", label: "Serviço", value: (row) => row.description || "", pdfWidth: 1.4 },
      { key: "reference", label: "Placa/Referência", value: (row) => row.reference || "—" },
      { key: "status", label: "Status", value: (row) => row.status },
      { key: "source", label: "Origem", value: (row) => row.source || "—" },
      { key: "amount", label: "Valor", align: "right", summable: true, raw: (row) => Number(row.amount), value: (row) => money.format(Number(row.amount)), pdfWidth: 0.8 },
      { key: "payable", label: "Conta a pagar", value: (row) => row.payableId ? "Vinculada" : "—" }
    ],
    getRows(filters) {
      return state.supplierEntries
        .filter((item) => inPeriod(item.date, filters.period))
        .filter((item) => !filters.supplierId || item.supplierId === filters.supplierId)
        .filter((item) => !filters.clientId || item.clientId === filters.clientId)
        .filter((item) => !filters.status || item.status === filters.status)
        .filter((item) => !filters.extra || item.source === filters.extra)
        .filter((item) => matchesSearch(filters.search, state.suppliers.find((supplier) => supplier.id === item.supplierId)?.name, clientById(item.clientId)?.name, item.description, item.reference))
        .sort((a, b) => a.date.localeCompare(b.date) || String(a.createdAt || "").localeCompare(String(b.createdAt || "")));
    }
  },
  {
    id: "supplierPayables",
    group: "Fornecedores",
    label: "Contas a pagar",
    description: "Lista as contas a pagar de fornecedores cuja data de fim cai dentro do período, com valor, quanto já foi pago, saldo em aberto e status (Aberta, Parcial, Quitada ou Cancelada).",
    needsSupplier: true,
    searchable: false,
    statusOptions: [
      { value: "Aberta", label: "Aberta" },
      { value: "Parcial", label: "Parcial" },
      { value: "Paga", label: "Quitada" },
      { value: "Cancelada", label: "Cancelada" }
    ],
    columns: [
      { key: "supplier", label: "Fornecedor", value: (row) => state.suppliers.find((item) => item.id === row.supplierId)?.name || "", pdfWidth: 1.4 },
      { key: "period", label: "Período", value: (row) => periodLabel({ startDate: row.startDate, endDate: row.endDate }), pdfWidth: 1.4 },
      { key: "amount", label: "Valor", align: "right", summable: true, raw: (row) => Number(row.amount), value: (row) => money.format(Number(row.amount)) },
      { key: "paid", label: "Pago", align: "right", summable: true, raw: (row) => window.supplierModule.payablePaid(row), value: (row) => money.format(window.supplierModule.payablePaid(row)) },
      { key: "open", label: "Saldo em aberto", align: "right", summable: true, raw: (row) => window.supplierModule.payableOpen(row), value: (row) => money.format(window.supplierModule.payableOpen(row)) },
      { key: "status", label: "Status", value: (row) => window.supplierModule.payableStatus(row) }
    ],
    getRows(filters) {
      return state.supplierPayables
        .filter((item) => inPeriod(item.endDate, filters.period))
        .filter((item) => !filters.supplierId || item.supplierId === filters.supplierId)
        .filter((item) => !filters.status || window.supplierModule.payableStatus(item) === filters.status)
        .sort((a, b) => a.endDate.localeCompare(b.endDate));
    }
  },
  {
    id: "serviceRanking",
    group: "Resumo",
    label: "Ranking de serviços mais vendidos",
    description: "Agrupa todos os serviços de clientes lançados no período (sem cancelados) pelo nome do serviço e ordena do mais vendido para o menos vendido, com quantidade, participação percentual no volume e valor total.",
    columns: [
      { key: "position", label: "#", value: (row) => String(row.position) },
      { key: "service", label: "Serviço", value: (row) => row.service, pdfWidth: 1.8 },
      { key: "count", label: "Quantidade", align: "right", value: (row) => String(row.count) },
      { key: "share", label: "% do volume", align: "right", value: (row) => `${row.share.toFixed(1)}%` },
      { key: "total", label: "Valor total", align: "right", summable: true, raw: (row) => row.total, value: (row) => money.format(row.total) }
    ],
    getRows(filters) {
      const grouped = new Map();
      state.services
        .filter((item) => inPeriod(item.date, filters.period))
        .filter((item) => item.status !== "Cancelado")
        .filter((item) => matchesSearch(filters.search, item.description))
        .forEach((item) => {
          const key = item.description || "Sem descrição";
          const entry = grouped.get(key) || { service: key, count: 0, total: 0 };
          entry.count += 1;
          entry.total += Number(item.amount);
          grouped.set(key, entry);
        });
      const rows = [...grouped.values()].sort((a, b) => b.count - a.count || b.total - a.total);
      const totalCount = rows.reduce((sum, row) => sum + row.count, 0) || 1;
      return rows.map((row, index) => ({ ...row, position: index + 1, share: (row.count / totalCount) * 100 }));
    }
  },
  {
    id: "clientServiceBreakdown",
    group: "Clientes",
    label: "Detalhamento por serviço (cliente)",
    description: "Agrupa os serviços lançados no período (sem cancelados) pelo nome do serviço, mostrando quantidade, valor total e valor médio de cada um. Escolha um cliente para ver o que ele mais consome; sem cliente, soma todos. Ordenado pelo maior valor.",
    needsClient: true,
    columns: [
      { key: "service", label: "Serviço", value: (row) => row.service, pdfWidth: 2 },
      { key: "count", label: "Quantidade", align: "right", value: (row) => String(row.count) },
      { key: "total", label: "Valor total", align: "right", summable: true, raw: (row) => row.total, value: (row) => money.format(row.total) },
      { key: "average", label: "Valor médio", align: "right", value: (row) => money.format(row.count ? row.total / row.count : 0) }
    ],
    getRows(filters) {
      const grouped = new Map();
      state.services
        .filter((item) => inPeriod(item.date, filters.period))
        .filter((item) => item.status !== "Cancelado")
        .filter((item) => !filters.clientId || item.clientId === filters.clientId)
        .filter((item) => matchesSearch(filters.search, item.description))
        .forEach((item) => {
          const key = item.description || "Sem descrição";
          const entry = grouped.get(key) || { service: key, count: 0, total: 0 };
          entry.count += 1;
          entry.total += Number(item.amount);
          grouped.set(key, entry);
        });
      return [...grouped.values()].sort((a, b) => b.total - a.total);
    }
  },
  {
    id: "supplierServiceBreakdown",
    group: "Fornecedores",
    label: "Detalhamento por serviço (fornecedor)",
    description: "Agrupa os serviços de fornecedores lançados no período (sem cancelados) pelo nome do serviço, com quantidade, custo total e custo médio. Pode filtrar por fornecedor e/ou cliente. Ordenado pelo maior custo.",
    needsSupplier: true,
    needsClient: true,
    columns: [
      { key: "service", label: "Serviço", value: (row) => row.service, pdfWidth: 2 },
      { key: "count", label: "Quantidade", align: "right", value: (row) => String(row.count) },
      { key: "total", label: "Custo total", align: "right", summable: true, raw: (row) => row.total, value: (row) => money.format(row.total) },
      { key: "average", label: "Custo médio", align: "right", value: (row) => money.format(row.count ? row.total / row.count : 0) }
    ],
    getRows(filters) {
      const grouped = new Map();
      state.supplierEntries
        .filter((item) => inPeriod(item.date, filters.period))
        .filter((item) => item.status !== "Cancelado")
        .filter((item) => !filters.supplierId || item.supplierId === filters.supplierId)
        .filter((item) => !filters.clientId || item.clientId === filters.clientId)
        .filter((item) => matchesSearch(filters.search, item.description))
        .forEach((item) => {
          const key = item.description || "Sem descrição";
          const entry = grouped.get(key) || { service: key, count: 0, total: 0 };
          entry.count += 1;
          entry.total += Number(item.amount);
          grouped.set(key, entry);
        });
      return [...grouped.values()].sort((a, b) => b.total - a.total);
    }
  },
  {
    id: "serviceMargin",
    group: "Financeiro",
    label: "Margem por serviço (cliente x fornecedor)",
    description: "Para cada serviço de cliente lançado no período (sem cancelados), compara o valor cobrado do cliente com o custo dos lançamentos de fornecedor vinculados a ele. Margem = cobrado − pago ao fornecedor. Serviços sem fornecedor vinculado aparecem com custo zero.",
    needsClient: true,
    columns: [
      { key: "service", label: "Serviço", value: (row) => row.service, pdfWidth: 1.8 },
      { key: "count", label: "Quantidade", align: "right", value: (row) => String(row.count) },
      { key: "revenue", label: "Cobrado do cliente", align: "right", summable: true, raw: (row) => row.revenue, value: (row) => money.format(row.revenue) },
      { key: "cost", label: "Pago ao fornecedor", align: "right", summable: true, raw: (row) => row.cost, value: (row) => money.format(row.cost) },
      { key: "margin", label: "Margem", align: "right", summable: true, raw: (row) => row.margin, value: (row) => money.format(row.margin) }
    ],
    getRows(filters) {
      const grouped = new Map();
      state.services
        .filter((item) => inPeriod(item.date, filters.period))
        .filter((item) => item.status !== "Cancelado")
        .filter((item) => !filters.clientId || item.clientId === filters.clientId)
        .filter((item) => matchesSearch(filters.search, item.description))
        .forEach((item) => {
          const key = item.description || "Sem descrição";
          const linkedCost = state.supplierEntries
            .filter((entry) => entry.clientServiceEntryId === item.id && entry.status !== "Cancelado")
            .reduce((sum, entry) => sum + Number(entry.amount), 0);
          const row = grouped.get(key) || { service: key, count: 0, revenue: 0, cost: 0 };
          row.count += 1;
          row.revenue += Number(item.amount);
          row.cost += linkedCost;
          grouped.set(key, row);
        });
      return [...grouped.values()]
        .map((row) => ({ ...row, margin: row.revenue - row.cost }))
        .sort((a, b) => b.margin - a.margin);
    }
  },
  {
    id: "clientStatement",
    group: "Clientes",
    label: "Extrato do cliente",
    description: "Escolha um cliente para ver tudo dele em ordem de data: começa pelo saldo anterior ao período (cobranças antigas ainda devidas), depois cada serviço lançado (débito) e cada pagamento recebido (crédito), com o saldo acumulado linha a linha. O saldo da última linha é o mesmo do Resumo por cliente. Cancelados não entram. Sem cliente escolhido, o relatório fica vazio.",
    needsClient: true,
    columns: [
      { key: "date", label: "Data", value: (row) => row.date ? formatDate(row.date) : "—", pdfWidth: 0.8 },
      { key: "kind", label: "Tipo", value: (row) => row.kind, pdfWidth: 0.9 },
      { key: "description", label: "Descrição", value: (row) => row.description, pdfWidth: 1.8 },
      { key: "reference", label: "Placa/Referência", value: (row) => row.reference || "—" },
      { key: "debit", label: "Débito", align: "right", summable: true, raw: (row) => row.debit, value: (row) => row.debit ? money.format(row.debit) : "—" },
      { key: "credit", label: "Crédito", align: "right", summable: true, raw: (row) => row.credit, value: (row) => row.credit ? money.format(row.credit) : "—" },
      { key: "balance", label: "Saldo", align: "right", value: (row) => money.format(row.balance) }
    ],
    getRows(filters) {
      if (!filters.clientId) return [];
      const start = filters.period.startDate;
      const previous = previousBalanceFor(filters.clientId, start);
      const movements = [
        ...state.services
          .filter((item) => item.clientId === filters.clientId && item.status !== "Cancelado" && inPeriod(item.date, filters.period))
          .map((item) => ({ date: item.date, createdAt: item.createdAt, order: 0, kind: item.isSecondary ? "Complementar" : "Serviço", description: item.description || "Serviço", reference: item.reference, debit: Number(item.amount), credit: 0 })),
        ...state.payments
          .filter((item) => item.clientId === filters.clientId && inPeriod(item.date, filters.period))
          .map((item) => ({ date: item.date, createdAt: item.createdAt, order: 1, kind: "Pagamento", description: [item.method, item.note].filter(Boolean).join(" · ") || "Pagamento", reference: "", debit: 0, credit: Number(item.amount) }))
      ]
        .filter((row) => matchesSearch(filters.search, row.description, row.reference))
        .sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order || String(a.createdAt || "").localeCompare(String(b.createdAt || "")));
      let balance = previous;
      const rows = [{ date: "", kind: "Saldo anterior", description: `Saldo antes de ${formatDate(start)}`, reference: "", debit: 0, credit: 0, balance }];
      movements.forEach((row) => {
        balance += row.debit - row.credit;
        rows.push({ ...row, balance });
      });
      return rows;
    }
  },
  {
    id: "clientRanking",
    group: "Clientes",
    label: "Ranking de clientes",
    description: "Ordena os clientes pelo valor consumido no período (serviços lançados, sem cancelados): quantidade de serviços principais, valor total (incluindo complementares), ticket médio por serviço principal e participação percentual no faturamento do período.",
    columns: [
      { key: "position", label: "#", value: (row) => String(row.position) },
      { key: "client", label: "Cliente", value: (row) => row.client.name, pdfWidth: 1.8 },
      { key: "count", label: "Serviços", align: "right", summable: true, raw: (row) => row.count, value: (row) => String(row.count) },
      { key: "total", label: "Valor total", align: "right", summable: true, raw: (row) => row.total, value: (row) => money.format(row.total) },
      { key: "average", label: "Ticket médio", align: "right", value: (row) => money.format(row.count ? row.total / row.count : 0) },
      { key: "share", label: "% do total", align: "right", value: (row) => `${row.share.toFixed(1)}%` }
    ],
    getRows(filters) {
      const rows = state.clients
        .filter((client) => matchesSearch(filters.search, client.name))
        .map((client) => {
          const services = state.services.filter((item) => item.clientId === client.id && item.status !== "Cancelado" && inPeriod(item.date, filters.period));
          return {
            client,
            count: services.filter((item) => !item.isSecondary).length,
            total: services.reduce((sum, item) => sum + Number(item.amount), 0)
          };
        })
        .filter((row) => row.count || row.total)
        .sort((a, b) => b.total - a.total || b.count - a.count);
      const grandTotal = rows.reduce((sum, row) => sum + row.total, 0) || 1;
      return rows.map((row, index) => ({ ...row, position: index + 1, share: (row.total / grandTotal) * 100 }));
    }
  },
  {
    id: "clientDebtors",
    group: "Clientes",
    label: "Clientes devedores",
    description: "Fotografia de HOJE (o período escolhido não muda o resultado): só os clientes com saldo a pagar, usando o mesmo cálculo do card de Cadastro (cobranças em aberto + consumo da semana ainda não cobrado − créditos). Mostra a cobrança em aberto mais antiga, há quantos dias ela venceu e a data do último pagamento. Ordenado do maior devedor para o menor.",
    columns: [
      { key: "client", label: "Cliente", value: (row) => row.client.name, pdfWidth: 1.6 },
      { key: "balance", label: "Saldo devido", align: "right", summable: true, raw: (row) => row.balance, value: (row) => money.format(row.balance) },
      { key: "openBillings", label: "Cobranças em aberto", align: "right", value: (row) => String(row.openBillings.length) },
      { key: "oldest", label: "Mais antiga", value: (row) => row.oldest ? `${billingNumberLabel(row.oldest)} · ${periodLabel({ startDate: row.oldest.startDate, endDate: row.oldest.endDate })}` : "—", pdfWidth: 1.6 },
      { key: "daysLate", label: "Dias de atraso", align: "right", value: (row) => row.daysLate > 0 ? String(row.daysLate) : "—" },
      { key: "lastPayment", label: "Último pagamento", value: (row) => row.lastPayment ? formatDate(row.lastPayment) : "Nunca" }
    ],
    getRows(filters) {
      return state.clients
        .filter((client) => matchesSearch(filters.search, client.name))
        .map((client) => {
          const openBillings = state.billings
            .filter((billing) => billing.clientId === client.id)
            .filter((billing) => {
              const status = billingCurrentStatus(billing);
              return status !== "Cancelada" && status !== "Consolidada" && billingOpenAmount(billing) > 0.005;
            })
            .sort((a, b) => a.endDate.localeCompare(b.endDate));
          const oldest = openBillings[0] || null;
          const lastPayment = state.payments
            .filter((item) => item.clientId === client.id)
            .map((item) => item.date)
            .sort()
            .pop() || "";
          return { client, balance: clientCurrentBalance(client.id), openBillings, oldest, daysLate: oldest ? daysPastBillingPeriod(oldest) : 0, lastPayment };
        })
        .filter((row) => row.balance > 0.005)
        .sort((a, b) => b.balance - a.balance);
    }
  },
  {
    id: "clientInactive",
    group: "Clientes",
    label: "Clientes inativos",
    description: "Clientes cadastrados que não tiveram nenhum serviço lançado (sem contar cancelados) dentro do período escolhido, com a data do último serviço de todo o histórico e há quantos dias foi. Clientes que nunca lançaram nada aparecem como \"Nunca\". Ordenado pelo mais tempo parado.",
    columns: [
      { key: "client", label: "Cliente", value: (row) => row.client.name, pdfWidth: 1.8 },
      { key: "phone", label: "Telefone", value: (row) => row.client.phone || row.client.whatsapp || "—" },
      { key: "lastService", label: "Último serviço", value: (row) => row.lastService ? formatDate(row.lastService) : "Nunca" },
      { key: "days", label: "Dias sem lançar", align: "right", value: (row) => row.lastService ? String(row.days) : "—" }
    ],
    getRows(filters) {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      return state.clients
        .filter((client) => matchesSearch(filters.search, client.name))
        .map((client) => {
          const services = state.services.filter((item) => item.clientId === client.id && item.status !== "Cancelado");
          const activeInPeriod = services.some((item) => inPeriod(item.date, filters.period));
          const lastService = services.map((item) => item.date).sort().pop() || "";
          const days = lastService ? Math.floor((today.getTime() - new Date(`${lastService}T00:00:00`).getTime()) / 86400000) : Infinity;
          return { client, activeInPeriod, lastService, days };
        })
        .filter((row) => !row.activeInPeriod)
        .sort((a, b) => b.days - a.days || a.client.name.localeCompare(b.client.name));
    }
  },
  {
    id: "paymentsByMethod",
    group: "Pagamentos",
    label: "Recebido por forma de pagamento",
    description: "Soma os pagamentos com data dentro do período agrupados pela forma de pagamento (PIX, Dinheiro, Cartão, Mercado Pago etc.), com a quantidade, o total e a participação percentual de cada forma. Pagamentos sem forma informada aparecem como \"Não informada\". Créditos gerados automaticamente pelo sistema (sobra de pagamento) não entram, para não contar o mesmo dinheiro duas vezes.",
    needsClient: true,
    columns: [
      { key: "method", label: "Forma", value: (row) => row.method, pdfWidth: 1.6 },
      { key: "count", label: "Quantidade", align: "right", summable: true, raw: (row) => row.count, value: (row) => String(row.count) },
      { key: "total", label: "Total recebido", align: "right", summable: true, raw: (row) => row.total, value: (row) => money.format(row.total) },
      { key: "share", label: "% do total", align: "right", value: (row) => `${row.share.toFixed(1)}%` }
    ],
    getRows(filters) {
      const grouped = new Map();
      state.payments
        .filter((item) => inPeriod(item.date, filters.period) && !paymentIsCredit(item))
        .filter((item) => !filters.clientId || item.clientId === filters.clientId)
        .forEach((item) => {
          const key = String(item.method || "").trim() || "Não informada";
          const entry = grouped.get(key) || { method: key, count: 0, total: 0 };
          entry.count += 1;
          entry.total += Number(item.amount);
          grouped.set(key, entry);
        });
      const rows = [...grouped.values()].filter((row) => matchesSearch(filters.search, row.method)).sort((a, b) => b.total - a.total);
      const grandTotal = rows.reduce((sum, row) => sum + row.total, 0) || 1;
      return rows.map((row) => ({ ...row, share: (row.total / grandTotal) * 100 }));
    }
  },
  {
    id: "paymentsByDay",
    group: "Pagamentos",
    label: "Recebido por dia",
    description: "Fluxo de caixa do período: uma linha para cada dia (inclusive os dias sem nenhum recebimento, com zero), com a quantidade de pagamentos e o total recebido no dia, mais o acumulado desde o início do período. Créditos gerados automaticamente pelo sistema não entram.",
    needsClient: true,
    searchable: false,
    columns: [
      { key: "date", label: "Data", value: (row) => formatDate(row.date) },
      { key: "weekday", label: "Dia da semana", value: (row) => row.weekday },
      { key: "count", label: "Pagamentos", align: "right", summable: true, raw: (row) => row.count, value: (row) => String(row.count) },
      { key: "total", label: "Recebido", align: "right", summable: true, raw: (row) => row.total, value: (row) => money.format(row.total) },
      { key: "accumulated", label: "Acumulado", align: "right", value: (row) => money.format(row.accumulated) }
    ],
    getRows(filters) {
      const { startDate, endDate } = filters.period;
      if (!startDate || !endDate || startDate > endDate) return [];
      const payments = state.payments
        .filter((item) => inPeriod(item.date, filters.period) && !paymentIsCredit(item))
        .filter((item) => !filters.clientId || item.clientId === filters.clientId);
      const rows = [];
      let accumulated = 0;
      const cursor = new Date(`${startDate}T12:00:00`);
      for (let guard = 0; guard < 400; guard += 1) {
        const date = localDateKey(cursor);
        if (date > endDate) break;
        const dayPayments = payments.filter((item) => item.date === date);
        const total = dayPayments.reduce((sum, item) => sum + Number(item.amount), 0);
        accumulated += total;
        rows.push({ date, weekday: cursor.toLocaleDateString("pt-BR", { weekday: "long" }), count: dayPayments.length, total, accumulated });
        cursor.setDate(cursor.getDate() + 1);
      }
      return rows;
    }
  },
  {
    id: "paymentsByClient",
    group: "Pagamentos",
    label: "Recebido por cliente",
    description: "Total que cada cliente pagou com data dentro do período, com a quantidade de pagamentos, a data do último pagamento no período e a participação percentual no total recebido. Créditos gerados automaticamente pelo sistema não entram. Ordenado de quem mais pagou para quem menos pagou.",
    columns: [
      { key: "client", label: "Cliente", value: (row) => row.client.name, pdfWidth: 1.8 },
      { key: "count", label: "Pagamentos", align: "right", summable: true, raw: (row) => row.count, value: (row) => String(row.count) },
      { key: "total", label: "Total pago", align: "right", summable: true, raw: (row) => row.total, value: (row) => money.format(row.total) },
      { key: "lastPayment", label: "Último pagamento", value: (row) => formatDate(row.lastPayment) },
      { key: "share", label: "% do total", align: "right", value: (row) => `${row.share.toFixed(1)}%` }
    ],
    getRows(filters) {
      const rows = state.clients
        .filter((client) => matchesSearch(filters.search, client.name))
        .map((client) => {
          const payments = state.payments.filter((item) => item.clientId === client.id && inPeriod(item.date, filters.period) && !paymentIsCredit(item));
          return {
            client,
            count: payments.length,
            total: payments.reduce((sum, item) => sum + Number(item.amount), 0),
            lastPayment: payments.map((item) => item.date).sort().pop() || ""
          };
        })
        .filter((row) => row.count)
        .sort((a, b) => b.total - a.total);
      const grandTotal = rows.reduce((sum, row) => sum + row.total, 0) || 1;
      return rows.map((row) => ({ ...row, share: (row.total / grandTotal) * 100 }));
    }
  },
  {
    id: "openCredits",
    group: "Pagamentos",
    label: "Créditos em aberto",
    description: "Fotografia de HOJE (o período escolhido não muda o resultado): pagamentos que ainda não foram abatidos em nenhuma cobrança — créditos de sobra de pagamento e adiantamentos feitos antes de gerar a cobrança. Uma linha por pagamento, mostrando o cliente, a data, o tipo e o valor disponível para abater na próxima cobrança.",
    needsClient: true,
    columns: [
      { key: "client", label: "Cliente", value: (row) => clientById(row.clientId)?.name || "", pdfWidth: 1.6 },
      { key: "date", label: "Data", value: (row) => formatDate(row.date) },
      { key: "kind", label: "Tipo", value: (row) => paymentIsCredit(row) ? "Crédito de pagamento" : "Adiantamento sem cobrança", pdfWidth: 1.4 },
      { key: "method", label: "Forma", value: (row) => row.method || "—" },
      { key: "amount", label: "Valor disponível", align: "right", summable: true, raw: (row) => Number(row.amount), value: (row) => money.format(Number(row.amount)) },
      { key: "note", label: "Observação", value: (row) => row.note || "—", pdfWidth: 1.4 }
    ],
    getRows(filters) {
      return state.clients
        .filter((client) => !filters.clientId || client.id === filters.clientId)
        .flatMap((client) => availableAdvancePayments(client.id))
        .filter((item) => matchesSearch(filters.search, clientById(item.clientId)?.name, item.method, item.note))
        .sort((a, b) => (clientById(a.clientId)?.name || "").localeCompare(clientById(b.clientId)?.name || "") || a.date.localeCompare(b.date));
    }
  }
];


window.REPORT_DEFINITIONS = REPORT_DEFINITIONS;
window.REPORT_ROW_WARNING_LIMIT = REPORT_ROW_WARNING_LIMIT;

function activeReportDefinition() {
  const typeId = document.getElementById("reportTypeSelect")?.value;
  return REPORT_DEFINITIONS.find((def) => def.id === typeId) || null;
}

function reportFilterVisible(def, key) {
  if (key === "start" || key === "end") return true;
  if (key === "client") return Boolean(def.needsClient);
  if (key === "supplier") return Boolean(def.needsSupplier);
  if (key === "status") return Boolean(def.statusOptions?.length);
  if (key === "extra") return Boolean(def.extraFilter);
  if (key === "search") return def.searchable !== false;
  return true;
}

function loadReportColumns(typeId, def) {
  const allKeys = new Set(def.columns.map((column) => column.key));
  const raw = localStorage.getItem(reportColumnStorageKey(typeId));
  if (!raw) return allKeys;
  try {
    const saved = JSON.parse(raw).filter((key) => allKeys.has(key));
    return new Set(saved.length ? saved : allKeys);
  } catch {
    return allKeys;
  }
}

function saveReportColumns(typeId) {
  const checked = [...document.querySelectorAll('#reportColumnOptions input[name="reportColumn"]:checked')].map((input) => input.value);
  localStorage.setItem(reportColumnStorageKey(typeId), JSON.stringify(checked));
}

function currentReportColumns(def) {
  const checked = new Set([...document.querySelectorAll('#reportColumnOptions input[name="reportColumn"]:checked')].map((input) => input.value));
  return def.columns.filter((column) => checked.has(column.key));
}

function renderReportColumnOptions(def) {
  const enabled = loadReportColumns(def.id, def);
  document.getElementById("reportColumnOptions").innerHTML = def.columns.map((column) => `
    <label class="checkbox-label">
      <input type="checkbox" name="reportColumn" value="${column.key}" ${enabled.has(column.key) ? "checked" : ""}>
      ${escapeHtml(column.label)}
    </label>`).join("");
}

function syncReportPeriodControls() {
  reportPeriod ||= currentOperationalWeek();
  document.getElementById("reportStartFilter").value = reportPeriod.startDate;
  document.getElementById("reportEndFilter").value = reportPeriod.endDate;
  document.getElementById("reportPeriodLabel").textContent = periodLabel(reportPeriod);
  const week = currentOperationalWeek();
  const month = monthPeriod();
  document.querySelectorAll("[data-report-period]").forEach((button) => {
    const matches = button.dataset.reportPeriod === "month"
      ? reportPeriod.startDate === month.startDate && reportPeriod.endDate === month.endDate
      : reportPeriod.startDate === week.startDate && reportPeriod.endDate === week.endDate;
    button.classList.toggle("active", matches);
  });
}

function renderReportTypeUI() {
  const def = activeReportDefinition();
  if (!def) return;
  document.querySelectorAll("[data-report-filter]").forEach((element) => {
    element.classList.toggle("hidden", !reportFilterVisible(def, element.dataset.reportFilter));
  });
  document.getElementById("reportClientFilterSearch").value = "";
  document.getElementById("reportClientFilter").value = "";
  document.getElementById("reportSupplierFilterSearch").value = "";
  document.getElementById("reportSupplierFilter").value = "";
  document.getElementById("reportSearch").value = "";
  document.getElementById("reportStatusFilter").innerHTML = `<option value="">Todos os status</option>`
    + (def.statusOptions || []).map((option) => `<option value="${escapeHtml(option.value)}">${escapeHtml(option.label)}</option>`).join("");
  document.getElementById("reportExtraFilterLabel").textContent = def.extraFilter?.label || "";
  document.getElementById("reportExtraFilter").innerHTML = `<option value="">Todos</option>`
    + (def.extraFilter?.options || []).map((option) => `<option value="${escapeHtml(option.value)}">${escapeHtml(option.label)}</option>`).join("");
  renderReportColumnOptions(def);
  document.getElementById("reportResults").innerHTML = "";
  document.getElementById("reportResultsCount").textContent = "";
  document.getElementById("reportRowLimitWarning").classList.add("hidden");
}

function reportFiltersFromDom() {
  return {
    period: reportPeriod || currentOperationalWeek(),
    clientId: document.getElementById("reportClientFilter").value,
    supplierId: document.getElementById("reportSupplierFilter").value,
    status: document.getElementById("reportStatusFilter").value,
    extra: document.getElementById("reportExtraFilter").value,
    search: document.getElementById("reportSearch").value.trim()
  };
}

function renderReportResults() {
  const def = activeReportDefinition();
  if (!def) return;
  const filters = reportFiltersFromDom();
  const resultsContainer = document.getElementById("reportResults");
  const countLabel = document.getElementById("reportResultsCount");
  let rows;
  try {
    rows = def.getRows(filters) || [];
  } catch (error) {
    console.error("Falha ao gerar relatório:", error);
    resultsContainer.innerHTML = emptyMarkup();
    countLabel.textContent = "Não foi possível gerar este relatório com os filtros atuais.";
    return;
  }
  const columns = currentReportColumns(def);
  countLabel.textContent = rows.length ? `${rows.length} registro(s) encontrado(s)` : "Nenhum registro encontrado";
  document.getElementById("reportRowLimitWarning").classList.toggle("hidden", rows.length <= REPORT_ROW_WARNING_LIMIT);
  if (!rows.length || !columns.length) {
    resultsContainer.innerHTML = emptyMarkup();
    return;
  }
  const totals = columns.map((column) => column.summable
    ? rows.reduce((sum, row) => sum + Number(column.raw ? column.raw(row) : 0), 0)
    : null);
  const alignStyle = (column) => column.align === "right" ? ' style="text-align:right"' : "";
  resultsContainer.innerHTML = `
    <table class="catalog-table">
      <thead><tr>${columns.map((column) => `<th${alignStyle(column)}>${escapeHtml(column.label)}</th>`).join("")}</tr></thead>
      <tbody>${rows.map((row) => `<tr>${columns.map((column) => `<td${alignStyle(column)}>${escapeHtml(column.value(row))}</td>`).join("")}</tr>`).join("")}</tbody>
      ${totals.some((total) => total !== null) ? `<tfoot><tr>${columns.map((column, index) => `<td${alignStyle(column)}><strong>${totals[index] !== null ? money.format(totals[index]) : (index === 0 ? "Total" : "")}</strong></td>`).join("")}</tr></tfoot>` : ""}
    </table>`;
}

function reportFileName(def, period) {
  const slug = String(def.label)
    .normalize("NFD")
    .replace(new RegExp("[\\u0300-\\u036f]", "g"), "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();
  return `relatorio-${slug}-${period.startDate}-a-${period.endDate}.pdf`;
}

function buildTablePdf({ title, subtitle, columns, rows }) {
  const pageWidth = 595;
  const pageHeight = 842;
  const margin = 40;
  const pages = [];
  let commands = [];
  let y = 800;
  const colors = { green: "0.086 0.31 0.263", gray: "0.455 0.506 0.49", dark: "0.12 0.18 0.16", headerBg: "0.91 0.94 0.93", zebra: "0.97 0.98 0.97" };
  let headerDraw = null;

  function addPage() {
    if (commands.length) pages.push(commands.join("\n"));
    commands = [
      `${colors.green} rg 0 790 ${pageWidth} 52 re f`,
      "1 1 1 rg BT /F2 17 Tf 42 812 Td (Gestor de Servicos) Tj ET"
    ];
    y = 766;
    if (headerDraw) headerDraw();
  }

  function text(value, x, size, color, bold) {
    commands.push(`${color} rg BT /${bold ? "F2" : "F1"} ${size} Tf ${x} ${y} Td (${pdfSafeText(value)}) Tj ET`);
  }

  function ensureSpace(height) {
    if (y - height < 44) addPage();
  }

  addPage();
  text(title, margin, 9, colors.gray, true);
  y -= 18;
  text(subtitle, margin, 15, colors.dark, true);
  y -= 26;

  const availableWidth = pageWidth - margin * 2;
  const totalWeight = columns.reduce((sum, column) => sum + (column.width || 1), 0);
  let cursor = margin;
  const colX = columns.map((column) => {
    const x = cursor;
    cursor += availableWidth * (column.width || 1) / totalWeight;
    return x;
  });

  function drawHeaderRow() {
    commands.push(`${colors.headerBg} rg ${margin} ${y - 14} ${availableWidth} 20 re f`);
    columns.forEach((column, index) => {
      commands.push(`${colors.dark} rg BT /F2 7 Tf ${colX[index] + 4} ${y - 2} Td (${pdfSafeText(column.label)}) Tj ET`);
    });
    y -= 24;
  }

  ensureSpace(24);
  headerDraw = drawHeaderRow;
  drawHeaderRow();

  const maxCharsFor = (width) => Math.max(4, Math.floor(width / 3.9));
  rows.forEach((row) => {
    ensureSpace(18);
    commands.push(`${colors.zebra} rg ${margin} ${y - 12} ${availableWidth} 18 re f`);
    columns.forEach((column, index) => {
      const width = (colX[index + 1] || pageWidth - margin) - colX[index];
      const raw = String(column.value(row) ?? "");
      const maxChars = maxCharsFor(width);
      const value = raw.length > maxChars ? `${raw.slice(0, maxChars - 1)}…` : raw;
      commands.push(`${colors.dark} rg BT /F1 7 Tf ${colX[index] + 4} ${y - 1} Td (${pdfSafeText(value)}) Tj ET`);
    });
    y -= 18;
  });
  headerDraw = null;

  pages.push(commands.join("\n"));
  const objects = [];
  const pageObjectNumbers = pages.map((_, index) => 5 + index * 2);
  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[2] = `<< /Type /Pages /Kids [${pageObjectNumbers.map((number) => `${number} 0 R`).join(" ")}] /Count ${pages.length} >>`;
  objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";
  objects[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>";
  pages.forEach((content, index) => {
    const pageNumber = pageObjectNumbers[index];
    const contentNumber = pageNumber + 1;
    objects[pageNumber] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentNumber} 0 R >>`;
    objects[contentNumber] = `<< /Length ${content.length} >>\nstream\n${content}\nendstream`;
  });

  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (let index = 1; index < objects.length; index += 1) {
    offsets[index] = pdf.length;
    pdf += `${index} 0 obj\n${objects[index]}\nendobj\n`;
  }
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let index = 1; index < objects.length; index += 1) {
    pdf += `${String(offsets[index]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new Blob([pdf], { type: "application/pdf" });
}

function downloadReportPdfFor(typeId, filters, columnKeys) {
  const def = REPORT_DEFINITIONS.find((item) => item.id === typeId);
  if (!def) return;
  let rows;
  try {
    rows = def.getRows(filters) || [];
  } catch (error) {
    console.error("Falha ao gerar relatório:", error);
    showAppAlert("Não foi possível gerar este relatório com os filtros atuais.", { type: "error" });
    return;
  }
  const columns = def.columns.filter((column) => columnKeys.includes(column.key));
  if (!rows.length || !columns.length) {
    showAppAlert("Gere o relatório antes de exportar em PDF.", { type: "warning" });
    return;
  }
  const blob = buildTablePdf({
    title: "Gestor de Serviços - Relatório",
    subtitle: `${def.label} - ${periodLabel(filters.period)}`,
    columns: columns.map((column) => ({ label: column.label, value: column.value, width: column.pdfWidth || 1 })),
    rows
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = reportFileName(def, filters.period);
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function downloadReportPdf() {
  const def = activeReportDefinition();
  if (!def) return;
  downloadReportPdfFor(def.id, reportFiltersFromDom(), currentReportColumns(def).map((column) => column.key));
}

function initializeReportsTools() {
  const typeSelect = document.getElementById("reportTypeSelect");
  if (!typeSelect) return;
  typeSelect.addEventListener("change", renderReportTypeUI);
  document.getElementById("reportColumnOptions").addEventListener("change", (event) => {
    if (event.target.name !== "reportColumn") return;
    saveReportColumns(activeReportDefinition().id);
    renderReportResults();
  });
  document.getElementById("reportColumnsAllButton").addEventListener("click", () => {
    document.querySelectorAll('#reportColumnOptions input[name="reportColumn"]').forEach((input) => { input.checked = true; });
    saveReportColumns(activeReportDefinition().id);
    renderReportResults();
  });
  document.getElementById("reportColumnsNoneButton").addEventListener("click", () => {
    document.querySelectorAll('#reportColumnOptions input[name="reportColumn"]').forEach((input) => { input.checked = false; });
    saveReportColumns(activeReportDefinition().id);
    renderReportResults();
  });
  document.querySelectorAll("[data-report-period]").forEach((button) => {
    button.addEventListener("click", () => {
      reportPeriod = button.dataset.reportPeriod === "month" ? monthPeriod() : currentOperationalWeek();
      syncReportPeriodControls();
    });
  });
  document.getElementById("reportStartFilter").addEventListener("change", (event) => {
    reportPeriod = { startDate: event.target.value || reportPeriod.startDate, endDate: reportPeriod.endDate };
    syncReportPeriodControls();
  });
  document.getElementById("reportEndFilter").addEventListener("change", (event) => {
    reportPeriod = { startDate: reportPeriod.startDate, endDate: event.target.value || reportPeriod.endDate };
    syncReportPeriodControls();
  });
  document.getElementById("reportClientFilterSearch").addEventListener("input", (event) => {
    const client = itemByExactLabel(state.clients, event.target.value, clientOptionLabel) || uniqueClientMatch(event.target.value);
    document.getElementById("reportClientFilter").value = client?.id || "";
  });
  document.getElementById("reportSupplierFilterSearch").addEventListener("input", (event) => {
    const supplier = itemByExactLabel(state.suppliers, event.target.value, supplierOptionLabel) || uniqueSupplierMatch(event.target.value);
    document.getElementById("reportSupplierFilter").value = supplier?.id || "";
  });
  document.getElementById("reportGenerateButton").addEventListener("click", renderReportResults);
  document.getElementById("reportExportPdfButton").addEventListener("click", downloadReportPdf);
  renderReportTypeUI();
  syncReportPeriodControls();
}

// ---- Escrita personalizada / assinatura estilizada -----------------------

const signatureFontCache = new Set();
const SIGNATURE_MAX_FONT_BYTES = 2 * 1024 * 1024;
const SIGNATURE_FONT_EXTENSIONS = [".ttf", ".otf", ".woff", ".woff2"];
let signatureSelectedModelId = null;
let signaturePreviewTimer = null;

function signatureFontFamilyName(model) {
  return model.fontFamily || `signature-model-${model.id}`;
}

async function ensureSignatureFontData(model) {
  if (model.fontData) return;
  // A sincronizacao normal traz os modelos sem o arquivo da fonte (economia de
  // egress) - baixa aqui, uma unica vez por sessao, so quando realmente preciso
  // (usar o modelo, renomear ou duplicar - o upsert exige fontData presente).
  const result = await window.supabaseClient
    .from("signature_models").select("font_data").eq("id", model.id).single();
  if (result.error) throw result.error;
  model.fontData = result.data?.font_data || "";
  if (!model.fontData) throw new Error("Fonte do modelo não encontrada.");
}

async function loadSignatureFont(model) {
  const family = signatureFontFamilyName(model);
  if (signatureFontCache.has(model.id)) return family;
  await ensureSignatureFontData(model);
  const font = new FontFace(family, `url(data:${model.fontMime};base64,${model.fontData})`);
  await font.load();
  document.fonts.add(font);
  signatureFontCache.add(model.id);
  return family;
}

function signatureModelsSplit() {
  const models = (state.signatureModels || []).filter((item) => item.isActive !== false);
  return {
    system: models.filter((item) => item.isSystemModel),
    mine: models.filter((item) => !item.isSystemModel)
  };
}

function signatureModelCardMarkup(model) {
  const active = model.id === signatureSelectedModelId ? "active" : "";
  return `<button type="button" class="signature-model-list-item ${active}" data-signature-model="${model.id}">${escapeHtml(model.name)}</button>`;
}

function selectedSignatureModel() {
  return (state.signatureModels || []).find((item) => item.id === signatureSelectedModelId) || null;
}

function signatureSyncModelActions() {
  const model = selectedSignatureModel();
  const bar = document.getElementById("signatureModelActions");
  document.getElementById("signatureRenameRow").classList.add("hidden");
  document.getElementById("signatureModelPickerLabel").textContent = model ? model.name : "Escolher fonte";
  bar.classList.toggle("hidden", !model);
  if (!model) return;
  document.getElementById("signatureSelectedModelName").textContent = model.name;
  // Modelos do sistema so podem ser duplicados; renomear/excluir e so pros seus.
  document.getElementById("signatureRenameButton").classList.toggle("hidden", model.isSystemModel);
  document.getElementById("signatureDeleteButton").classList.toggle("hidden", model.isSystemModel);
}

function renderSignatureModelGallery() {
  const { system, mine } = signatureModelsSplit();
  // Lista unica (sistema + proprios juntos), com rolagem propria - o "+" fica FORA
  // dela (irmao, nao filho), sempre visivel do lado, nunca rola junto nem some
  // com muitos modelos cadastrados.
  document.getElementById("signatureModelList").innerHTML = [...system, ...mine].map(signatureModelCardMarkup).join("");
  signatureSyncModelActions();
}

function signatureCurrentStyle() {
  return {
    text: document.getElementById("signatureTextInput").value.trim(),
    size: Number(document.getElementById("signatureSize").value) || 42,
    color: document.getElementById("signatureColor").value || "#111111",
    slant: Number(document.getElementById("signatureSlant").value) || 0,
    letterSpacing: Number(document.getElementById("signatureLetterSpacing").value) || 0
  };
}

function signatureSetPreviewHint(message) {
  const hint = document.getElementById("signaturePreviewHint");
  const canvas = document.getElementById("signaturePreviewCanvas");
  hint.textContent = message;
  hint.classList.toggle("hidden", !message);
  canvas.classList.toggle("hidden", Boolean(message));
}

async function signatureRenderPreview() {
  const addButton = document.getElementById("signatureAddToEditorButton");
  const exportButton = document.getElementById("signatureExportPngButton");
  const canvas = document.getElementById("signaturePreviewCanvas");
  const ctx = canvas.getContext("2d");
  const model = (state.signatureModels || []).find((item) => item.id === signatureSelectedModelId);
  const style = signatureCurrentStyle();
  addButton.disabled = true;
  document.getElementById("signatureFontSaveButton").disabled = true;
  exportButton.disabled = true;
  if (!(state.signatureModels || []).length) {
    signatureSetPreviewHint("Anexe uma fonte pelo \"+\" de \"Escolher fonte\" para começar.");
    return;
  }
  if (!model) {
    signatureSetPreviewHint("Escolha uma fonte abaixo.");
    return;
  }
  if (!style.text) {
    signatureSetPreviewHint("Digite um texto para gerar a prévia.");
    return;
  }
  let fontFamily;
  try {
    fontFamily = await loadSignatureFont(model);
  } catch (error) {
    console.error("Falha ao carregar fonte da assinatura:", error);
    signatureSetPreviewHint("Não foi possível carregar esta fonte.");
    return;
  }
  signatureSetPreviewHint("");
  const padding = 16;
  ctx.textBaseline = "top";
  ctx.font = `${style.size}px "${fontFamily}"`;
  const textWidth = extrasTextWidthWithSpacing(ctx, style.text, style.letterSpacing);
  // Fontes cursivas/de assinatura costumam ter rabiscos e flourishes que ultrapassam
  // a métrica "top" nominal da fonte (acima) ou o descendente comum (abaixo) - medir
  // a caixa de tinta real do texto (actualBoundingBox*) evita cortar essas pontas,
  // em vez de um multiplicador fixo (style.size * 1.4) que so cobria letras comuns.
  const metrics = ctx.measureText(style.text);
  const inkAbove = Math.max(0, metrics.actualBoundingBoxAscent || 0);
  const inkBelow = Math.max(style.size * 1.15, metrics.actualBoundingBoxDescent || 0);
  const shearOffset = style.slant ? Math.abs(Math.tan((style.slant * Math.PI) / 180)) * style.size * 1.3 : 0;
  const logicalWidth = Math.max(1, Math.ceil(textWidth + padding * 2 + shearOffset));
  const logicalHeight = Math.max(1, Math.ceil(inkAbove + inkBelow + padding * 2));
  // Sem isso, o canvas renderiza na resolucao "logica" (ex.: 300px) e fica serrilhado
  // ao exibir ampliado ou ao baixar o PNG - especialmente em monitores comuns (nao
  // retina), onde devicePixelRatio e 1 e nenhuma superamostragem acontecia antes.
  // Usa sempre um minimo de 3x de resolucao interna, independente da tela do usuario.
  const dpr = Math.max(3, window.devicePixelRatio || 1);
  canvas.width = logicalWidth * dpr;
  canvas.height = logicalHeight * dpr;
  canvas.style.width = `${logicalWidth}px`;
  canvas.style.height = `${logicalHeight}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, logicalWidth, logicalHeight);
  extrasDrawStyledText(ctx, {
    text: style.text,
    x: padding,
    y: padding + inkAbove,
    size: style.size,
    color: style.color,
    fontFamily: `"${fontFamily}"`,
    slant: style.slant,
    letterSpacing: style.letterSpacing,
    underline: false
  });
  addButton.disabled = false;
  document.getElementById("signatureFontSaveButton").disabled = false;
  exportButton.disabled = false;
}

function signatureScheduleRenderPreview() {
  clearTimeout(signaturePreviewTimer);
  signaturePreviewTimer = setTimeout(signatureRenderPreview, 200);
}

function signatureApplyModelStyleToSliders(model) {
  const style = model?.style || {};
  document.getElementById("signatureSlant").value = Number.isFinite(style.slant) ? style.slant : 0;
  document.getElementById("signatureLetterSpacing").value = Number.isFinite(style.letterSpacing) ? style.letterSpacing : 0;
}

function signatureSelectModel(modelId) {
  signatureSelectedModelId = modelId;
  // Modelos "image" ja tem inclinacao/espacamento sugeridos pela IA - pre-preenche
  // os sliders com o que foi salvo, em vez de deixar o valor da selecao anterior.
  signatureApplyModelStyleToSliders(selectedSignatureModel());
  renderSignatureModelGallery();
  signatureRenderPreview();
}

function signatureStartRename() {
  const model = selectedSignatureModel();
  if (!model || model.isSystemModel) return;
  const row = document.getElementById("signatureRenameRow");
  row.classList.remove("hidden");
  const input = document.getElementById("signatureRenameInput");
  input.value = model.name;
  input.focus();
  input.select();
}

async function signatureConfirmRename() {
  const model = selectedSignatureModel();
  if (!model || model.isSystemModel) return;
  const name = document.getElementById("signatureRenameInput").value.trim();
  if (!name) return showAppAlert("Digite o novo nome do modelo.", { type: "warning" });
  const button = document.getElementById("signatureRenameConfirmButton");
  button.disabled = true;
  try {
    // O upsert so grava modelos com fontData presente (protecao contra apagar a
    // fonte no banco) - garante a fonte carregada antes de salvar o novo nome.
    await ensureSignatureFontData(model);
    model.name = name;
    model.updatedAt = new Date().toISOString();
    await window.persistStateNow();
    renderSignatureModelGallery();
    showAppAlert("Modelo renomeado com sucesso.", { type: "success" });
  } catch (error) {
    console.error("Falha ao renomear modelo:", error);
    showAppAlert(error.message || "Não foi possível renomear o modelo.", { type: "error" });
  } finally {
    button.disabled = false;
  }
}

async function signatureDuplicateModel() {
  const model = selectedSignatureModel();
  if (!model) return;
  const button = document.getElementById("signatureDuplicateButton");
  button.disabled = true;
  button.textContent = "Duplicando...";
  try {
    await ensureSignatureFontData(model);
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const copy = {
      ...model,
      id,
      name: `${model.name} - Cópia`,
      fontFamily: `signature-${id}`,
      isSystemModel: false,
      createdAt: now,
      updatedAt: now
    };
    state.signatureModels.push(copy);
    await window.persistStateNow();
    signatureSelectedModelId = copy.id;
    renderSignatureModelGallery();
    await signatureRenderPreview();
    showAppAlert("Modelo duplicado com sucesso.", { type: "success" });
  } catch (error) {
    console.error("Falha ao duplicar modelo:", error);
    showAppAlert(error.message || "Não foi possível duplicar o modelo.", { type: "error" });
  } finally {
    button.disabled = false;
    button.textContent = "Duplicar";
  }
}

async function signatureDeleteModel() {
  const model = selectedSignatureModel();
  if (!model || model.isSystemModel) return;
  const confirmed = await showAppConfirm(
    `Excluir o modelo "${model.name}"? Esta ação não pode ser desfeita.`,
    { title: "Excluir modelo" }
  );
  if (!confirmed) return;
  try {
    state.signatureModels = state.signatureModels.filter((item) => item.id !== model.id);
    signatureFontCache.delete(model.id);
    if (signatureSelectedModelId === model.id) {
      signatureSelectedModelId = (state.signatureModels || []).find((item) => item.isActive !== false)?.id || null;
    }
    await window.persistStateNow();
    renderSignatureModelGallery();
    await signatureRenderPreview();
    showAppAlert("Modelo excluído com sucesso.", { type: "success" });
  } catch (error) {
    console.error("Falha ao excluir modelo:", error);
    showAppAlert(error.message || "Não foi possível excluir o modelo.", { type: "error" });
  }
}

// Fase 5 da reescrita: em vez de empurrar pro sistema antigo (extrasState.objects),
// cria um fabric.Textbox de verdade na camada de objetos - skewX/charSpacing nativos
// do Fabric substituem o shear manual e o loop de caractere-por-caractere de antes.
function signatureAddToEditor() {
  const model = (state.signatureModels || []).find((item) => item.id === signatureSelectedModelId);
  const style = signatureCurrentStyle();
  if (!model || !style.text || !extrasFabricCanvas) return;
  const canvas = document.getElementById("extrasCanvas");
  const ctx = canvas.getContext("2d");
  const fontFamily = signatureFontFamilyName(model);

  // Um canvas "em branco" (nenhuma foto carregada nesta sessao) comeca no tamanho
  // padrao do elemento <canvas> (300x150) - baixo demais pra um texto cursivo ficar
  // nitido quando exibido maior na tela (ficava serrilhado). Uma foto real ja tem
  // resolucao de sobra por natureza (megapixels da camera); um canvas em branco nao -
  // da um tamanho de trabalho generoso antes de desenhar, escalando o texto junto pra
  // manter a mesma proporcao visual de antes.
  let sizeScale = 1;
  // So redimensiona um canvas genuinamente intocado ate agora (sem foto E sem nenhum
  // objeto Fabric ja adicionado) - resize depois de ja existir conteudo desalinharia
  // o que ja estava la.
  if (!extrasState.originalImageData && !extrasFabricCanvas.getObjects().length && canvas.width <= 300 && canvas.height <= 150) {
    sizeScale = Math.max(3, Math.round(window.devicePixelRatio || 1));
    const padding = 40 * sizeScale;
    const measureCtx = document.createElement("canvas").getContext("2d");
    measureCtx.font = `${style.size * sizeScale}px "${fontFamily}"`;
    const textWidth = extrasTextWidthWithSpacing(measureCtx, style.text, (style.letterSpacing || 0) * sizeScale);
    canvas.width = Math.max(600, Math.ceil(textWidth + padding * 2));
    canvas.height = Math.max(300, Math.ceil(style.size * sizeScale * 2.4 + padding));
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    extrasSyncLayers();
  }
  extrasPushUndo();
  const fontSize = style.size * sizeScale;
  const letterSpacingPx = style.letterSpacing ? style.letterSpacing * sizeScale : 0;
  const textbox = new fabric.Textbox(style.text, {
    left: 0,
    top: 0,
    fontSize,
    fill: style.color,
    fontFamily: `"${fontFamily}"`,
    skewX: style.slant || 0,
    // Fabric usa "milesimos de em" pra charSpacing, nao pixel direto como o campo
    // legado (letterSpacing) - converte proporcional ao tamanho da fonte.
    charSpacing: letterSpacingPx ? (letterSpacingPx / fontSize) * 1000 : 0
  });
  textbox.id = `obj-${extrasObjectSeq++}`;
  extrasFabricCanvas.add(textbox);
  textbox.set({
    left: Math.max(0, (canvas.width - textbox.getScaledWidth()) / 2),
    top: Math.max(0, (canvas.height - textbox.getScaledHeight()) / 2)
  });
  textbox.setCoords();
  extrasFabricCanvas.setActiveObject(textbox);
  extrasFabricCanvas.requestRenderAll();
  document.getElementById("signatureDialog").close();
  showAppAlert("Assinatura adicionada ao editor.", { type: "success" });
}

function signatureExportPng() {
  const canvas = document.getElementById("signaturePreviewCanvas");
  if (canvas.width <= 1 || canvas.height <= 1) return;
  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "assinatura.png";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }, "image/png");
}

function signatureValidateFontFile(file) {
  const name = (file.name || "").toLowerCase();
  if (!SIGNATURE_FONT_EXTENSIONS.some((ext) => name.endsWith(ext))) {
    return "Formato de fonte não suportado. Use .ttf, .otf, .woff ou .woff2.";
  }
  if (file.size > SIGNATURE_MAX_FONT_BYTES) return "Arquivo de fonte muito grande. O limite é 2MB.";
  return null;
}

function signatureFontMimeFor(fileName) {
  const name = fileName.toLowerCase();
  if (name.endsWith(".otf")) return "font/otf";
  if (name.endsWith(".woff2")) return "font/woff2";
  if (name.endsWith(".woff")) return "font/woff";
  return "font/ttf";
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Não foi possível ler o arquivo."));
    reader.readAsDataURL(file);
  });
}

function signatureShowNewModelForm(show) {
  document.getElementById("signatureNewModelForm").classList.toggle("hidden", !show);
}

async function signatureBuildFontModel(nameInput, fileInput) {
  const name = nameInput.value.trim();
  const file = fileInput.files?.[0];
  if (!name) throw { userMessage: "Digite um nome para o modelo." };
  if (!file) throw { userMessage: "Selecione um arquivo de fonte." };
  const validationError = signatureValidateFontFile(file);
  if (validationError) throw { userMessage: validationError };
  const dataUrl = await readFileAsDataUrl(file);
  const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  return {
    id,
    name,
    modelType: "font",
    fontFamily: `signature-${id}`,
    fontData: base64,
    fontMime: signatureFontMimeFor(file.name),
    style: {},
    isSystemModel: false,
    isActive: true,
    createdAt: now,
    updatedAt: now
  };
}

async function signatureSaveNewModel() {
  const nameInput = document.getElementById("signatureModelName");
  const fileInput = document.getElementById("signatureModelFontFile");
  const button = document.getElementById("signatureSaveModelButton");
  button.disabled = true;
  button.textContent = "Salvando...";
  try {
    const model = await signatureBuildFontModel(nameInput, fileInput);
    state.signatureModels = state.signatureModels || [];
    state.signatureModels.push(model);
    await window.persistStateNow();
    showAppAlert("Fonte salva com sucesso.", { type: "success" });
    signatureSelectedModelId = model.id;
    signatureShowNewModelForm(false);
    nameInput.value = "";
    fileInput.value = "";
    renderSignatureModelGallery();
    await signatureRenderPreview();
  } catch (error) {
    if (error?.userMessage) {
      showAppAlert(error.userMessage, { type: "warning" });
    } else {
      console.error("Falha ao salvar modelo de assinatura:", error);
      showAppAlert(error.message || "Não foi possível salvar a fonte.", { type: "error" });
    }
  } finally {
    button.disabled = false;
    button.textContent = "Salvar fonte";
  }
}

function openSignatureDialog(tab = "saved") {
  // Reseta uma posicao arrastada em sessao anterior - reabrir sempre comeca
  // centralizado, so fica onde o usuario deixou dentro da MESMA abertura.
  const dialogEl = document.getElementById("signatureDialog");
  dialogEl.style.left = "";
  dialogEl.style.top = "";
  dialogEl.style.margin = "";
  dialogEl.style.position = "";
  signatureSelectedModelId = (state.signatureModels || []).find((item) => item.isActive !== false)?.id || null;
  document.getElementById("signatureTextInput").value = "";
  signatureApplyModelStyleToSliders(selectedSignatureModel());
  renderSignatureModelGallery();
  // Sem nenhum modelo cadastrado ainda, abre direto o formulario de "Novo modelo"
  // em vez de deixar o usuario procurar o card "+" - evita a tela ficar em
  // silencio sem indicar o proximo passo (bug relatado pelo usuario).
  signatureShowNewModelForm(!(state.signatureModels || []).length);
  // "Adicionar ao editor" so faz sentido com uma imagem carregada no editor do
  // Extras - aberto direto da tela inicial, o caminho e o Exportar PNG.
  document.getElementById("signatureAddToEditorButton").classList.toggle(
    "hidden",
    document.getElementById("extrasEditorPanel").classList.contains("hidden")
  );
  savedSignatureSelectedId = null;
  renderSavedSignaturesGallery();
  signatureCopyReset();
  signatureSetTab(tab);
  signatureRenderPreview();
  document.getElementById("signatureDialog").showModal();
}

function initializeSignatureTools() {
  const dialog = document.getElementById("signatureDialog");
  if (!dialog) return;
  ["signatureTextInput", "signatureSize", "signatureColor", "signatureSlant", "signatureLetterSpacing"].forEach((id) => {
    document.getElementById(id).addEventListener("input", signatureScheduleRenderPreview);
  });
  // O painel do dropdown de modelos usa position:fixed calculado na abertura - se o
  // conteudo do dialog rolar enquanto ele esta aberto, a posicao fica desalinhada
  // do botao. Mais simples fechar do que reposicionar a cada evento de scroll.
  document.querySelector("#signatureDialog .signature-dialog-content").addEventListener("scroll", () => {
    document.getElementById("signatureModelPickerPanel").classList.add("hidden");
  });
  // Permite arrastar a janela pelo cabecalho, pra nao ficar sempre presa no centro
  // da tela - pedido do usuario. So os botoes do cabecalho continuam clicaveis
  // normalmente (ignorado no pointerdown).
  const heading = dialog.querySelector(".dialog-heading");
  let dragState = null;
  heading.addEventListener("pointerdown", (event) => {
    if (event.target.closest("button")) return;
    const rect = dialog.getBoundingClientRect();
    dragState = { startX: event.clientX, startY: event.clientY, startLeft: rect.left, startTop: rect.top };
    dialog.style.margin = "0";
    dialog.style.position = "fixed";
    dialog.style.left = `${rect.left}px`;
    dialog.style.top = `${rect.top}px`;
    heading.setPointerCapture(event.pointerId);
  });
  heading.addEventListener("pointermove", (event) => {
    if (!dragState) return;
    const dx = event.clientX - dragState.startX;
    const dy = event.clientY - dragState.startY;
    const maxLeft = window.innerWidth - 120;
    const maxTop = window.innerHeight - 60;
    dialog.style.left = `${Math.min(Math.max(dragState.startLeft + dx, -(dialog.offsetWidth - 120)), maxLeft)}px`;
    dialog.style.top = `${Math.min(Math.max(dragState.startTop + dy, 0), maxTop)}px`;
  });
  heading.addEventListener("pointerup", () => { dragState = null; });
  heading.addEventListener("pointercancel", () => { dragState = null; });
  dialog.addEventListener("click", (event) => {
    const pickerTrigger = event.target.closest("#signatureModelPickerTrigger");
    const pickerPanel = document.getElementById("signatureModelPickerPanel");
    if (pickerTrigger) {
      const opening = pickerPanel.classList.contains("hidden");
      pickerPanel.classList.toggle("hidden");
      if (opening) {
        // position:fixed calculado na hora, senao o painel fica cortado pelo
        // overflow-y:auto do conteudo do dialog (era position:absolute antes).
        // Abre pra baixo OU pra cima, o que tiver mais espaco ate a borda da tela -
        // sem isso, com o gatilho perto do fim da janela o painel passava do
        // rodape do navegador e a lista ficava cortada sem jeito de rolar ate ela.
        const rect = pickerTrigger.getBoundingClientRect();
        const margin = 6;
        // Descontar o "chrome" do proprio painel (padding+borda ao redor da lista),
        // senao a lista cabia no espaco disponivel mas o painel (lista + padding)
        // passava da borda da tela mesmo assim.
        const panelChrome = 18;
        const spaceBelow = window.innerHeight - rect.bottom - margin - panelChrome;
        const spaceAbove = rect.top - margin - panelChrome;
        const listEl = document.getElementById("signatureModelList");
        pickerPanel.style.left = `${rect.left}px`;
        pickerPanel.style.width = `${Math.max(rect.width, 260)}px`;
        if (spaceBelow >= 160 || spaceBelow >= spaceAbove) {
          pickerPanel.style.top = `${rect.bottom + margin}px`;
          pickerPanel.style.bottom = "";
          listEl.style.maxHeight = `${Math.max(120, Math.min(360, spaceBelow))}px`;
        } else {
          pickerPanel.style.top = "";
          pickerPanel.style.bottom = `${window.innerHeight - rect.top + margin}px`;
          listEl.style.maxHeight = `${Math.max(120, Math.min(360, spaceAbove))}px`;
        }
      }
      return;
    }
    // Fecha o dropdown de modelos ao clicar fora dele - mesmo comportamento de um
    // seletor de fonte de editor de texto.
    if (!event.target.closest("#signatureModelPicker")) pickerPanel.classList.add("hidden");
    const modelCard = event.target.closest("[data-signature-model]");
    if (modelCard) {
      signatureSelectModel(modelCard.dataset.signatureModel);
      pickerPanel.classList.add("hidden");
      return;
    }
    if (event.target.closest("#signatureNewModelCard")) {
      pickerPanel.classList.add("hidden");
      signatureShowNewModelForm(true);
      return;
    }
    if (event.target.closest("#signatureCancelNewModelButton")) {
      signatureShowNewModelForm(false);
      return;
    }
    if (event.target.closest("#signatureSaveModelButton")) {
      signatureSaveNewModel();
      return;
    }
    if (event.target.closest("#signatureAddToEditorButton")) {
      signatureAddToEditor();
      return;
    }
    if (event.target.closest("#signatureRenameButton")) {
      signatureStartRename();
      return;
    }
    if (event.target.closest("#signatureRenameConfirmButton")) {
      signatureConfirmRename();
      return;
    }
    if (event.target.closest("#signatureRenameCancelButton")) {
      document.getElementById("signatureRenameRow").classList.add("hidden");
      return;
    }
    if (event.target.closest("#signatureDuplicateButton")) {
      signatureDuplicateModel();
      return;
    }
    if (event.target.closest("#signatureDeleteButton")) {
      signatureDeleteModel();
      return;
    }
    if (event.target.closest("#signatureExportPngButton")) {
      signatureExportPng();
    }
  });
  document.getElementById("signatureRenameInput").addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    signatureConfirmRename();
  });
}

// ---- Minhas assinaturas (galeria de assinaturas digitalizadas/geradas) ---------
// Diferente de signature_models (modelos de ESTILO pra renderizar QUALQUER texto novo
// via fonte): cada linha aqui e uma imagem FINAL unica (ja limpa/transparente), salva a
// partir de "Gerar com IA", pra reutilizar sem reprocessar.

let savedSignatureSelectedId = null;

function extrasGenerateThumbnail(canvas, maxDim) {
  const scale = Math.min(1, maxDim / Math.max(canvas.width, canvas.height));
  const width = Math.max(1, Math.round(canvas.width * scale));
  const height = Math.max(1, Math.round(canvas.height * scale));
  const thumb = document.createElement("canvas");
  thumb.width = width;
  thumb.height = height;
  thumb.getContext("2d").drawImage(canvas, 0, 0, width, height);
  const dataUrl = thumb.toDataURL("image/png");
  return dataUrl.slice(dataUrl.indexOf(",") + 1);
}

async function ensureSavedSignatureImageData(item) {
  if (item.imageData) return;
  const result = await window.supabaseClient
    .from("saved_signatures").select("image_data").eq("id", item.id).single();
  if (result.error) throw result.error;
  item.imageData = result.data?.image_data || "";
  if (!item.imageData) throw new Error("Imagem da assinatura não encontrada.");
}

function savedSignatureCardMarkup(item) {
  const active = item.id === savedSignatureSelectedId ? "active" : "";
  const thumbSrc = item.thumbnailData ? `data:${item.imageMime || "image/png"};base64,${item.thumbnailData}` : "";
  return `<button type="button" class="signature-model-card saved-signature-card ${active}" data-saved-signature="${item.id}">
    ${thumbSrc ? `<img src="${thumbSrc}" alt="" class="saved-signature-thumb extras-canvas-checkered">` : ""}
    <strong>${escapeHtml(item.name)}</strong>
  </button>`;
}

function selectedSavedSignature() {
  return (state.savedSignatures || []).find((item) => item.id === savedSignatureSelectedId) || null;
}

function savedSignatureSyncActions() {
  const item = selectedSavedSignature();
  document.getElementById("savedSignatureRenameRow").classList.add("hidden");
  document.getElementById("savedSignaturesActions").classList.toggle("hidden", !item);
  document.getElementById("savedSignatureAddToEditorButton").disabled = !item;
  if (!item) return;
  document.getElementById("savedSignatureSelectedName").textContent = item.name;
}

function renderSavedSignaturesGallery() {
  const items = state.savedSignatures || [];
  document.getElementById("savedSignaturesGrid").innerHTML = items.length
    ? items.map(savedSignatureCardMarkup).join("")
    : `<p class="meta">Nenhum modelo salvo ainda. Carregue uma assinatura de uma imagem ou escreva com fonte e salve aqui.</p>`;
  savedSignatureSyncActions();
}

function savedSignatureSelect(id) {
  savedSignatureSelectedId = id;
  renderSavedSignaturesGallery();
}

function savedSignatureStartRename() {
  const item = selectedSavedSignature();
  if (!item) return;
  const row = document.getElementById("savedSignatureRenameRow");
  row.classList.remove("hidden");
  const input = document.getElementById("savedSignatureRenameInput");
  input.value = item.name;
  input.focus();
  input.select();
}

async function savedSignatureConfirmRename() {
  const item = selectedSavedSignature();
  if (!item) return;
  const name = document.getElementById("savedSignatureRenameInput").value.trim();
  if (!name) return showAppAlert("Digite o novo nome da assinatura.", { type: "warning" });
  const button = document.getElementById("savedSignatureRenameConfirmButton");
  button.disabled = true;
  try {
    // O upsert so grava linhas com imageData presente - garante a imagem carregada
    // antes de salvar o novo nome (mesmo cuidado ja usado em signatureConfirmRename).
    await ensureSavedSignatureImageData(item);
    item.name = name;
    item.updatedAt = new Date().toISOString();
    await window.persistStateNow();
    renderSavedSignaturesGallery();
    showAppAlert("Assinatura renomeada com sucesso.", { type: "success" });
  } catch (error) {
    console.error("Falha ao renomear assinatura:", error);
    showAppAlert(error.message || "Não foi possível renomear a assinatura.", { type: "error" });
  } finally {
    button.disabled = false;
  }
}

async function savedSignatureDelete() {
  const item = selectedSavedSignature();
  if (!item) return;
  const confirmed = await showAppConfirm(
    `Excluir a assinatura "${item.name}"? Esta ação não pode ser desfeita.`,
    { title: "Excluir assinatura" }
  );
  if (!confirmed) return;
  try {
    state.savedSignatures = state.savedSignatures.filter((entry) => entry.id !== item.id);
    if (savedSignatureSelectedId === item.id) savedSignatureSelectedId = null;
    await window.persistStateNow();
    renderSavedSignaturesGallery();
    showAppAlert("Assinatura excluída com sucesso.", { type: "success" });
  } catch (error) {
    console.error("Falha ao excluir assinatura:", error);
    showAppAlert(error.message || "Não foi possível excluir a assinatura.", { type: "error" });
  }
}

async function savedSignatureDownload() {
  const item = selectedSavedSignature();
  if (!item) return;
  try {
    await ensureSavedSignatureImageData(item);
    const blob = extrasBase64ToBlob(item.imageData, item.imageMime || "image/png");
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${item.name || "assinatura"}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (error) {
    console.error("Falha ao baixar assinatura:", error);
    showAppAlert(error.message || "Não foi possível baixar a assinatura.", { type: "error" });
  }
}

async function savedSignatureAddToEditor() {
  const item = selectedSavedSignature();
  if (!item) return;
  try {
    await ensureSavedSignatureImageData(item);
    const blob = extrasBase64ToBlob(item.imageData, item.imageMime || "image/png");
    await signaturePlaceImageInEditor(blob);
    document.getElementById("signatureDialog").close();
  } catch (error) {
    console.error("Falha ao adicionar assinatura ao editor:", error);
    showAppAlert(error.message || "Não foi possível adicionar a assinatura ao editor.", { type: "error" });
  }
}

// Reaproveita uma assinatura ja salva como imagem de referencia pra "Gerar com IA",
// sem precisar subir a foto de novo - carrega o PNG salvo como se fosse o arquivo
// escolhido no dropzone e pula direto pro formulario de texto (a intencao aqui e so
// gerar um texto novo, nao escolher entre Editar/Remover fundo de novo).
async function savedSignatureUseForGeneration() {
  const item = selectedSavedSignature();
  if (!item) return;
  try {
    await ensureSavedSignatureImageData(item);
    const blob = extrasBase64ToBlob(item.imageData, item.imageMime || "image/png");
    extrasPendingFile = new File([blob], `${item.name || "assinatura"}.png`, { type: item.imageMime || "image/png" });
    extrasRawResultCanvas = null;
    extrasSensitivity = 0;
    if (extrasPreviewObjectUrl) URL.revokeObjectURL(extrasPreviewObjectUrl);
    extrasPreviewObjectUrl = URL.createObjectURL(blob);
    document.getElementById("extrasPreviewImage").src = extrasPreviewObjectUrl;
    document.getElementById("signatureDialog").close();
    extrasShowPanel("preview");
    document.getElementById("extrasPreviewActions").classList.add("hidden");
    document.getElementById("extrasHandwritingForm").classList.remove("hidden");
    document.getElementById("extrasHandwritingText").value = "";
    document.getElementById("extrasHandwritingText").focus();
  } catch (error) {
    console.error("Falha ao usar assinatura salva para gerar outra:", error);
    showAppAlert(error.message || "Não foi possível usar esta assinatura.", { type: "error" });
  }
}

function savedSignatureAddNew() {
  signatureSetTab("image");
  document.getElementById("signatureCopyFileInput").click();
}

// Variacao gratis (no navegador): abre o modelo salvo na aba "Carregar modelo",
// ja sem a limpeza (o PNG salvo ja e transparente), pra ajustar inclinacao,
// rotacao, espessura, largura e cor - e salvar como um modelo novo.
async function savedSignatureCreateVariation() {
  const item = selectedSavedSignature();
  if (!item) return;
  try {
    await ensureSavedSignatureImageData(item);
    const blob = extrasBase64ToBlob(item.imageData, item.imageMime || "image/png");
    signatureSetTab("image");
    await signatureCopyLoadBlob(blob, { mode: "model", name: item.name });
  } catch (error) {
    console.error("Falha ao abrir variação da assinatura:", error);
    showAppAlert(error.message || "Não foi possível abrir este modelo.", { type: "error" });
  }
}

// ===================== Assinaturas: abas e "Carregar modelo" =====================
// Uma janela so (#signatureDialog) com 3 abas: Meus modelos (saved_signatures),
// Carregar modelo (copia limpa de uma assinatura feita em papel, ou variacao de um
// modelo salvo) e Escrever com fonte. Tudo que e gerado pode ser salvo como modelo
// (saved_signatures, source "digitized" - a coluna so aceita digitized|generated)
// e baixado em PNG.
function signatureSetTab(tab) {
  const panels = { saved: "signatureTabSaved", image: "signatureTabImage", font: "signatureTabFont" };
  if (!panels[tab]) tab = "saved";
  document.querySelectorAll("#signatureDialog [data-signature-tab]").forEach((button) => {
    const active = button.dataset.signatureTab === tab;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", active ? "true" : "false");
  });
  Object.entries(panels).forEach(([key, id]) => document.getElementById(id).classList.toggle("hidden", key !== tab));
  document.getElementById("signatureModelPickerPanel").classList.add("hidden");
  if (tab === "font") signatureRenderPreview();
}

// Coloca uma assinatura (PNG transparente) no editor do Extras: por cima da foto
// ja aberta, como objeto movel/redimensionavel (ex.: assinar um documento), ou,
// sem foto aberta, como a propria imagem base.
async function signaturePlaceImageInEditor(blob) {
  const editorOpen = !document.getElementById("extrasEditorPanel").classList.contains("hidden");
  if (editorOpen && extrasFabricCanvas && extrasState.originalImageData) {
    const bitmap = await createImageBitmap(blob);
    const element = document.createElement("canvas");
    element.width = bitmap.width;
    element.height = bitmap.height;
    element.getContext("2d").drawImage(bitmap, 0, 0);
    const base = document.getElementById("extrasCanvas");
    extrasPushUndo();
    const ImageClass = fabric.FabricImage || fabric.Image;
    const image = new ImageClass(element);
    const scale = Math.min(1, (base.width * 0.45) / element.width, (base.height * 0.45) / element.height);
    image.set({
      scaleX: scale,
      scaleY: scale,
      left: Math.max(0, (base.width - element.width * scale) / 2),
      top: Math.max(0, (base.height - element.height * scale) / 2)
    });
    image.id = `obj-${extrasObjectSeq++}`;
    extrasFabricCanvas.add(image);
    image.setCoords();
    extrasFabricCanvas.setActiveObject(image);
    extrasFabricCanvas.requestRenderAll();
    return;
  }
  await extrasLoadResultBlob(blob);
  extrasShowPanel("editor");
  extrasApplyZoomStyle();
}

// Miniatura que preserva traco fino: cada pixel da miniatura pega o pixel MAIS forte
// (maior alfa) do bloco correspondente, em vez da media - na media, um traco de caneta
// de 2px reduzido 5-6x some quase por completo (miniatura parecia vazia).
function signatureStrokeThumbnail(canvas, maxDim) {
  const scale = Math.min(1, maxDim / Math.max(canvas.width, canvas.height));
  if (scale >= 1) return extrasGenerateThumbnail(canvas, maxDim);
  const width = Math.max(1, Math.round(canvas.width * scale));
  const height = Math.max(1, Math.round(canvas.height * scale));
  const source = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
  const thumb = document.createElement("canvas");
  thumb.width = width;
  thumb.height = height;
  const ctx = thumb.getContext("2d");
  const out = ctx.createImageData(width, height);
  for (let ty = 0; ty < height; ty++) {
    const y0 = Math.floor(ty / scale);
    const y1 = Math.min(canvas.height, Math.max(y0 + 1, Math.floor((ty + 1) / scale)));
    for (let tx = 0; tx < width; tx++) {
      const x0 = Math.floor(tx / scale);
      const x1 = Math.min(canvas.width, Math.max(x0 + 1, Math.floor((tx + 1) / scale)));
      let best = -1;
      let bestAlpha = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const i = (y * canvas.width + x) * 4;
          if (source[i + 3] > bestAlpha) { bestAlpha = source[i + 3]; best = i; }
        }
      }
      if (best < 0) continue;
      const o = (ty * width + tx) * 4;
      out.data[o] = source[best];
      out.data[o + 1] = source[best + 1];
      out.data[o + 2] = source[best + 2];
      out.data[o + 3] = bestAlpha;
    }
  }
  ctx.putImageData(out, 0, 0);
  const dataUrl = thumb.toDataURL("image/png");
  return dataUrl.slice(dataUrl.indexOf(",") + 1);
}

function signatureSaveCanvasAsModel(canvas, name) {
  const dataUrl = canvas.toDataURL("image/png");
  const now = new Date().toISOString();
  const item = {
    id: crypto.randomUUID(),
    name,
    source: "digitized",
    imageData: dataUrl.slice(dataUrl.indexOf(",") + 1),
    imageMime: "image/png",
    thumbnailData: signatureStrokeThumbnail(canvas, 240),
    createdAt: now,
    updatedAt: now
  };
  state.savedSignatures = state.savedSignatures || [];
  state.savedSignatures.unshift(item);
  return item;
}

async function signatureSaveAndShow(canvas, name, button) {
  if (!name) return showAppAlert("Digite um nome para o modelo.", { type: "warning" });
  button.disabled = true;
  try {
    const item = signatureSaveCanvasAsModel(canvas, name);
    await window.persistStateNow();
    savedSignatureSelectedId = item.id;
    renderSavedSignaturesGallery();
    signatureSetTab("saved");
    showAppAlert(`Modelo "${name}" salvo em Meus modelos.`, { type: "success" });
  } catch (error) {
    console.error("Falha ao salvar modelo de assinatura:", error);
    showAppAlert(error.message || "Não foi possível salvar o modelo.", { type: "error" });
  } finally {
    button.disabled = false;
  }
}

function signatureDownloadCanvas(canvas, name) {
  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${name || "assinatura"}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }, "image/png");
}

// Salvar o que foi escrito com fonte como modelo (antes so dava pra exportar).
function signatureFontSave() {
  const preview = document.getElementById("signaturePreviewCanvas");
  if (preview.width <= 1 || preview.height <= 1) return;
  const nameInput = document.getElementById("signatureFontSaveName");
  const name = nameInput.value.trim() || document.getElementById("signatureTextInput").value.trim();
  const copy = document.createElement("canvas");
  copy.width = preview.width;
  copy.height = preview.height;
  copy.getContext("2d").drawImage(preview, 0, 0);
  signatureSaveAndShow(extrasTrimTransparentEdges(copy), name, document.getElementById("signatureFontSaveButton"))
    .then(() => { nameInput.value = ""; });
}

// ---------- Carregar modelo: limpeza de assinatura feita em papel ----------
const SIGNATURE_COPY_MAX_DIMENSION = 1600;
const SIGNATURE_COPY_ERASE_HISTORY = 15;
const SIGNATURE_COPY_DEFAULTS = { threshold: 50, dust: 15, thickness: 0, slant: 0, rotation: 0, width: 100 };
let signatureCopy = null;
let signatureCopyColor = "original";
let signatureCopyEraserActive = false;
let signatureCopyRenderQueued = false;

// Media em janela deslizante (O(n) independente do raio) - o fundo do papel precisa
// de um raio grande, e a versao O(n*raio) ficaria lenta demais no celular.
function signatureSlidingMean(values, width, height, radius) {
  const tmp = new Float32Array(values.length);
  const out = new Float32Array(values.length);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let sum = 0;
    let count = 0;
    for (let x = 0; x <= Math.min(radius, width - 1); x++) { sum += values[row + x]; count++; }
    for (let x = 0; x < width; x++) {
      tmp[row + x] = sum / count;
      const add = x + radius + 1;
      const remove = x - radius;
      if (add < width) { sum += values[row + add]; count++; }
      if (remove >= 0) { sum -= values[row + remove]; count--; }
    }
  }
  for (let x = 0; x < width; x++) {
    let sum = 0;
    let count = 0;
    for (let y = 0; y <= Math.min(radius, height - 1); y++) { sum += tmp[y * width + x]; count++; }
    for (let y = 0; y < height; y++) {
      out[y * width + x] = sum / count;
      const add = y + radius + 1;
      const remove = y - radius;
      if (add < height) { sum += tmp[add * width + x]; count++; }
      if (remove >= 0) { sum -= tmp[remove * width + x]; count--; }
    }
  }
  return out;
}

// Maximo local (separavel): "apaga" o traco escuro e deixa so o papel, pra estimar
// a cor do fundo em cada regiao da foto (sombra, luz desigual, papel amarelado).
function signatureLocalMax(values, width, height, radius) {
  const tmp = new Float32Array(values.length);
  const out = new Float32Array(values.length);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      let max = 0;
      for (let k = Math.max(0, x - radius), end = Math.min(width - 1, x + radius); k <= end; k++) {
        if (values[row + k] > max) max = values[row + k];
      }
      tmp[row + x] = max;
    }
  }
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) {
      let max = 0;
      for (let k = Math.max(0, y - radius), end = Math.min(height - 1, y + radius); k <= end; k++) {
        if (tmp[k * width + x] > max) max = tmp[k * width + x];
      }
      out[y * width + x] = max;
    }
  }
  return out;
}

// Remove manchas pelo TAMANHO (grupos de pixels conectados menores que minArea), nao
// por voto de vizinhos - o despeckle antigo (maioria 3x3) apagava traco fino de
// caneta, que tem 1-2px de largura; um traco longo nunca e "pequeno", por mais fino.
function signatureRemoveSmallComponents(alpha, width, height, minArea) {
  if (minArea <= 1) return;
  const total = width * height;
  const visited = new Uint8Array(total);
  const stack = new Int32Array(total);
  const members = new Int32Array(total);
  for (let start = 0; start < total; start++) {
    if (visited[start] || alpha[start] < 40) continue;
    let top = 0;
    let count = 0;
    stack[top++] = start;
    visited[start] = 1;
    while (top) {
      const p = stack[--top];
      members[count++] = p;
      const x = p % width;
      const y = (p - x) / width;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const q = ny * width + nx;
          if (!visited[q] && alpha[q] >= 40) {
            visited[q] = 1;
            stack[top++] = q;
          }
        }
      }
    }
    if (count < minArea) for (let i = 0; i < count; i++) alpha[members[i]] = 0;
  }
  // Restos muito fracos que nao fazem parte de nenhum traco (halo de papel) somem.
  for (let p = 0; p < total; p++) if (alpha[p] < 40 && !visited[p]) alpha[p] = 0;
}

// Limpeza adaptativa: compara cada pixel com o papel AO REDOR dele (nao com um unico
// limiar da imagem toda), entao sombra de celular e luz desigual nao apagam o traco.
function signatureCleanAlpha(data, width, height, threshold, dust) {
  const total = width * height;
  const luminance = new Float32Array(total);
  const sourceAlpha = new Uint8ClampedArray(total);
  let opaque = 0;
  for (let p = 0, i = 0; p < total; p++, i += 4) {
    sourceAlpha[p] = data[i + 3];
    luminance[p] = sourceAlpha[p] < 128 ? 255 : 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    if (sourceAlpha[p] >= 128) opaque++;
  }
  const alpha = new Uint8ClampedArray(total);
  if (opaque < total * 0.05) {
    // Ja e um recorte transparente (sem papel pra comparar) - so tira a poeira.
    alpha.set(sourceAlpha);
  } else {
    const longSide = Math.max(width, height);
    const paperMax = signatureLocalMax(luminance, width, height, Math.max(3, Math.round(longSide / 160)));
    const paper = signatureSlidingMean(paperMax, width, height, Math.max(6, Math.round(longSide / 50)));
    // threshold 0..100: mais alto = aceita tracos mais claros (contraste menor).
    const minContrast = 0.04 + (1 - threshold / 100) * 0.3;
    const band = 0.06;
    for (let p = 0; p < total; p++) {
      const contrast = (paper[p] - luminance[p]) / Math.max(paper[p], 24);
      const value = ((contrast - (minContrast - band / 2)) / band) * 255;
      alpha[p] = Math.min(extrasClamp(Math.round(value), 0, 255), sourceAlpha[p]);
    }
  }
  if (dust > 0) signatureRemoveSmallComponents(alpha, width, height, Math.round((dust / 100) ** 2 * total * 0.0015) + 2);
  return alpha;
}

function signatureMorphology(alpha, width, height, steps) {
  let current = alpha;
  const grow = steps > 0;
  for (let step = 0; step < Math.abs(steps); step++) {
    const next = new Uint8ClampedArray(current.length);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let value = grow ? 0 : 255;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= height) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= width) continue;
            const v = current[ny * width + nx];
            if (grow ? v > value : v < value) value = v;
          }
        }
        next[y * width + x] = value;
      }
    }
    current = next;
  }
  return current;
}

function signatureCopyValue(id) {
  return Number(document.getElementById(id).value);
}

function signatureCopyComputeAlpha() {
  const { source } = signatureCopy;
  const cleanEnabled = document.getElementById("signatureCopyCleanEnabled").checked;
  const threshold = signatureCopyValue("signatureCopyThreshold");
  const dust = signatureCopyValue("signatureCopyDust");
  const key = `${cleanEnabled}|${threshold}|${dust}`;
  if (signatureCopy.cleanKey === key) return signatureCopy.cleanAlpha;
  const data = source.getContext("2d").getImageData(0, 0, source.width, source.height).data;
  let alpha;
  if (cleanEnabled) {
    alpha = signatureCleanAlpha(data, source.width, source.height, threshold, dust);
  } else {
    alpha = new Uint8ClampedArray(source.width * source.height);
    for (let p = 0; p < alpha.length; p++) alpha[p] = data[p * 4 + 3];
  }
  signatureCopy.cleanKey = key;
  signatureCopy.cleanAlpha = alpha;
  signatureCopy.sourceData = data;
  return alpha;
}

// Etapa 1: limpeza + borracha + espessura + cor, no tamanho original (sem
// transformacao) - e o que a borracha mostra, pra o toque cair no pixel certo.
function signatureCopyStageCanvas() {
  const { source, eraseMask } = signatureCopy;
  const width = source.width;
  const height = source.height;
  let alpha = new Uint8ClampedArray(signatureCopyComputeAlpha());
  for (let p = 0; p < alpha.length; p++) if (eraseMask[p]) alpha[p] = 0;
  const thickness = signatureCopyValue("signatureCopyThickness");
  if (thickness) alpha = signatureMorphology(alpha, width, height, thickness);
  const data = signatureCopy.sourceData;
  const out = new ImageData(width, height);
  const fixedColor = signatureCopyColor === "original" ? null : hexToRgb(signatureCopyColor);
  for (let p = 0, i = 0; p < alpha.length; p++, i += 4) {
    out.data[i] = fixedColor ? fixedColor.r : data[i];
    out.data[i + 1] = fixedColor ? fixedColor.g : data[i + 1];
    out.data[i + 2] = fixedColor ? fixedColor.b : data[i + 2];
    out.data[i + 3] = alpha[p];
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d").putImageData(out, 0, 0);
  return canvas;
}

// Etapa 2: inclinacao, rotacao e largura, recortado justo no traco.
function signatureCopyFinalCanvas() {
  const stage = signatureCopyStageCanvas();
  const slant = signatureCopyValue("signatureCopySlant");
  const rotation = signatureCopyValue("signatureCopyRotation");
  const widthScale = signatureCopyValue("signatureCopyWidth") / 100;
  const matrix = new DOMMatrix().rotate(rotation).skewX(slant).scale(widthScale, 1);
  const corners = [[0, 0], [stage.width, 0], [0, stage.height], [stage.width, stage.height]]
    .map(([x, y]) => matrix.transformPoint(new DOMPoint(x, y)));
  const minX = Math.min(...corners.map((pt) => pt.x));
  const minY = Math.min(...corners.map((pt) => pt.y));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.ceil(Math.max(...corners.map((pt) => pt.x)) - minX));
  canvas.height = Math.max(1, Math.ceil(Math.max(...corners.map((pt) => pt.y)) - minY));
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.setTransform(matrix.a, matrix.b, matrix.c, matrix.d, matrix.e - minX, matrix.f - minY);
  ctx.drawImage(stage, 0, 0);
  return extrasTrimTransparentEdges(canvas, 10, 0.04);
}

function hexToRgb(hex) {
  const value = String(hex || "").replace("#", "");
  const full = value.length === 3 ? value.split("").map((c) => c + c).join("") : value.padEnd(6, "0");
  return { r: parseInt(full.slice(0, 2), 16), g: parseInt(full.slice(2, 4), 16), b: parseInt(full.slice(4, 6), 16) };
}

function signatureCopyRenderNow() {
  signatureCopyRenderQueued = false;
  if (!signatureCopy) return;
  const result = signatureCopyEraserActive ? signatureCopyStageCanvas() : signatureCopyFinalCanvas();
  const display = document.getElementById("signatureCopyCanvas");
  display.width = result.width;
  display.height = result.height;
  const ctx = display.getContext("2d");
  ctx.clearRect(0, 0, display.width, display.height);
  ctx.drawImage(result, 0, 0);
}

function signatureCopyScheduleRender() {
  if (signatureCopyRenderQueued) return;
  signatureCopyRenderQueued = true;
  requestAnimationFrame(signatureCopyRenderNow);
}

function signatureCopySetSliders(values) {
  Object.entries({
    signatureCopyThreshold: values.threshold,
    signatureCopyDust: values.dust,
    signatureCopyThickness: values.thickness,
    signatureCopySlant: values.slant,
    signatureCopyRotation: values.rotation,
    signatureCopyWidth: values.width
  }).forEach(([id, value]) => { if (value !== undefined) document.getElementById(id).value = value; });
}

function signatureCopySetColor(color) {
  signatureCopyColor = color;
  document.querySelectorAll("#signatureTabImage [data-signature-copy-color]").forEach((button) => {
    button.classList.toggle("active", button.dataset.signatureCopyColor === color);
  });
}

function signatureCopySetEraser(active) {
  signatureCopyEraserActive = Boolean(active && signatureCopy);
  const button = document.getElementById("signatureCopyEraserButton");
  button.classList.toggle("active", signatureCopyEraserActive);
  button.setAttribute("aria-pressed", signatureCopyEraserActive ? "true" : "false");
  button.textContent = signatureCopyEraserActive ? "Concluir borracha" : "Borracha (riscos e manchas)";
  document.getElementById("signatureCopyEraserSizeGroup").classList.toggle("hidden", !signatureCopyEraserActive);
  document.getElementById("signatureCopyEraserUndoButton").classList.toggle("hidden", !signatureCopyEraserActive || !signatureCopy?.eraseHistory.length);
  document.getElementById("signatureCopyCanvas").classList.toggle("signature-copy-erasing", signatureCopyEraserActive);
  signatureCopyScheduleRender();
}

function signatureCopyReset() {
  signatureCopy = null;
  signatureCopySetEraser(false);
  document.getElementById("signatureCopyPick").classList.remove("hidden");
  document.getElementById("signatureCopyWork").classList.add("hidden");
  document.getElementById("signatureCopyFileInput").value = "";
}

async function signatureCopyLoadBlob(blob, { mode, name = "" }) {
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, SIGNATURE_COPY_MAX_DIMENSION / Math.max(bitmap.width, bitmap.height));
  const source = document.createElement("canvas");
  source.width = Math.max(1, Math.round(bitmap.width * scale));
  source.height = Math.max(1, Math.round(bitmap.height * scale));
  source.getContext("2d").drawImage(bitmap, 0, 0, source.width, source.height);
  signatureCopy = { source, mode, eraseMask: new Uint8Array(source.width * source.height), eraseHistory: [], cleanKey: null, cleanAlpha: null, sourceData: null };
  signatureCopySetSliders(SIGNATURE_COPY_DEFAULTS);
  signatureCopySetColor("original");
  // Modelo salvo ja e transparente - comeca sem limpeza (variacao). Foto comeca limpando.
  document.getElementById("signatureCopyCleanEnabled").checked = mode === "photo";
  document.getElementById("signatureCopyCleanControls").classList.toggle("signature-copy-disabled", mode !== "photo");
  document.getElementById("signatureCopyTitle").textContent = mode === "model"
    ? `Variação de "${name}": ajuste a aparência e salve como um novo modelo.`
    : "Ajuste a limpeza até sobrar só a assinatura. Use a borracha para riscos e manchas que ficarem.";
  document.getElementById("signatureCopyName").value = mode === "model" ? `${name} (variação)` : "";
  signatureCopySetEraser(false);
  document.getElementById("signatureCopyPick").classList.add("hidden");
  document.getElementById("signatureCopyWork").classList.remove("hidden");
  signatureCopyScheduleRender();
}

async function signatureCopyHandleFile(file) {
  if (!file) return;
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return showAppAlert("Escolha uma imagem PNG, JPG ou WEBP.", { type: "warning" });
  if (file.size > 10 * 1024 * 1024) return showAppAlert("Imagem muito grande. O limite é 10MB.", { type: "warning" });
  try {
    await signatureCopyLoadBlob(file, { mode: "photo" });
  } catch (error) {
    console.error("Falha ao abrir imagem da assinatura:", error);
    showAppAlert("Não foi possível abrir esta imagem.", { type: "error" });
  }
}

function signatureCopyRandomVariation() {
  const random = (min, max) => min + Math.random() * (max - min);
  signatureCopySetSliders({
    slant: Math.round(random(-8, 8)),
    rotation: Math.round(random(-4, 4)),
    thickness: Math.round(random(-1, 1)),
    width: Math.round(random(90, 110))
  });
  signatureCopyScheduleRender();
}

function signatureCopyErasePoint(event) {
  const display = document.getElementById("signatureCopyCanvas");
  const rect = display.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const ratio = display.width / rect.width;
  const cx = (event.clientX - rect.left) * ratio;
  const cy = (event.clientY - rect.top) * (display.height / rect.height);
  const radius = (signatureCopyValue("signatureCopyEraserSize") / 2) * ratio;
  const { width, height } = signatureCopy.source;
  const mask = signatureCopy.eraseMask;
  for (let y = Math.max(0, Math.floor(cy - radius)), endY = Math.min(height - 1, Math.ceil(cy + radius)); y <= endY; y++) {
    for (let x = Math.max(0, Math.floor(cx - radius)), endX = Math.min(width - 1, Math.ceil(cx + radius)); x <= endX; x++) {
      if ((x - cx) ** 2 + (y - cy) ** 2 <= radius * radius) mask[y * width + x] = 1;
    }
  }
  signatureCopyScheduleRender();
}

function initializeSignatureCopyTools() {
  const dialog = document.getElementById("signatureDialog");
  if (!dialog) return;
  const fileInput = document.getElementById("signatureCopyFileInput");
  fileInput.addEventListener("change", () => signatureCopyHandleFile(fileInput.files?.[0]));
  ["signatureCopyThreshold", "signatureCopyDust", "signatureCopyThickness", "signatureCopySlant", "signatureCopyRotation", "signatureCopyWidth"]
    .forEach((id) => document.getElementById(id).addEventListener("input", signatureCopyScheduleRender));
  document.getElementById("signatureCopyCleanEnabled").addEventListener("change", (event) => {
    document.getElementById("signatureCopyCleanControls").classList.toggle("signature-copy-disabled", !event.target.checked);
    signatureCopyScheduleRender();
  });
  document.getElementById("signatureCopyColor").addEventListener("input", (event) => {
    signatureCopySetColor(event.target.value);
    signatureCopyScheduleRender();
  });
  document.getElementById("signatureCopySaveButton").addEventListener("click", () => {
    if (!signatureCopy) return;
    signatureSaveAndShow(signatureCopyFinalCanvas(), document.getElementById("signatureCopyName").value.trim(), document.getElementById("signatureCopySaveButton"));
  });
  document.getElementById("signatureFontSaveButton").addEventListener("click", signatureFontSave);

  const display = document.getElementById("signatureCopyCanvas");
  let erasing = false;
  display.addEventListener("pointerdown", (event) => {
    if (!signatureCopyEraserActive || !signatureCopy) return;
    event.preventDefault();
    signatureCopy.eraseHistory.push(new Uint8Array(signatureCopy.eraseMask));
    if (signatureCopy.eraseHistory.length > SIGNATURE_COPY_ERASE_HISTORY) signatureCopy.eraseHistory.shift();
    document.getElementById("signatureCopyEraserUndoButton").classList.remove("hidden");
    erasing = true;
    display.setPointerCapture(event.pointerId);
    signatureCopyErasePoint(event);
  });
  display.addEventListener("pointermove", (event) => { if (erasing) signatureCopyErasePoint(event); });
  const stop = () => { erasing = false; };
  display.addEventListener("pointerup", stop);
  display.addEventListener("pointercancel", stop);

  dialog.addEventListener("click", (event) => {
    const tabButton = event.target.closest("[data-signature-tab]");
    if (tabButton) {
      signatureSetTab(tabButton.dataset.signatureTab);
      return;
    }
    if (event.target.closest("#signatureCopyPickButton") || event.target.closest("#signatureCopyChangeButton")) {
      fileInput.click();
      return;
    }
    const colorButton = event.target.closest("[data-signature-copy-color]");
    if (colorButton) {
      signatureCopySetColor(colorButton.dataset.signatureCopyColor);
      signatureCopyScheduleRender();
      return;
    }
    if (!signatureCopy) return;
    if (event.target.closest("#signatureCopyEraserButton")) {
      signatureCopySetEraser(!signatureCopyEraserActive);
      return;
    }
    if (event.target.closest("#signatureCopyEraserUndoButton")) {
      const previous = signatureCopy.eraseHistory.pop();
      if (previous) signatureCopy.eraseMask = previous;
      document.getElementById("signatureCopyEraserUndoButton").classList.toggle("hidden", !signatureCopy.eraseHistory.length);
      signatureCopyScheduleRender();
      return;
    }
    if (event.target.closest("#signatureCopyRandomButton")) {
      signatureCopyRandomVariation();
      return;
    }
    if (event.target.closest("#signatureCopyResetButton")) {
      signatureCopySetSliders({ thickness: 0, slant: 0, rotation: 0, width: 100 });
      signatureCopySetColor("original");
      signatureCopyScheduleRender();
      return;
    }
    if (event.target.closest("#signatureCopyDownloadButton")) {
      signatureDownloadCanvas(signatureCopyFinalCanvas(), document.getElementById("signatureCopyName").value.trim());
      return;
    }
    if (event.target.closest("#signatureCopyAddToEditorButton")) {
      signatureCopyFinalCanvas().toBlob(async (blob) => {
        if (!blob) return;
        try {
          await signaturePlaceImageInEditor(blob);
          dialog.close();
          showAppAlert("Assinatura adicionada ao editor.", { type: "success" });
        } catch (error) {
          console.error("Falha ao usar assinatura no editor:", error);
          showAppAlert("Não foi possível adicionar a assinatura ao editor.", { type: "error" });
        }
      }, "image/png");
    }
  });
}

function openSavedSignaturesDialog() {
  openSignatureDialog("saved");
}

function initializeSavedSignaturesTools() {
  const dialog = document.getElementById("signatureDialog");
  if (!dialog) return;
  dialog.addEventListener("click", (event) => {
    if (event.target.closest("#savedSignatureAddNewButton")) {
      savedSignatureAddNew();
      return;
    }
    if (event.target.closest("#savedSignatureVariationButton")) {
      savedSignatureCreateVariation();
      return;
    }
    const card = event.target.closest("[data-saved-signature]");
    if (card) {
      savedSignatureSelect(card.dataset.savedSignature);
      return;
    }
    if (event.target.closest("#savedSignatureUseForGenerationButton")) {
      savedSignatureUseForGeneration();
      return;
    }
    if (event.target.closest("#savedSignatureRenameButton")) {
      savedSignatureStartRename();
      return;
    }
    if (event.target.closest("#savedSignatureRenameConfirmButton")) {
      savedSignatureConfirmRename();
      return;
    }
    if (event.target.closest("#savedSignatureRenameCancelButton")) {
      document.getElementById("savedSignatureRenameRow").classList.add("hidden");
      return;
    }
    if (event.target.closest("#savedSignatureDeleteButton")) {
      savedSignatureDelete();
      return;
    }
    if (event.target.closest("#savedSignatureDownloadButton")) {
      savedSignatureDownload();
      return;
    }
    if (event.target.closest("#savedSignatureAddToEditorButton")) {
      savedSignatureAddToEditor();
    }
  });
  document.getElementById("savedSignatureRenameInput").addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    savedSignatureConfirmRename();
  });
}

function initializeExtrasTools() {
  if (!document.getElementById("extrasDropzone")) return;

  initializeExtrasFabricLayer();

  // Dropzone / file input / drag-drop. Delegado em document em vez de preso
  // ao no especifico - sobrevive independente de quem renderizou o DOM
  // (vanilla ou React), ja que so um dropzone fica visivel/interativo por vez.
  document.addEventListener("click", (event) => {
    if (event.target.closest("#extrasDropzone")) document.getElementById("extrasFileInput")?.click();
  });
  document.addEventListener("keydown", (event) => {
    if (!event.target.closest("#extrasDropzone")) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      document.getElementById("extrasFileInput")?.click();
    }
  });
  document.addEventListener("change", (event) => {
    if (event.target.id !== "extrasFileInput") return;
    const file = event.target.files?.[0];
    event.target.value = "";
    extrasHandlePickedFile(file);
  });
  ["dragenter", "dragover"].forEach((eventName) => {
    document.addEventListener(eventName, (event) => {
      const dropzone = event.target.closest("#extrasDropzone");
      if (!dropzone) return;
      event.preventDefault();
      dropzone.classList.add("dragover");
    });
  });
  ["dragleave", "drop"].forEach((eventName) => {
    document.addEventListener(eventName, (event) => {
      const dropzone = event.target.closest("#extrasDropzone");
      if (!dropzone) return;
      event.preventDefault();
      dropzone.classList.remove("dragover");
    });
  });
  document.addEventListener("drop", (event) => {
    if (!event.target.closest("#extrasDropzone")) return;
    const file = event.dataTransfer?.files?.[0];
    extrasHandlePickedFile(file);
  });

  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-extras-preview-action]");
    if (!button) return;
    if (button.dataset.extrasPreviewAction === "edit") extrasProceedEdit();
    else if (button.dataset.extrasPreviewAction === "remove-bg") extrasProceedRemoveBg();
    else if (button.dataset.extrasPreviewAction === "generate-handwriting") {
      document.getElementById("extrasPreviewActions").classList.add("hidden");
      document.getElementById("extrasHandwritingForm").classList.remove("hidden");
      document.getElementById("extrasHandwritingText").focus();
    } else if (button.dataset.extrasPreviewAction === "cancel") {
      extrasCancelPreview();
    }
  });

  document.addEventListener("click", (event) => {
    if (event.target.closest("#extrasHandwritingCancelButton")) {
      document.getElementById("extrasHandwritingForm").classList.add("hidden");
      document.getElementById("extrasPreviewActions").classList.remove("hidden");
      document.getElementById("extrasHandwritingText").value = "";
    } else if (event.target.closest("#extrasHandwritingGenerateButton")) {
      extrasProceedGenerateHandwriting();
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.target.id !== "extrasHandwritingText" || event.key !== "Enter") return;
    event.preventDefault();
    extrasProceedGenerateHandwriting();
  });

  document.addEventListener("click", (event) => {
    if (event.target.closest("#extrasSaveSignatureButton")) extrasShowSaveSignatureForm(true);
    else if (event.target.closest("#extrasSaveSignatureCancelButton")) extrasShowSaveSignatureForm(false);
    else if (event.target.closest("#extrasSaveSignatureConfirmButton")) extrasConfirmSaveSignature();
  });
  document.addEventListener("keydown", (event) => {
    if (event.target.id !== "extrasSaveSignatureName" || event.key !== "Enter") return;
    event.preventDefault();
    extrasConfirmSaveSignature();
  });

  document.addEventListener("input", (event) => {
    if (event.target.id !== "extrasSensitivity") return;
    extrasSensitivity = Number(event.target.value);
    extrasRenderSensitivityPreview();
  });

  // Canvas bruto e cursor do pincel: nao precisam de delegacao - fazem parte
  // da "ilha" de canvas Fabric que a Fase 19c adota/realoca sem recriar, entao
  // o mesmo no (e os mesmos listeners presos a ele) sobrevive intacto.
  const canvas = document.getElementById("extrasCanvas");
  canvas.addEventListener("pointerdown", extrasPointerDown);
  canvas.addEventListener("pointermove", extrasPointerMove);
  canvas.addEventListener("pointermove", (event) => {
    extrasLastCursorEvent = event;
    extrasUpdateBrushCursor(event);
  });
  canvas.addEventListener("pointerenter", (event) => {
    extrasLastCursorEvent = event;
    extrasUpdateBrushCursor(event);
  });
  canvas.addEventListener("pointerleave", () => {
    document.getElementById("extrasBrushCursor").classList.add("hidden");
  });
  window.addEventListener("pointerup", extrasPointerUp);

  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-extras-tool]");
    if (!button) return;
    extrasSelectTool(button.dataset.extrasTool);
  });

  document.addEventListener("input", (event) => {
    if (event.target.id !== "extrasBrushSize") return;
    extrasState.brushSize = Number(event.target.value);
    if (extrasLastCursorEvent) extrasUpdateBrushCursor(extrasLastCursorEvent);
    if (extrasFabricCanvas?.freeDrawingBrush) extrasFabricCanvas.freeDrawingBrush.width = extrasState.brushSize;
  });

  document.addEventListener("input", (event) => {
    if (event.target.id !== "extrasOpacity") return;
    extrasState.opacity = Number(event.target.value);
  });

  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-extras-tip-shape]");
    if (!button) return;
    extrasState.tipShape = button.dataset.extrasTipShape;
    document.querySelectorAll("#extrasTipShapeOptions button").forEach((btn) => btn.classList.toggle("active", btn === button));
    if (extrasLastCursorEvent) extrasUpdateBrushCursor(extrasLastCursorEvent);
  });

  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-extras-fill]");
    if (!button) return;
    extrasState.shapeFill = button.dataset.extrasFill;
    document.querySelectorAll("#extrasFillOptions button").forEach((btn) => btn.classList.toggle("active", btn === button));
    extrasBeginLiveEdit();
    extrasApplyToSelection((obj) => { if (obj.type === "rect" || obj.type === "ellipse") obj.set({ fill: extrasState.shapeFill === "filled" ? extrasState.drawColor : "" }); });
  });

  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-extras-draw-color]");
    if (!button) return;
    extrasBeginLiveEdit();
    extrasSetDrawColor(button.dataset.extrasDrawColor);
  });
  extrasWireGestureInput("extrasDrawColorInput", (value) => extrasSetDrawColor(value));

  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-extras-stroke-color]");
    if (!button) return;
    extrasBeginLiveEdit();
    extrasSetStrokeColor(button.dataset.extrasStrokeColor);
  });
  extrasWireGestureInput("extrasStrokeColorInput", (value) => extrasSetStrokeColor(value));
  extrasWireGestureInput("extrasStrokeWidth", (value) => extrasSetStrokeWidth(Number(value)));
  extrasWireGestureInput("extrasTextSize", (value) => {
    extrasApplyToSelection((obj) => { if (obj.type === "textbox") obj.set({ fontSize: Number(value) }); });
  });

  document.addEventListener("change", (event) => {
    if (event.target.id !== "extrasFontFamily") return;
    extrasBeginLiveEdit();
    extrasSetFontFamily(event.target.value);
  });

  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-extras-text-style]");
    if (!button) return;
    extrasToggleTextStyle(button.dataset.extrasTextStyle);
  });

  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-extras-bg]");
    if (!button) return;
    extrasSetBackground(button.dataset.extrasBg);
  });
  document.addEventListener("input", (event) => {
    if (event.target.id !== "extrasBackgroundColorInput") return;
    extrasSetBackground(event.target.value);
  });

  document.addEventListener("click", (event) => {
    if (!event.target.closest('[data-extras-action="background-image-upload"]')) return;
    document.getElementById("extrasBackgroundImageInput")?.click();
  });
  document.addEventListener("change", (event) => {
    if (event.target.id !== "extrasBackgroundImageInput") return;
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) {
      showAppAlert("Envie uma imagem PNG, JPG ou WEBP.", { type: "warning" });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => extrasSetBackgroundImage(reader.result);
    reader.readAsDataURL(file);
  });

  document.addEventListener("input", (event) => {
    if (["extrasBrightness", "extrasContrast", "extrasSaturate", "extrasHue", "extrasBlur"].includes(event.target.id)) {
      extrasPreviewAdjust();
    }
  });

  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-extras-filter]");
    if (!button) return;
    extrasApplyFilterPreset(button.dataset.extrasFilter);
  });

  document.addEventListener("click", (event) => {
    const styleButton = event.target.closest("[data-extras-frame-style]");
    const colorButton = event.target.closest("[data-extras-frame-color]");
    if (styleButton) extrasSetFrameStyle(styleButton.dataset.extrasFrameStyle);
    else if (colorButton) extrasSetFrameColor(colorButton.dataset.extrasFrameColor);
  });
  document.addEventListener("input", (event) => {
    if (event.target.id !== "extrasFrameColorInput") return;
    extrasSetFrameColor(event.target.value);
  });

  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-extras-sticker]");
    if (!button) return;
    extrasInsertSticker(button.dataset.extrasSticker);
  });

  document.addEventListener("click", (event) => {
    const button = event.target.closest("#extras [data-extras-action]");
    if (!button) return;
    extrasHandleAction(button.dataset.extrasAction);
  });

  // Overlay/handles de recorte: tambem fazem parte da "ilha" de canvas
  // persistente (ver Fase 19c) - sem necessidade de delegacao.
  extrasInitCropHandlers();
  window.addEventListener("resize", () => {
    if (extrasState.cropping) extrasExitCropMode();
    if (!document.getElementById("extrasEditorPanel")?.classList.contains("hidden")) {
      extrasApplyZoomStyle();
    }
  });

  document.addEventListener("keydown", (event) => {
    if (!document.getElementById("extras")?.classList.contains("active")) return;
    if (document.getElementById("extrasEditorPanel")?.classList.contains("hidden")) return;
    if (event.key === "Escape" && extrasState.colorPickTarget) {
      extrasState.colorPickTarget = null;
      extrasSyncToolOptionsVisibility();
      return;
    }
    const activeTag = document.activeElement?.tagName;
    // A edicao inline de texto do Fabric usa um <textarea> escondido pra capturar
    // digitacao - o mesmo guard de "typingInField" ja cobre isso, sem checagem extra.
    const typingInField = activeTag === "INPUT" || activeTag === "SELECT" || activeTag === "TEXTAREA";
    const fabricSelected = extrasSelectedFabricObject();
    if (!typingInField && (event.key === "Delete" || event.key === "Backspace")) {
      if (fabricSelected) {
        event.preventDefault();
        extrasPushUndo();
        extrasFabricCanvas.remove(fabricSelected);
        extrasFabricCanvas.requestRenderAll();
        return;
      }
    }
    if (!typingInField && ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) {
      const step = event.shiftKey ? 10 : 1;
      const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
      const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
      if (fabricSelected) {
        event.preventDefault();
        if (!event.repeat) extrasPushUndo();
        fabricSelected.set({ left: fabricSelected.left + dx, top: fabricSelected.top + dy });
        fabricSelected.setCoords();
        extrasFabricCanvas.requestRenderAll();
        return;
      }
    }
    if (!(event.ctrlKey || event.metaKey)) return;
    const key = event.key.toLowerCase();
    if (key === "z" && event.shiftKey) {
      event.preventDefault();
      extrasRedo();
    } else if (key === "z") {
      event.preventDefault();
      extrasUndo();
    } else if (key === "y") {
      event.preventDefault();
      extrasRedo();
    }
  });

  document.addEventListener("paste", (event) => {
    if (!document.getElementById("extras")?.classList.contains("active")) return;
    if (document.getElementById("extrasUploadPanel")?.classList.contains("hidden")) return;
    const items = event.clipboardData?.items;
    if (!items) return;
    const imageItem = [...items].find((item) => item.type.startsWith("image/"));
    if (!imageItem) return;
    event.preventDefault();
    extrasHandlePickedFile(imageItem.getAsFile());
  });

  extrasSyncToolOptionsVisibility();
}

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js?v=325").then((registration) => registration.update());
}
updateSoundAlertButton();
updatePushToggleButton();
initializeExtrasTools();
initializeReportsTools();
initializeSignatureTools();
initializeSavedSignaturesTools();
initializeSignatureCopyTools();
render();
window.addEventListener("app-authenticated", (event) => {
  const user = event.detail?.user;
  currentAdminName = user?.user_metadata?.name
    || user?.user_metadata?.full_name
    || user?.email?.split("@")[0]
    || "Administrador";
  initializeRemoteState();
  refreshPushSubscriptionIfEnabled();
});
window.addEventListener("hashchange", applyNotificationDeepLink);
window.addEventListener("focus", () => refreshRemoteState());
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") refreshRemoteState();
  else window.dataStore?.flushSave?.();
});
document.getElementById("refreshDataButton")?.addEventListener("click", async () => {
  const button = document.getElementById("refreshDataButton");
  if (button.disabled) return;
  button.disabled = true;
  button.classList.add("spinning");
  const ok = await refreshRemoteState(true);
  button.disabled = false;
  button.classList.remove("spinning");
  if (ok) showToast("Dados atualizados.");
});
