const CACHE = "gestor-servicos-v353";
const ASSETS = [
  "./",
  "index.html",
  "cliente.html",
  "logo.svg",
  "icon-192.png",
  "icon-512.png",
  "styles.css?v=180",
  "fonts/PlexSans-Variable.woff2",
  "fonts/PlexMono-Medium.woff2",
  "cliente.css?v=27",
  "config.js?v=31",
  "auth.js?v=30",
  "data.js?v=61",
  "app.js?v=279",
  "supplier.js?v=83",
  "react/dashboard.js?v=11",
  "react/dashboard.css?v=11",
  "react/payments.js?v=4",
  "react/payments.css?v=4",
  "react/billing.js?v=4",
  "react/billing.css?v=4",
  "react/financeSummary.js?v=3",
  "react/financeSummary.css?v=3",
  "react/clients.js?v=4",
  "react/clients.css?v=4",
  "react/catalog.js?v=4",
  "react/catalog.css?v=4",
  "react/services.js?v=6",
  "react/services.css?v=6",
  "react/requests.js?v=1",
  "react/requests.css?v=1",
  "react/supplierRecords.js?v=1",
  "react/supplierRecords.css?v=1",
  "react/supplierEntries.js?v=2",
  "react/supplierEntries.css?v=2",
  "react/supplierAccess.js?v=1",
  "react/supplierAccess.css?v=1",
  "react/supplierPayables.js?v=1",
  "react/supplierPayables.css?v=1",
  "react/supplierPayments.js?v=1",
  "react/supplierPayments.css?v=1",
  "react/supplierDashboard.js?v=1",
  "react/supplierDashboard.css?v=1",
  "react/paymentMethods.js?v=1",
  "react/paymentMethods.css?v=1",
  "react/reports.js?v=2",
  "react/reports.css?v=2",
  "react/settings.js?v=1",
  "react/settings.css?v=1",
  "react/help.js?v=1",
  "react/help.css?v=1",
  "react/extras.js?v=3",
  "react/extras.css?v=3",
  "fornecedor.html",
  "fornecedor.css?v=28",
  "fornecedor.js?v=32",
  "react/fornecedor.js?v=2",
  "react/fornecedor.css?v=2",
  "cliente.js?v=35",
  "react/cliente.js?v=1",
  "react/cliente.css?v=1",
  "react/serviceEntry.js?v=2",
  "react/serviceEntry.css?v=2",
  "react/adminDialogs.js?v=11",
  "react/adminDialogs.css?v=11",
  "acompanhamento.html",
  "acompanhamento.css?v=38",
  "acompanhamento.js?v=52",
  "react/acompanhamento.js?v=3",
  "react/acompanhamento.css?v=3",
  "manifest.webmanifest?v=2"
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  // So intercepta GET - deixar POST/PUT/DELETE passar direto evita um bug conhecido
  // de service worker no Safari/WebKit mobile que corrompe o corpo (FormData/JSON) de
  // requisicoes nao-GET quando repassadas via fetch(event.request) - foi a causa real
  // do erro "Failed to parse body as FormData" no upload de imagem do Extras no celular.
  if (event.request.method !== "GET") return;
  // Modelo de IA da remocao de fundo (Extras, ~44-88MB) vem do Hugging Face e ja e
  // guardado pelo proprio transformers.js no cache dele - nao duplicar aqui.
  const host = new URL(event.request.url).hostname;
  if (host.endsWith("huggingface.co") || host.endsWith("hf.co")) return;
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(event.request, copy));
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "Gestor de Serviços";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "",
      icon: "icon-192.png",
      badge: "icon-192.png",
      tag: data.tag || undefined,
      renotify: Boolean(data.tag),
      data: { url: data.url || "/" }
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data?.url || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (clientsList) => {
      for (const client of clientsList) {
        if ("focus" in client) {
          await client.focus();
          if ("navigate" in client) await client.navigate(url).catch(() => {});
          return;
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(url);
    })
  );
});
