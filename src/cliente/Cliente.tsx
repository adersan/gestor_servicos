import { useCallback, useEffect, useRef, useState } from "react";

import { formatDate } from "@/acompanhamento/format";
import { openBillingPdf } from "@/acompanhamento/pdf";
import {
  ApiError,
  clearToken,
  fetchStatement,
  getToken,
  loginWithMagicLink,
  loginWithPassword,
  setToken
} from "@/cliente/api";
import { CurrentServicesView } from "@/cliente/components/CurrentServicesView";
import { HistoryView } from "@/cliente/components/HistoryView";
import { LoginForm } from "@/cliente/components/LoginForm";
import { StatementView } from "@/cliente/components/StatementView";
import type { ClientStatement, ClientView, PaymentReturnStatus } from "@/cliente/types";

type Phase = "loading" | "login" | "payment-return" | "ready";
type Notice = { text: string; tone: "success" | "error" | "info" };

const PAYMENT_BANNER: Record<PaymentReturnStatus, Notice> = {
  success: { text: "Pagamento aprovado! Atualizando o saldo...", tone: "success" },
  pending: { text: "Pagamento em processamento. O saldo pode levar alguns instantes para atualizar.", tone: "info" },
  failure: { text: "Pagamento não aprovado. Você pode tentar novamente.", tone: "error" }
};

const PAYMENT_STANDALONE: Record<PaymentReturnStatus, { title: string; text: string }> = {
  success: { title: "Pagamento confirmado", text: "Recebemos seu pagamento com sucesso. Obrigado! Você já pode fechar esta janela." },
  pending: { title: "Pagamento em processamento", text: "Seu pagamento está sendo processado. A confirmação pode levar alguns instantes; você já pode fechar esta janela." },
  failure: { title: "Pagamento não aprovado", text: "Não foi possível concluir o pagamento. Tente novamente ou fale com quem enviou o link." }
};

const NOTICE_CLASS: Record<Notice["tone"], string> = {
  success: "border-[#b9dfc8] bg-[#edf9f2] text-[var(--green)]",
  info: "border-[#c9dcf2] bg-[#eef6ff] text-[var(--blue)]",
  error: "border-[#f0c4be] bg-[#fdecea] text-danger"
};

const TAB_LABELS: Record<ClientView, string> = {
  billing: "Cobrança",
  "current-services": "Consumo atual",
  history: "Histórico"
};

// Le e apaga da URL os parametros de uso unico (link magico e volta do Mercado Pago).
function takeUrlParams() {
  const params = new URLSearchParams(location.search);
  const access = params.get("access") || "";
  const payment = params.get("payment") as PaymentReturnStatus | null;
  if (access || payment) history.replaceState({}, "", `${location.pathname}${location.hash}`);
  return { access, payment: payment && payment in PAYMENT_BANNER ? payment : null };
}

export function Cliente() {
  const [phase, setPhase] = useState<Phase>("loading");
  const [loadingText, setLoadingText] = useState("Carregando...");
  const [loginMessage, setLoginMessage] = useState("");
  const [paymentReturn, setPaymentReturn] = useState<PaymentReturnStatus | null>(null);
  const [statement, setStatement] = useState<ClientStatement | null>(null);
  const [view, setView] = useState<ClientView>("billing");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [openingBillingId, setOpeningBillingId] = useState<string | null>(null);
  const refreshingRef = useRef(false);
  const statementRef = useRef<ClientStatement | null>(null);
  const noticeTimer = useRef<number>();
  statementRef.current = statement;

  const showNotice = useCallback((next: Notice, autoHideMs = 5000) => {
    window.clearTimeout(noticeTimer.current);
    setNotice(next);
    if (autoHideMs) noticeTimer.current = window.setTimeout(() => setNotice(null), autoHideMs);
  }, []);

  const goToLogin = useCallback((message: string) => {
    clearToken();
    setStatement(null);
    setLoginMessage(message);
    setPhase("login");
  }, []);

  const refresh = useCallback(async (manual: boolean) => {
    const current = statementRef.current;
    if (refreshingRef.current || !current || !getToken()) return;
    refreshingRef.current = true;
    if (manual) setRefreshing(true);
    try {
      // Mantem a cobranca que esta aberta (inclusive uma do historico).
      setStatement(await fetchStatement(current.billing.id));
    } catch (error) {
      // Atualizacao automatica falha calada e mantem os dados na tela; so a
      // manual avisa. Acesso encerrado (401) na manual volta pro login.
      if (manual) {
        if (error instanceof ApiError && error.status === 401) goToLogin(error.message);
        else showNotice({ text: error instanceof Error ? error.message : "Não foi possível atualizar.", tone: "error" });
      }
    } finally {
      refreshingRef.current = false;
      setRefreshing(false);
    }
  }, [goToLogin, showNotice]);

  // Inicializacao: link magico > sessao guardada > tela de login.
  useEffect(() => {
    const { access, payment } = takeUrlParams();
    let cancelled = false;

    async function boot() {
      if (access) {
        setLoadingText("Abrindo sua cobrança...");
        try {
          setToken((await loginWithMagicLink(access)).token);
        } catch (error) {
          if (cancelled) return;
          if (payment) { setPaymentReturn(payment); setPhase("payment-return"); return; }
          goToLogin(error instanceof Error ? error.message : "Link inválido.");
          return;
        }
      }
      if (!getToken()) {
        if (cancelled) return;
        if (payment) { setPaymentReturn(payment); setPhase("payment-return"); return; }
        setPhase("login");
        return;
      }
      try {
        const data = await fetchStatement();
        if (cancelled) return;
        setStatement(data);
        setPhase("ready");
        if (payment) {
          showNotice(PAYMENT_BANNER[payment], 0);
          if (payment !== "failure") window.setTimeout(() => refresh(false), 3000);
        }
      } catch (error) {
        if (cancelled) return;
        if (payment) { setPaymentReturn(payment); setPhase("payment-return"); return; }
        // Falha de rede nao derruba a sessao: recarregar a pagina tenta de novo.
        if (error instanceof ApiError && error.status === 0) {
          setLoginMessage(error.message);
          setPhase("login");
        } else {
          goToLogin(error instanceof Error ? error.message : "Não foi possível abrir a cobrança.");
        }
      }
    }
    boot();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Atualiza a cada 20s com a aba visivel, e ao voltar para a aba.
  useEffect(() => {
    if (phase !== "ready") return;
    const onVisible = () => { if (document.visibilityState === "visible") refresh(false); };
    document.addEventListener("visibilitychange", onVisible);
    const interval = window.setInterval(() => { if (!document.hidden) refresh(false); }, 20000);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(interval);
    };
  }, [phase, refresh]);

  async function login(identifier: string, password: string) {
    const result = await loginWithPassword(identifier, password);
    setToken(result.token);
    try {
      setStatement(await fetchStatement());
      setView("billing");
      setPhase("ready");
    } catch (error) {
      clearToken();
      throw error;
    }
  }

  async function openBilling(billingId: string) {
    if (openingBillingId) return;
    setOpeningBillingId(billingId);
    try {
      setStatement(await fetchStatement(billingId));
      setView("billing");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) goToLogin(error.message);
      else showNotice({ text: error instanceof Error ? error.message : "Não foi possível abrir a cobrança.", tone: "error" });
    } finally {
      setOpeningBillingId(null);
    }
  }

  function selectTab(next: ClientView) {
    if (!statement) return;
    // "Cobranca" sempre volta para a cobranca do acesso, mesmo depois de abrir uma do historico.
    if (next === "billing" && statement.billing.id !== statement.accessBillingId) {
      openBilling(statement.accessBillingId);
      return;
    }
    setView(next);
  }

  function logout() {
    clearToken();
    location.reload();
  }

  if (phase === "loading") {
    return <p className="mt-6 rounded-2xl border border-line bg-surface p-6 text-center text-sm text-muted">{loadingText}</p>;
  }

  if (phase === "payment-return" && paymentReturn) {
    const content = PAYMENT_STANDALONE[paymentReturn];
    return (
      <section className="mx-auto mt-6 grid max-w-md gap-2 rounded-2xl border border-line bg-surface p-6">
        <span className="text-xs font-bold uppercase tracking-widest text-muted">Pagamento</span>
        <h2 className="m-0 text-xl font-bold text-ink">{content.title}</h2>
        <p className="m-0 text-sm text-muted">{content.text}</p>
      </section>
    );
  }

  if (phase === "login" || !statement) {
    return <LoginForm initialMessage={loginMessage} onLogin={login} />;
  }

  const { client, billing } = statement;
  const tabs: ClientView[] = statement.historyEnabled ? ["billing", "current-services", "history"] : ["billing", "current-services"];
  const activeView = tabs.includes(view) ? view : "billing";
  const isOldBilling = billing.id !== statement.accessBillingId;
  const subtitle = activeView === "billing"
    ? `${formatDate(billing.period_start)} a ${formatDate(billing.period_end)}${isOldBilling ? " · cobrança anterior" : ""}`
    : activeView === "current-services"
      ? "Serviços ainda não incluídos em uma cobrança"
      : "Cobranças anteriores autorizadas pelo administrador";

  return (
    <div className="grid grid-cols-1 gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <span className="text-xs font-bold uppercase tracking-widest text-muted">Relatório de cobrança</span>
          <h2 className="m-0 mt-1 break-words text-2xl font-bold text-ink">{client.name}</h2>
          <p className="m-0 mt-1 text-sm text-muted">{subtitle}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => refresh(true)}
            disabled={refreshing}
            className="rounded-xl border border-line bg-surface px-4 py-2 text-sm font-semibold text-ink hover:bg-brand-soft disabled:opacity-60"
          >
            {refreshing ? "Atualizando..." : "Atualizar"}
          </button>
          {activeView === "billing" && (
            <button
              type="button"
              onClick={() => openBillingPdf({
                client,
                billing,
                services: statement.services,
                payments: statement.payments,
                paymentMethods: statement.paymentMethods
              })}
              className="rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white"
            >
              Abrir PDF
            </button>
          )}
          <button
            type="button"
            onClick={logout}
            className="rounded-xl border border-line bg-surface px-4 py-2 text-sm font-semibold text-ink hover:bg-brand-soft"
          >
            Sair
          </button>
        </div>
      </div>

      {notice && (
        <div role={notice.tone === "error" ? "alert" : "status"} className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm font-semibold ${NOTICE_CLASS[notice.tone]}`}>
          <span>{notice.text}</span>
          <button type="button" aria-label="Fechar aviso" onClick={() => setNotice(null)} className="shrink-0 px-1 text-base leading-none">×</button>
        </div>
      )}

      <nav className="flex gap-1 overflow-x-auto rounded-xl border border-line bg-surface p-1" aria-label="Opções da área do cliente">
        {tabs.map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => selectTab(tab)}
            className={`flex-1 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-semibold ${activeView === tab ? "bg-brand text-white" : "text-ink hover:bg-brand-soft"}`}
          >
            {TAB_LABELS[tab]}
          </button>
        ))}
      </nav>

      {activeView === "billing" && <StatementView key={billing.id} statement={statement} />}
      {activeView === "current-services" && <CurrentServicesView services={statement.currentServices} />}
      {activeView === "history" && (
        <HistoryView history={statement.billingHistory} openingId={openingBillingId} onOpen={openBilling} />
      )}
    </div>
  );
}
