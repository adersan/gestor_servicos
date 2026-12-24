(function () {
  function requireClient() {
    if (!window.supabaseClient) {
      throw new Error("Supabase ainda não foi inicializado.");
    }
    return window.supabaseClient;
  }

  // IDs que este aparelho confirmou existir no banco na última leitura/gravação bem-sucedida.
  // upsertState só apaga do banco um ID que já esteja aqui — assim, um registro criado por
  // OUTRO aparelho e ainda não visto por este (por causa do intervalo de atualização automática)
  // nunca é confundido com "foi excluído localmente" e apagado por engano.
  // null = ainda nao leu o banco nesta sessao (nao grava a semana as cegas).
  let lastRemotePeriodSettingsKey = null;
  const knownRemoteIds = {
    services: new Set(),
    payments: new Set(),
    supplierEntries: new Set(),
    billings: new Set(),
    paymentMethods: new Set(),
    supplierPayments: new Set(),
    supplierPayables: new Set(),
    supplierServices: new Set(),
    suppliers: new Set(),
    clients: new Set(),
    catalog: new Set(),
    signatureModels: new Set(),
    savedSignatures: new Set(),
    priceTableNames: new Set()
  };

  function rememberKnownIds(source) {
    knownRemoteIds.services = new Set((source.services || []).map((item) => item.id));
    knownRemoteIds.payments = new Set((source.payments || []).map((item) => item.id));
    knownRemoteIds.supplierEntries = new Set((source.supplierEntries || []).map((item) => item.id));
    knownRemoteIds.billings = new Set((source.billings || []).map((item) => item.id));
    knownRemoteIds.paymentMethods = new Set((source.paymentMethods || []).map((item) => item.id));
    knownRemoteIds.supplierPayments = new Set((source.supplierPayments || []).map((item) => item.id));
    knownRemoteIds.supplierPayables = new Set((source.supplierPayables || []).map((item) => item.id));
    knownRemoteIds.supplierServices = new Set((source.supplierServices || []).map((item) => item.id));
    knownRemoteIds.suppliers = new Set((source.suppliers || []).map((item) => item.id));
    knownRemoteIds.clients = new Set((source.clients || []).map((item) => item.id));
    knownRemoteIds.catalog = new Set((source.catalog || []).map((item) => item.id));
    knownRemoteIds.signatureModels = new Set((source.signatureModels || []).map((item) => item.id));
    knownRemoteIds.savedSignatures = new Set((source.savedSignatures || []).map((item) => item.id));
    knownRemoteIds.priceTableNames = new Set(source.priceTables || []);
  }

  // O Supabase/PostgREST limita cada resposta a um numero fixo de linhas (Max Rows do
  // projeto, por padrao 1000) - acima disso, o restante e descartado em silencio, sem erro.
  // Tabelas que so crescem com o uso diario (lancamentos, pagamentos, cobrancas) acabam
  // passando desse limite mais cedo ou mais tarde, e os registros mais antigos (a ordenacao
  // e sempre do mais recente pro mais antigo) somem da busca/relatorios sem ninguem perceber.
  // fetchAllPages percorre em paginas de ate FETCH_PAGE_SIZE linhas ate trazer tudo.
  const FETCH_PAGE_SIZE = 1000;

  async function fetchAllPages(buildQuery) {
    let from = 0;
    let rows = [];
    while (true) {
      const { data, error } = await buildQuery().range(from, from + FETCH_PAGE_SIZE - 1);
      if (error) return { data: null, error };
      rows = rows.concat(data || []);
      if (!data || data.length < FETCH_PAGE_SIZE) break;
      from += FETCH_PAGE_SIZE;
    }
    return { data: rows, error: null };
  }

  async function fetchAll() {
    const client = requireClient();
    const [
      priceTablesResult,
      clientsResult,
      catalogResult,
      pricesResult,
      entriesResult,
      paymentsResult,
      methodsResult,
      billingsResult,
      suppliersResult,
      supplierServicesResult,
      supplierEntriesResult,
      supplierPayablesResult,
      supplierPaymentsResult
    ] = await Promise.all([
      client.from("price_tables").select("*").eq("active", true).order("name"),
      client.from("clients").select("*").eq("active", true).order("name"),
      client.from("service_catalog").select("*").eq("active", true).order("name"),
      client.from("service_prices").select("*"),
      fetchAllPages(() => client.from("service_entries").select("*").order("service_date", { ascending: false }).order("id", { ascending: true })),
      fetchAllPages(() => client.from("payments").select("*").order("payment_date", { ascending: false }).order("id", { ascending: true })),
      client.from("payment_methods").select("*").order("created_at"),
      fetchAllPages(() => client.from("billings").select("*").order("created_at", { ascending: false }).order("id", { ascending: true })),
      client.from("suppliers").select("*").eq("active", true).order("name"),
      client.from("supplier_services").select("*").eq("active", true).order("name"),
      fetchAllPages(() => client.from("supplier_entries").select("*").order("service_date", { ascending: false }).order("id", { ascending: true })),
      fetchAllPages(() => client.from("supplier_payables").select("*").order("created_at", { ascending: false }).order("id", { ascending: true })),
      fetchAllPages(() => client.from("supplier_payments").select("*").order("payment_date", { ascending: false }).order("id", { ascending: true }))
    ]);

    const results = [
      priceTablesResult,
      clientsResult,
      catalogResult,
      pricesResult,
      entriesResult,
      paymentsResult,
      methodsResult,
      billingsResult,
      suppliersResult,
      supplierServicesResult,
      supplierEntriesResult,
      supplierPayablesResult,
      supplierPaymentsResult
    ];
    const failed = results.find((result) => result.error);
    if (failed) throw failed.error;

    let clientRequestsResult = { data: [] };
    const requestsResult = await fetchClientServiceRequests(client);
    if (requestsResult.error) {
      const message = requestsResult.error.message || "";
      if (!/client_service_requests|schema cache|does not exist|Could not find/i.test(message)) throw requestsResult.error;
    } else {
      clientRequestsResult = requestsResult;
    }
    let clientRequestersResult = { data: [] };
    const requestersResult = await client.from("client_requesters").select("*").eq("active", true).order("name");
    if (requestersResult.error) {
      const message = requestersResult.error.message || "";
      if (!/client_requesters|schema cache|does not exist|Could not find/i.test(message)) throw requestersResult.error;
    } else {
      clientRequestersResult = requestersResult;
    }
    let paymentLinksResult = { data: [] };
    const linksResult = await client.from("payment_links").select("*").order("created_at", { ascending: false });
    if (linksResult.error) {
      const message = linksResult.error.message || "";
      if (!/payment_links|schema cache|does not exist|Could not find/i.test(message)) throw linksResult.error;
    } else {
      paymentLinksResult = linksResult;
    }
    let signatureModelsResult = { data: [] };
    // font_data (arquivo da fonte em base64, pode ter centenas de KB por modelo) fica FORA
    // da sincronizacao normal de proposito - e baixado sob demanda so quando o modelo e
    // usado de verdade (loadSignatureFont em app.js), pra nao pesar no egress do Supabase
    // a cada fetchAll.
    const signatureModelsQuery = await client.from("signature_models")
      .select("id,name,model_type,font_family,font_mime,style,is_system_model,is_active,created_at,updated_at,reference_image_mime,analysis_summary")
      .eq("is_active", true).order("is_system_model", { ascending: false }).order("created_at");
    if (signatureModelsQuery.error) {
      const message = signatureModelsQuery.error.message || "";
      if (!/signature_models|schema cache|does not exist|Could not find/i.test(message)) throw signatureModelsQuery.error;
    } else {
      signatureModelsResult = signatureModelsQuery;
    }
    let savedSignaturesResult = { data: [] };
    // image_data (PNG final em base64, pode chegar a algumas centenas de KB) fica FORA
    // do fetchAll de proposito, mesmo padrao ja usado por font_data/reference_image_data -
    // carregada sob demanda so quando o item e realmente aberto/reutilizado.
    const savedSignaturesQuery = await client.from("saved_signatures")
      .select("id,name,source,image_mime,thumbnail_data,created_at,updated_at")
      .order("created_at", { ascending: false });
    if (savedSignaturesQuery.error) {
      const message = savedSignaturesQuery.error.message || "";
      if (!/saved_signatures|schema cache|does not exist|Could not find/i.test(message)) throw savedSignaturesQuery.error;
    } else {
      savedSignaturesResult = savedSignaturesQuery;
    }
    let appSettingsResult = { data: [] };
    const appSettingsQuery = await client.from("app_settings").select("*").eq("id", "default");
    if (appSettingsQuery.error) {
      const message = appSettingsQuery.error.message || "";
      if (!/app_settings|schema cache|does not exist|Could not find/i.test(message)) throw appSettingsQuery.error;
    } else {
      appSettingsResult = appSettingsQuery;
    }

    const priceTables = priceTablesResult.data;
    const tableById = Object.fromEntries(priceTables.map((table) => [table.id, table.name]));
    const pricesByService = {};
    pricesResult.data.forEach((price) => {
      pricesByService[price.service_id] ||= {};
      pricesByService[price.service_id][tableById[price.price_table_id]] = Number(price.amount);
    });

    const payload = {
      priceTables: priceTables.map((table) => table.name),
      clients: clientsResult.data.map((client) => ({
        id: client.id,
        code: client.code ?? null,
        name: client.name,
        phone: client.phone || "",
        document: client.document || "",
        email: client.email || "",
        contactName: client.contact_name || "",
        zipCode: client.zip_code || "",
        address: client.address || "",
        addressNumber: client.address_number || "",
        addressComplement: client.address_complement || "",
        neighborhood: client.neighborhood || "",
        city: client.city || "",
        state: client.state || "",
        notes: client.notes || "",
        priceGroup: tableById[client.price_table_id] || "",
        billingFrequency: client.billing_frequency || "semanal"
      })),
      catalog: catalogResult.data.map((service) => ({
        id: service.id,
        code: service.code || "",
        name: service.name,
        prices: pricesByService[service.id] || {},
        supplierServiceIds: Array.isArray(service.supplier_service_ids) ? service.supplier_service_ids : []
      })),
      services: entriesResult.data.map((entry) => ({
        id: entry.id,
        clientId: entry.client_id,
        catalogId: entry.service_id,
        billingId: entry.billing_id,
        date: entry.service_date,
        description: entry.service_name,
        requestedBy: entry.requested_by || "",
        reference: entry.reference || "",
        amount: Number(entry.amount),
        status: entry.status,
        notes: entry.notes || "",
        doneAt: entry.done_at,
        deliveryCode: entry.delivery_code || "",
        confirmationRequestedAt: entry.confirmation_requested_at,
        deliveredAt: entry.delivered_at,
        deliverySource: entry.delivery_source || "",
        serviceGroupId: entry.service_group_id || "",
        primaryEntryId: entry.primary_entry_id || "",
        isSecondary: Boolean(entry.is_secondary),
        cancellationReason: entry.cancellation_reason || "",
        cancellationOriginalAmount: entry.cancellation_original_amount === null
          ? null
          : Number(entry.cancellation_original_amount),
        createdAt: entry.created_at,
        updatedAt: entry.updated_at
      })),
      clientRequesters: clientRequestersResult.data.map((item) => ({
        id: item.id,
        code: item.code ?? null,
        clientId: item.client_id,
        name: item.name,
        normalizedName: item.normalized_name,
        active: item.active !== false
      })),
      payments: paymentsResult.data.map((payment) => ({
        id: payment.id,
        clientId: payment.client_id,
        billingId: payment.billing_id,
        date: payment.payment_date,
        amount: Number(payment.amount),
        method: payment.method || "",
        note: payment.notes || "",
        externalPaymentId: payment.external_payment_id || "",
        paymentSource: payment.payment_source || "Manual",
        createdAt: payment.created_at,
        updatedAt: payment.updated_at
      })),
      paymentMethods: methodsResult.data.map((method) => ({
        id: method.id,
        code: method.code ?? null,
        type: method.type,
        name: method.name,
        details: method.details || "",
        link: method.payment_link || "",
        active: method.active
      })),
      billings: billingsResult.data.map((billing) => ({
        id: billing.id,
        billingNumber: billing.billing_number || null,
        clientId: billing.client_id,
        startDate: billing.period_start,
        endDate: billing.period_end,
        amount: Number(billing.total_due),
        previousBalance: Number(billing.previous_balance),
        servicesTotal: Number(billing.services_total),
        paymentsTotal: Number(billing.payments_total),
        identifier: billing.snapshot?.identifier || "",
        paymentMethodIds: billing.snapshot?.paymentMethodIds || [],
        paymentMethods: billing.snapshot?.paymentMethods || [],
        sendHistory: billing.snapshot?.sendHistory || [],
        historyEnabled: Boolean(billing.snapshot?.historyEnabled),
        paymentIds: billing.snapshot?.paymentIds || [],
        creditGenerated: Number(billing.snapshot?.creditGenerated || 0),
        statusReason: billing.snapshot?.statusReason || "",
        calculationVersion: Number(billing.snapshot?.calculationVersion || 1),
        rolledIntoBillingId: billing.snapshot?.rolledIntoBillingId || null,
        rolledAt: billing.snapshot?.rolledAt || null,
        rolledBillingIds: billing.snapshot?.rolledBillingIds || [],
        rolledBalance: Number(billing.snapshot?.rolledBalance || 0),
        cardSurchargePercent: Number(billing.snapshot?.cardSurchargePercent || 0),
        password: "",
        status: billing.snapshot?.rolledIntoBillingId ? "Consolidada" : billing.status,
        active: billing.status !== "Cancelada",
        createdAt: billing.created_at
      })),
      suppliers: suppliersResult.data.map((item) => ({
        id: item.id, code: item.code ?? null, name: item.name, phone: item.phone || "", document: item.document || "",
        notes: item.notes || "", isDefault: item.is_default, active: item.active,
        whatsappDestination: item.whatsapp_destination || "individual",
        whatsappGroupName: item.whatsapp_group_name || ""
      })),
      supplierServices: supplierServicesResult.data.map((item) => ({
        id: item.id, supplierId: item.supplier_id, code: item.code || "",
        name: item.name, cost: Number(item.default_cost), active: item.active
      })),
      supplierEntries: supplierEntriesResult.data.map((item) => ({
        id: item.id, supplierId: item.supplier_id, supplierServiceId: item.supplier_service_id,
        clientId: item.client_id, clientServiceEntryId: item.client_service_entry_id,
        payableId: item.payable_id, date: item.service_date, description: item.service_name,
        reference: item.reference || "", amount: Number(item.amount), status: item.status,
        source: item.source, notes: item.notes || "",
        lastChangedBy: item.last_changed_by || "",
        doneAt: item.done_at, deliveredAt: item.delivered_at,
        cancellationReason: item.cancellation_reason || "",
        cancellationOriginalAmount: item.cancellation_original_amount === null
          ? null
          : Number(item.cancellation_original_amount),
        createdAt: item.created_at, updatedAt: item.updated_at
      })),
      supplierPayables: supplierPayablesResult.data.map((item) => ({
        id: item.id, supplierId: item.supplier_id, startDate: item.period_start,
        endDate: item.period_end, amount: Number(item.total_due), status: item.status,
        snapshot: item.snapshot || {}, createdAt: item.created_at
      })),
      supplierPayments: supplierPaymentsResult.data.map((item) => ({
        id: item.id, supplierId: item.supplier_id, payableId: item.payable_id,
        date: item.payment_date, amount: Number(item.amount), method: item.method || "",
        note: item.notes || "", paymentSource: item.payment_source || "", createdAt: item.created_at
      })),
      serviceRequests: clientRequestsResult.data.map((item) => ({
        id: item.id,
        clientId: item.client_id,
        catalogId: item.service_id || "",
        serviceName: item.service_name || "",
        references: Array.isArray(item.references_list) ? item.references_list : [],
        requestedDate: item.requested_date,
        amount: Number(item.amount || 0),
        requestedBy: item.requested_by || "",
        notes: item.notes || "",
        status: item.status || "Novo",
        importedEntryIds: item.imported_entry_ids || [],
        importedAt: item.imported_at || null,
        createdAt: item.created_at,
        updatedAt: item.updated_at
      })),
      paymentLinks: paymentLinksResult.data.map((item) => ({
        id: item.id,
        clientId: item.client_id,
        amount: Number(item.amount),
        status: item.status,
        initPoint: item.init_point || "",
        paymentId: item.payment_id || "",
        createdAt: item.created_at,
        paidAt: item.paid_at || null
      })),
      signatureModels: signatureModelsResult.data.map((item) => ({
        id: item.id,
        name: item.name,
        modelType: item.model_type,
        fontFamily: item.font_family,
        fontData: "",
        fontMime: item.font_mime,
        style: item.style || {},
        referenceImageData: "",
        referenceImageMime: item.reference_image_mime || "",
        analysisSummary: item.analysis_summary || "",
        isSystemModel: Boolean(item.is_system_model),
        isActive: item.is_active !== false,
        createdAt: item.created_at,
        updatedAt: item.updated_at
      })),
      savedSignatures: savedSignaturesResult.data.map((item) => ({
        id: item.id,
        name: item.name,
        source: item.source || "digitized",
        imageData: "",
        imageMime: item.image_mime || "image/png",
        thumbnailData: item.thumbnail_data || "",
        createdAt: item.created_at,
        updatedAt: item.updated_at
      })),
      periodSettings: appSettingsResult.data?.[0] ? {
        periodMode: appSettingsResult.data[0].period_mode === "month" ? "month" : "week",
        weekStartDay: Number(appSettingsResult.data[0].week_start_day ?? 0),
        weekEndDay: Number(appSettingsResult.data[0].week_end_day ?? 5)
      } : null
    };

    const remotePeriod = payload.periodSettings;
    lastRemotePeriodSettingsKey = remotePeriod
      ? JSON.stringify([remotePeriod.periodMode, remotePeriod.weekStartDay, remotePeriod.weekEndDay])
      : "";
    rememberKnownIds(payload);
    return payload;
  }

  async function fetchClientServiceRequests(client) {
    try {
      const session = await client.auth.getSession();
      const accessToken = session.data.session?.access_token;
      if (accessToken) {
        const response = await fetch("/.netlify/functions/admin-client-service-requests", {
          headers: { Authorization: `Bearer ${accessToken}` }
        });
        const result = await response.json().catch(() => ({}));
        if (response.ok) return { data: result.requests || [] };
      }
    } catch (error) {
      console.warn("Falha ao consultar pedidos pela função administrativa:", error);
    }
    return client.from("client_service_requests").select("*").order("created_at", { ascending: false });
  }

  async function upsertState(state) {
    const client = requireClient();

    const existingTables = await client.from("price_tables").select("id,name");
    if (existingTables.error) throw existingTables.error;
    const existingByName = Object.fromEntries(existingTables.data.map((table) => [table.name, table.id]));

    const missingTables = state.priceTables
      .filter((name) => !existingByName[name])
      .map((name) => ({ name, active: true }));
    if (missingTables.length) {
      const inserted = await client.from("price_tables").insert(missingTables).select("id,name");
      if (inserted.error) throw inserted.error;
      inserted.data.forEach((table) => { existingByName[table.name] = table.id; });
    }

    // Cada passo abaixo (exclusao ou upsert de uma tabela) roda isolado dentro de attempt():
    // upsertState reenvia o estado inteiro a cada gravacao, e se um passo qualquer falhar (linha
    // invalida em qualquer registro, nao so no que o usuario acabou de mexer), os passos SEGUINTES
    // continuam rodando normalmente em vez de a funcao inteira abortar - antes, uma falha isolada
    // (ex: erro so na tabela de clientes) podia impedir ate exclusoes/edicoes ja feitas e sem
    // nenhuma relacao (ex: excluir lancamento do fornecedor, ou desvincular um complementar de um
    // lancamento excluido) de chegar a rodar no banco, e o registro "voltava" na proxima
    // sincronizacao mesmo ja tendo sumido/mudado na tela. Erros coletados em `errors` e relancados
    // juntos no final, so pra ainda avisar o usuario - mas so depois de toda tentativa ja ter rodado.
    const errors = [];
    async function attempt(label, fn) {
      try {
        await fn();
      } catch (error) {
        console.error(`Falha ao sincronizar ${label}:`, error);
        errors.push(error);
      }
    }

    async function deleteMissing(table, localIds, knownIds) {
      const existing = await client.from(table).select("id");
      if (existing.error) throw existing.error;
      const localSet = new Set(localIds);
      const missingIds = existing.data
        .map((item) => item.id)
        .filter((id) => !localSet.has(id) && knownIds.has(id));
      if (!missingIds.length) return;
      const removed = await client.from(table).delete().in("id", missingIds);
      if (removed.error) throw removed.error;
    }

    await attempt("exclusoes de payments", () =>
      deleteMissing("payments", state.payments.map((item) => item.id), knownRemoteIds.payments));
    await attempt("exclusoes de supplier_entries", () =>
      deleteMissing("supplier_entries", (state.supplierEntries || []).map((item) => item.id), knownRemoteIds.supplierEntries));
    await attempt("exclusoes de service_entries", () =>
      deleteMissing("service_entries", state.services.map((item) => item.id), knownRemoteIds.services));
    await attempt("exclusoes de billings", () =>
      deleteMissing("billings", state.billings.map((item) => item.id), knownRemoteIds.billings));
    await attempt("exclusoes de payment_methods", () =>
      deleteMissing("payment_methods", state.paymentMethods.map((item) => item.id), knownRemoteIds.paymentMethods));
    await attempt("exclusoes de supplier_payments", () =>
      deleteMissing("supplier_payments", (state.supplierPayments || []).map((item) => item.id), knownRemoteIds.supplierPayments));
    await attempt("exclusoes de supplier_payables", () =>
      deleteMissing("supplier_payables", (state.supplierPayables || []).map((item) => item.id), knownRemoteIds.supplierPayables));
    await attempt("exclusoes de supplier_services", () =>
      deleteMissing("supplier_services", (state.supplierServices || []).map((item) => item.id), knownRemoteIds.supplierServices));
    await attempt("exclusoes de suppliers", () =>
      deleteMissing("suppliers", (state.suppliers || []).map((item) => item.id), knownRemoteIds.suppliers));
    await attempt("exclusoes de clients", () =>
      deleteMissing("clients", state.clients.map((item) => item.id), knownRemoteIds.clients));
    await attempt("exclusoes de service_catalog", () =>
      deleteMissing("service_catalog", state.catalog.map((item) => item.id), knownRemoteIds.catalog));
    await attempt("exclusoes de signature_models", async () => {
      try {
        await deleteMissing("signature_models", (state.signatureModels || []).map((item) => item.id), knownRemoteIds.signatureModels);
      } catch (error) {
        if (!/signature_models|schema cache|does not exist|Could not find/i.test(error.message || "")) throw error;
      }
    });
    await attempt("exclusoes de saved_signatures", async () => {
      try {
        await deleteMissing("saved_signatures", (state.savedSignatures || []).map((item) => item.id), knownRemoteIds.savedSignatures);
      } catch (error) {
        if (!/saved_signatures|schema cache|does not exist|Could not find/i.test(error.message || "")) throw error;
      }
    });

    await attempt("exclusoes de price_tables", async () => {
      const activeTableNames = new Set(state.priceTables);
      const removedTableIds = existingTables.data
        .filter((table) => !activeTableNames.has(table.name) && knownRemoteIds.priceTableNames.has(table.name))
        .map((table) => table.id);
      if (removedTableIds.length) {
        const removedTables = await client.from("price_tables").delete().in("id", removedTableIds);
        if (removedTables.error) throw removedTables.error;
      }
    });

    await attempt("service_catalog", async () => {
      if (state.catalog.length) {
        const catalogResult = await client.from("service_catalog").upsert(
          state.catalog.map((service) => ({
            id: service.id,
            code: service.code || null,
            name: service.name,
            supplier_service_ids: Array.isArray(service.supplierServiceIds) ? service.supplierServiceIds : [],
            active: true
          }))
        );
        if (catalogResult.error) throw catalogResult.error;
      }
    });

    await attempt("service_prices", async () => {
      const servicePrices = state.catalog.flatMap((service) =>
        state.priceTables.map((tableName) => ({
          service_id: service.id,
          price_table_id: existingByName[tableName],
          amount: Number(service.prices[tableName] || 0)
        }))
      );
      if (servicePrices.length) {
        const pricesResult = await client.from("service_prices").upsert(servicePrices);
        if (pricesResult.error) throw pricesResult.error;
      }
    });

    // Codigo automatico: linha sem codigo vai SEM a coluna `code` (o trigger do banco numera se for
    // insert, e um update nunca apaga o codigo ja gravado). Lote unico misturando os dois nao serve:
    // o PostgREST preencheria `code` com null nas linhas que nao o trazem.
    const codeBatches = (rows) => {
      const withCode = rows.filter((row) => row.code !== null && row.code !== undefined && row.code !== "");
      const withoutCode = rows.filter((row) => !(row.code !== null && row.code !== undefined && row.code !== ""))
        .map(({ code, ...row }) => row);
      return [withCode, withoutCode].filter((batch) => batch.length);
    };

    await attempt("clients", async () => {
      if (state.clients.length) {
        const clientRows = state.clients.map((item) => ({
            id: item.id,
            code: item.code ?? null,
            name: item.name,
            phone: item.phone || null,
            document: item.document || null,
            email: item.email || null,
            contact_name: item.contactName || null,
            zip_code: item.zipCode || null,
            address: item.address || null,
            address_number: item.addressNumber || null,
            address_complement: item.addressComplement || null,
            neighborhood: item.neighborhood || null,
            city: item.city || null,
            state: item.state || null,
            notes: item.notes || null,
            price_table_id: existingByName[item.priceGroup] || null,
            billing_frequency: item.billingFrequency || "semanal",
            active: true
          }));
        for (const batch of codeBatches(clientRows)) {
          let clientsResult = await client.from("clients").upsert(batch);
          if (clientsResult.error && /code|document|email|contact_name|zip_code|address|neighborhood|city|state|notes|billing_frequency|schema cache|Could not find/i.test(clientsResult.error.message || "")) {
            clientsResult = await client.from("clients").upsert(batch.map(({
              code, document, email, contact_name, zip_code, address, address_number,
              address_complement, neighborhood, city, state, notes, billing_frequency, ...row
            }) => row));
          }
          if (clientsResult.error) throw clientsResult.error;
        }
      }
    });

    await attempt("service_entries", async () => {
      if (state.services.length) {
        const entries = state.services.map((item) => ({
            id: item.id,
            client_id: item.clientId,
            service_id: item.catalogId || null,
            service_name: item.description,
            requested_by: item.requestedBy || null,
            reference: item.reference || null,
            service_date: item.date,
            amount: Number(item.amount),
            status: item.status,
            notes: item.notes || null,
            done_at: item.doneAt || null,
            billing_id: item.billingId || null,
            delivery_code: item.deliveryCode || null,
            confirmation_requested_at: item.confirmationRequestedAt || null,
            delivered_at: item.deliveredAt || null,
            delivery_source: item.deliverySource || null,
            service_group_id: item.serviceGroupId || null,
            primary_entry_id: item.primaryEntryId || null,
            is_secondary: Boolean(item.isSecondary),
            cancellation_reason: item.cancellationReason || null,
            cancellation_original_amount: item.cancellationOriginalAmount ?? null
          }));
        let entriesResult = await client.from("service_entries").upsert(entries);
        if (entriesResult.error && /requested_by|done_at|delivery_(code|source)|confirmation_requested_at|delivered_at|service_group_id|primary_entry_id|is_secondary|cancellation_reason|cancellation_original_amount/i.test(entriesResult.error.message || "")) {
          const compatibleEntries = entries.map((entry) => {
            const {
              requested_by,
              done_at,
              delivery_code,
              confirmation_requested_at,
              delivered_at,
              delivery_source,
              service_group_id,
              primary_entry_id,
              is_secondary,
              cancellation_reason,
              cancellation_original_amount,
              ...compatibleEntry
            } = entry;
            return compatibleEntry;
          });
          entriesResult = await client.from("service_entries").upsert(compatibleEntries);
        }
        if (entriesResult.error) throw entriesResult.error;
      }
    });

    await attempt("client_requesters", async () => {
      if (state.clientRequesters?.length) {
        const requesterRows = state.clientRequesters.map((item) => ({
          id: item.id,
          code: item.code ?? null,
          client_id: item.clientId,
          name: item.name,
          normalized_name: item.normalizedName || String(item.name || "").trim().replace(/\s+/g, " ").toLocaleLowerCase("pt-BR"),
          active: item.active !== false
        }));
        for (const batch of codeBatches(requesterRows)) {
          const requestersResult = await client.from("client_requesters").upsert(batch);
          if (requestersResult.error && !/client_requesters|schema cache|does not exist|Could not find/i.test(requestersResult.error.message || "")) {
            throw requestersResult.error;
          }
        }
      }
    });

    await attempt("payments", async () => {
      if (state.payments.length) {
        const payments = state.payments.map((item) => ({
            id: item.id,
            client_id: item.clientId,
            payment_date: item.date,
            amount: Number(item.amount),
            method: item.method || null,
            notes: item.note || null,
            billing_id: item.billingId || null,
            external_payment_id: item.externalPaymentId || null,
            payment_source: item.paymentSource || "Manual",
            created_at: item.createdAt
          }));
        let paymentsResult = await client.from("payments").upsert(payments);
        if (paymentsResult.error && /external_payment_id|payment_source/i.test(paymentsResult.error.message || "")) {
          const compatiblePayments = payments.map((payment) => {
            const { external_payment_id, payment_source, ...compatiblePayment } = payment;
            return compatiblePayment;
          });
          paymentsResult = await client.from("payments").upsert(compatiblePayments);
        }
        if (paymentsResult.error) throw paymentsResult.error;
      }
    });

    await attempt("payment_methods", async () => {
      if (state.paymentMethods.length) {
        for (const batch of codeBatches(state.paymentMethods.map((item) => ({
            id: item.id,
            code: item.code ?? null,
            type: item.type,
            name: item.name,
            details: item.details || null,
            payment_link: item.link || null,
            active: item.active
          })))) {
          const methodsResult = await client.from("payment_methods").upsert(batch);
          if (methodsResult.error) throw methodsResult.error;
        }
      }
    });

    await attempt("billings", async () => {
      if (state.billings.length) {
        const billingsResult = await client.from("billings").upsert(
          state.billings.map((item) => ({
            id: item.id,
            billing_number: item.billingNumber || null,
            client_id: item.clientId,
            period_start: item.startDate,
            period_end: item.endDate,
            previous_balance: Number(item.previousBalance || 0),
            services_total: Number(item.servicesTotal || 0),
            payments_total: Number(item.paymentsTotal || 0),
            total_due: Number(item.amount),
            status: item.rolledIntoBillingId ? "Paga" : (item.status || "Aberta"),
            snapshot: {
              identifier: item.identifier,
              paymentMethodIds: item.paymentMethodIds || [],
              paymentMethods: item.paymentMethods || [],
              sendHistory: item.sendHistory || [],
              historyEnabled: Boolean(item.historyEnabled),
              paymentIds: item.paymentIds || [],
              creditGenerated: Number(item.creditGenerated || 0),
              statusReason: item.statusReason || "",
              calculationVersion: Number(item.calculationVersion || 1),
              rolledIntoBillingId: item.rolledIntoBillingId || null,
              rolledAt: item.rolledAt || null,
              rolledBillingIds: item.rolledBillingIds || [],
              rolledBalance: Number(item.rolledBalance || 0),
              cardSurchargePercent: Number(item.cardSurchargePercent || 0)
            },
            created_at: item.createdAt
          }))
        );
        if (billingsResult.error) throw billingsResult.error;
      }
    });

    await attempt("suppliers", async () => {
      if (state.suppliers?.length) {
        const defaultSupplier = state.suppliers.find((item) => item.isDefault);
        if (defaultSupplier) {
          const clearDefault = await client.from("suppliers")
            .update({ is_default: false })
            .eq("is_default", true);
          if (clearDefault.error) throw clearDefault.error;
        }
        const supplierRows = state.suppliers.map((item) => ({
          id: item.id, code: item.code ?? null, name: item.name, phone: item.phone || null, document: item.document || null,
          notes: item.notes || null, is_default: false, active: item.active !== false,
          whatsapp_destination: item.whatsappDestination || "individual",
          whatsapp_group_name: item.whatsappGroupName || null
        }));
        for (const batch of codeBatches(supplierRows)) {
          let result = await client.from("suppliers").upsert(batch);
          if (result.error && /whatsapp_destination|whatsapp_group_name/i.test(result.error.message || "")) {
            result = await client.from("suppliers").upsert(batch.map(({
              whatsapp_destination, whatsapp_group_name, ...item
            }) => item));
          }
          if (result.error) throw result.error;
        }
        if (defaultSupplier) {
          const setDefault = await client.from("suppliers")
            .update({ is_default: true })
            .eq("id", defaultSupplier.id);
          if (setDefault.error) throw setDefault.error;
        }
      }
    });

    await attempt("supplier_services", async () => {
      if (state.supplierServices?.length) {
        const result = await client.from("supplier_services").upsert(state.supplierServices.map((item) => ({
          id: item.id, supplier_id: item.supplierId, code: item.code || null,
          name: item.name, default_cost: Number(item.cost), active: item.active !== false
        })));
        if (result.error) throw result.error;
      }
    });

    await attempt("supplier_payables", async () => {
      if (state.supplierPayables?.length) {
        const result = await client.from("supplier_payables").upsert(state.supplierPayables.map((item) => ({
          id: item.id, supplier_id: item.supplierId, period_start: item.startDate,
          period_end: item.endDate, total_due: Number(item.amount), status: item.status,
          snapshot: item.snapshot || {}, created_at: item.createdAt
        })));
        if (result.error) throw result.error;
      }
    });

    await attempt("supplier_entries", async () => {
      if (state.supplierEntries?.length) {
        const validClientServiceIds = new Set(state.services.map((item) => item.id));
        const supplierEntryRows = state.supplierEntries.map((item) => ({
          id: item.id, supplier_id: item.supplierId, supplier_service_id: item.supplierServiceId || null,
          client_id: item.clientId || null,
          client_service_entry_id: item.clientServiceEntryId && validClientServiceIds.has(item.clientServiceEntryId)
            ? item.clientServiceEntryId
            : null,
          payable_id: item.payableId || null, service_date: item.date, service_name: item.description,
          reference: item.reference || null, amount: Number(item.amount), status: item.status,
          source: item.source || "Direto", notes: item.notes || null,
          last_changed_by: item.lastChangedBy || null,
          done_at: item.doneAt || null, delivered_at: item.deliveredAt || null,
          cancellation_reason: item.cancellationReason || null,
          cancellation_original_amount: item.cancellationOriginalAmount ?? null,
          created_at: item.createdAt
        }));
        let result = await client.from("supplier_entries").upsert(supplierEntryRows);
        if (result.error && /last_changed_by|done_at|delivered_at/i.test(result.error.message || "")) {
          result = await client.from("supplier_entries").upsert(supplierEntryRows.map(({
            last_changed_by, done_at, delivered_at, ...item
          }) => item));
        }
        if (result.error) throw result.error;
      }
    });

    await attempt("supplier_payments", async () => {
      if (state.supplierPayments?.length) {
        const result = await client.from("supplier_payments").upsert(state.supplierPayments.map((item) => ({
          id: item.id, supplier_id: item.supplierId, payable_id: item.payableId || null,
          payment_date: item.date, amount: Number(item.amount), method: item.method || null,
          notes: item.note || null, payment_source: item.paymentSource || null, created_at: item.createdAt
        })));
        if (result.error) throw result.error;
      }
    });

    await attempt("signature_models", async () => {
      if (state.signatureModels?.length) {
        // So grava modelos que tem o arquivo da fonte carregado localmente (recem-criados
        // neste aparelho, ou ja usados nesta sessao) - o fetchAll traz os modelos SEM o
        // font_data/reference_image_data de proposito (economia de egress), entao gravar um
        // modelo sem esses dados sobrescreveria o banco com vazio. Modelos do tipo "image"
        // exigem tambem reference_image_data carregado (ensureSignatureReferenceImageData),
        // senao a linha fica de fora do upsert ate ser carregada sob demanda.
        const rows = state.signatureModels
          .filter((item) => item.fontData && (item.modelType !== "image" || item.referenceImageData))
          .map((item) => {
            const row = {
              id: item.id,
              name: item.name,
              model_type: item.modelType || "font",
              font_family: item.fontFamily,
              font_data: item.fontData,
              font_mime: item.fontMime,
              style: item.style || {},
              is_system_model: Boolean(item.isSystemModel),
              is_active: item.isActive !== false,
              updated_at: new Date().toISOString()
            };
            if (item.modelType === "image") {
              row.reference_image_data = item.referenceImageData;
              row.reference_image_mime = item.referenceImageMime || "";
              row.analysis_summary = item.analysisSummary || "";
            }
            return row;
          });
        if (rows.length) {
          const result = await client.from("signature_models").upsert(rows, { onConflict: "id" });
          if (result.error && !/signature_models|schema cache|does not exist|Could not find/i.test(result.error.message || "")) {
            throw result.error;
          }
        }
      }
    });

    await attempt("saved_signatures", async () => {
      if (state.savedSignatures?.length) {
        // Mesma protecao do bloco de signature_models acima - so grava linhas com o PNG
        // final carregado (recem-salvo neste aparelho, ou ja carregado sob demanda nesta
        // sessao), senao sobrescreveria a imagem no banco com vazio.
        const rows = state.savedSignatures
          .filter((item) => item.imageData)
          .map((item) => ({
            id: item.id,
            name: item.name,
            source: item.source || "digitized",
            image_data: item.imageData,
            image_mime: item.imageMime || "image/png",
            thumbnail_data: item.thumbnailData || "",
            updated_at: new Date().toISOString()
          }));
        if (rows.length) {
          const result = await client.from("saved_signatures").upsert(rows, { onConflict: "id" });
          if (result.error && !/saved_signatures|schema cache|does not exist|Could not find/i.test(result.error.message || "")) {
            throw result.error;
          }
        }
      }
    });

    await attempt("client_service_requests", async () => {
      if (state.serviceRequests?.length) {
        const rows = state.serviceRequests.map((item) => ({
          id: item.id,
          client_id: item.clientId,
          service_id: item.catalogId || null,
          service_name: item.serviceName,
          references_list: item.references || [],
          requested_date: item.requestedDate,
          amount: Number(item.amount || 0),
          requested_by: item.requestedBy || null,
          notes: item.notes || null,
          status: item.status || "Novo",
          imported_entry_ids: item.importedEntryIds || [],
          imported_at: item.importedAt || null,
          created_at: item.createdAt
        }));
        const result = await client.from("client_service_requests").upsert(rows, { onConflict: "id" });
        if (result.error && !/client_service_requests|schema cache|does not exist|Could not find/i.test(result.error.message || "")) {
          console.warn("Falha ao sincronizar pedidos recebidos:", result.error.message || result.error);
        }
      }
    });

    await attempt("app_settings", async () => {
      // So grava se a configuracao mudou NESTE aparelho desde a ultima leitura do banco.
      // Antes gravava a cada salvamento de qualquer coisa, e um aparelho com a semana
      // antiga em memoria desfazia a mudanca feita em outro aparelho.
      const periodKey = state.periodSettings ? JSON.stringify([
        state.periodSettings.periodMode === "month" ? "month" : "week",
        Number(state.periodSettings.weekStartDay ?? 0),
        Number(state.periodSettings.weekEndDay ?? 5)
      ]) : "";
      if (state.periodSettings && lastRemotePeriodSettingsKey !== null && periodKey !== lastRemotePeriodSettingsKey) {
        const result = await client.from("app_settings").upsert({
          id: "default",
          period_mode: state.periodSettings.periodMode === "month" ? "month" : "week",
          week_start_day: Number(state.periodSettings.weekStartDay ?? 0),
          week_end_day: Number(state.periodSettings.weekEndDay ?? 5),
          updated_at: new Date().toISOString()
        });
        if (result.error && !/app_settings|schema cache|does not exist|Could not find/i.test(result.error.message || "")) {
          throw result.error;
        }
        if (!result.error) lastRemotePeriodSettingsKey = periodKey;
      }
    });

    rememberKnownIds(state);

    if (errors.length) {
      const combined = new Error(errors.map((error) => error.message || String(error)).join(" | "));
      combined.causes = errors;
      throw combined;
    }
  }

  let saveTimer;
  let pendingState = null;
  let pendingOnError = null;
  let activeSave = null;

  function snapshotState(state) {
    return typeof structuredClone === "function"
      ? structuredClone(state)
      : JSON.parse(JSON.stringify(state));
  }

  function flushSave() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (activeSave) return activeSave.then(() => flushSave());
    if (!pendingState) return Promise.resolve();
    const state = pendingState;
    const onError = pendingOnError;
    pendingState = null;
    pendingOnError = null;
    activeSave = upsertState(state)
      .catch((error) => {
        onError?.(error);
        throw error;
      })
      .finally(() => {
        activeSave = null;
      });
    return activeSave;
  }

  function scheduleSave(state, onError) {
    clearTimeout(saveTimer);
    pendingState = snapshotState(state);
    pendingOnError = onError;
    saveTimer = setTimeout(() => {
      flushSave().catch(() => {});
    }, 350);
  }

  function saveNow(state) {
    clearTimeout(saveTimer);
    saveTimer = null;
    pendingState = null;
    pendingOnError = null;
    const snapshot = snapshotState(state);
    if (activeSave) return activeSave.then(() => saveNow(snapshot));
    activeSave = upsertState(snapshot).finally(() => {
      activeSave = null;
    });
    return activeSave;
  }

  async function requestAdminClientServiceRequest(method, body) {
    const client = requireClient();
    const session = await client.auth.getSession();
    const accessToken = session.data.session?.access_token;
    if (!accessToken) throw new Error("Sessão administrativa expirada.");
    const response = await fetch("/.netlify/functions/admin-client-service-requests", {
      method,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`
      },
      body: JSON.stringify(body)
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Não foi possível atualizar o pedido.");
    return result;
  }

  function deleteClientServiceRequest(id) {
    return requestAdminClientServiceRequest("DELETE", { id });
  }

  function updateClientServiceRequest(id, values) {
    return requestAdminClientServiceRequest("PATCH", { id, values });
  }

  async function cancelPaymentLink(id) {
    const client = requireClient();
    const { error } = await client.from("payment_links").update({ status: "cancelled" }).eq("id", id);
    if (error) throw error;
  }

  window.dataStore = {
    fetchAll,
    upsertState,
    scheduleSave,
    flushSave,
    saveNow,
    deleteClientServiceRequest,
    updateClientServiceRequest,
    cancelPaymentLink,
    hasPendingSave: () => Boolean(pendingState),
    hasUnsyncedChanges: () => Boolean(pendingState || activeSave)
  };
})();
