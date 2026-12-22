import { useCallback, useEffect, useRef, useState } from "react";

import {
  cancelEntry,
  fetchSupplierData,
  markEntryDone,
  removePaymentPreference,
  savePaymentPreference,
  saveSupplierEntry
} from "@/fornecedor/api";
import { AccessChoice } from "@/fornecedor/components/AccessChoice";
import { CancelDialog } from "@/fornecedor/components/CancelDialog";
import { ConfirmDialog } from "@/fornecedor/components/ConfirmDialog";
import { EntryList } from "@/fornecedor/components/EntryList";
import { EntryWizardDialog } from "@/fornecedor/components/EntryWizardDialog";
import { PayablesSection } from "@/fornecedor/components/PayablesSection";
import { PaymentPreferencePanel } from "@/fornecedor/components/PaymentPreferencePanel";
import { SummaryCards } from "@/fornecedor/components/SummaryCards";
import { SupplySummary } from "@/fornecedor/components/SupplySummary";
import { ServiceBarChart, StatusDonut } from "@/fornecedor/components/charts";
import { formatDate } from "@/fornecedor/format";
import {
  getStoredAccessCode,
  getStoredChoice,
  getStoredCredentials,
  setStoredAccessCode,
  setStoredChoice,
  setStoredCredentials
} from "@/fornecedor/storage";
import type {
  SupplierApiResponse,
  SupplierEntryItem,
  SupplierPaymentPreferencePayload,
  SupplierSaveEntryPayload
} from "@/fornecedor/types";

type Phase = "loading" | "error" | "access-choice" | "ready";

export function Fornecedor() {
  const [phase, setPhase] = useState<Phase>("loading");
  const [errorMessage, setErrorMessage] = useState("");
  const [data, setData] = useState<SupplierApiResponse | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [navBusy, setNavBusy] = useState(false);

  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardEditItem, setWizardEditItem] = useState<SupplierEntryItem | null>(null);
  const [cancelItem, setCancelItem] = useState<SupplierEntryItem | null>(null);
  const [confirmState, setConfirmState] = useState<{ message: string; onConfirm: () => void } | null>(null);
  const [transientMessage, setTransientMessage] = useState<{ text: string; tone: "success" | "error" } | null>(null);

  const accessCodeRef = useRef("");
  const weekOffsetRef = useRef(0);
  const dataRef = useRef<SupplierApiResponse | null>(null);
  const pendingRestrictedDataRef = useRef<SupplierApiResponse | null>(null);
  const busyRef = useRef(false);
  const passwordFormVisibleRef = useRef(false);

  dataRef.current = data;

  const performLoad = useCallback(async (weekOffsetOverride?: number) => {
    const storedChoice = getStoredChoice();
    const credentials = storedChoice === "full" ? getStoredCredentials() : {};
    const result = await fetchSupplierData(
      accessCodeRef.current,
      weekOffsetOverride ?? weekOffsetRef.current,
      credentials
    );
    if (result.linkMode === "gated" && !storedChoice) {
      pendingRestrictedDataRef.current = result;
      setPhase("access-choice");
      return;
    }
    if (result.linkMode === "gated") setStoredChoice(result.tier);
    weekOffsetRef.current = Number.isInteger(result.weekOffset) ? result.weekOffset : 0;
    setData(result);
    setPhase("ready");
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const queryCode = params.get("acesso");
    if (queryCode) {
      setStoredAccessCode(queryCode);
      history.replaceState({}, "", location.pathname);
    }
    const code = queryCode || getStoredAccessCode();
    if (!code) {
      setErrorMessage("Não foi possível abrir este acesso.");
      setPhase("error");
      return;
    }
    accessCodeRef.current = code;
    performLoad().catch((err) => {
      setErrorMessage(err instanceof Error ? err.message : String(err));
      setPhase("error");
    });
  }, [performLoad]);

  const refresh = useCallback(
    async (manual: boolean) => {
      if (busyRef.current) return;
      if (passwordFormVisibleRef.current) return;
      busyRef.current = true;
      if (manual) setRefreshing(true);
      try {
        await performLoad();
      } catch (err) {
        // Com a tela ja carregada, o erro vira aviso e os dados continuam na tela
        // (igual ao portal antigo); so a primeira carga mostra a tela de erro.
        if (dataRef.current) showTransientMessage(err instanceof Error ? err.message : "Não foi possível atualizar os dados.", "error");
        else {
          setErrorMessage(err instanceof Error ? err.message : String(err));
          setPhase("error");
        }
      } finally {
        busyRef.current = false;
        if (manual) setRefreshing(false);
      }
    },
    [performLoad]
  );

  useEffect(() => {
    function onVisibilityChange() {
      if (document.visibilityState !== "visible") return;
      if (wizardOpen || cancelItem || confirmState) return;
      refresh(false);
    }
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [refresh, wizardOpen, cancelItem, confirmState]);

  async function navigateWeek(delta: number) {
    if (busyRef.current) return;
    const next = weekOffsetRef.current + delta;
    weekOffsetRef.current = next;
    busyRef.current = true;
    setNavBusy(true);
    try {
      await performLoad(next);
    } catch (err) {
      weekOffsetRef.current -= delta;
      showTransientMessage(err instanceof Error ? err.message : "Não foi possível trocar de semana.", "error");
    } finally {
      busyRef.current = false;
      setNavBusy(false);
    }
  }

  function enterRestricted() {
    const restricted = pendingRestrictedDataRef.current || dataRef.current;
    if (!restricted) return;
    setStoredChoice("restricted");
    pendingRestrictedDataRef.current = null;
    passwordFormVisibleRef.current = false;
    weekOffsetRef.current = Number.isInteger(restricted.weekOffset) ? restricted.weekOffset : 0;
    setData(restricted);
    setPhase("ready");
  }

  async function enterFullAccess(identifier: string, password: string) {
    const result = await fetchSupplierData(accessCodeRef.current, weekOffsetRef.current, { identifier, password });
    if (result.tier === "restricted") throw new Error("Identificador ou senha inválidos.");
    setStoredCredentials(identifier, password);
    setStoredChoice("full");
    pendingRestrictedDataRef.current = null;
    passwordFormVisibleRef.current = false;
    weekOffsetRef.current = Number.isInteger(result.weekOffset) ? result.weekOffset : 0;
    setData(result);
    setPhase("ready");
  }

  function openCreateWizard() {
    setWizardEditItem(null);
    setWizardOpen(true);
  }

  function openEditWizard(item: SupplierEntryItem) {
    setWizardEditItem(item);
    setWizardOpen(true);
  }

  async function submitWizard(payload: SupplierSaveEntryPayload) {
    const isNew = !payload.entryId;
    await saveSupplierEntry(accessCodeRef.current, payload);
    setWizardOpen(false);
    await refresh(false);
    showTransientMessage(isNew ? "Serviço lançado com sucesso." : "Serviço atualizado com sucesso.");
  }

  function showTransientMessage(text: string, tone: "success" | "error" = "success") {
    const message = { text, tone };
    setTransientMessage(message);
    setTimeout(() => setTransientMessage((current) => (current === message ? null : current)), tone === "error" ? 6000 : 3200);
  }

  function requestMarkDone(item: SupplierEntryItem) {
    setConfirmState({
      message: "Confirmar que este serviço foi feito?",
      onConfirm: async () => {
        setConfirmState(null);
        try {
          await markEntryDone(accessCodeRef.current, item.id!);
          await refresh(false);
          showTransientMessage("Serviço marcado como feito com sucesso.");
        } catch (err) {
          showTransientMessage(err instanceof Error ? err.message : String(err), "error");
        }
      }
    });
  }

  async function submitCancel(reason: string) {
    if (!cancelItem?.id) return;
    await cancelEntry(accessCodeRef.current, cancelItem.id, reason);
    setCancelItem(null);
    await refresh(false);
    showTransientMessage("Serviço cancelado com sucesso.");
  }

  async function addPreference(payload: SupplierPaymentPreferencePayload) {
    await savePaymentPreference(accessCodeRef.current, payload);
    await refresh(false);
  }

  function requestRemovePreference(payableId: string, preferenceId: string) {
    setConfirmState({
      message: "Remover esta forma de recebimento?",
      onConfirm: async () => {
        setConfirmState(null);
        try {
          await removePaymentPreference(accessCodeRef.current, payableId, preferenceId);
          await refresh(false);
        } catch (err) {
          showTransientMessage(err instanceof Error ? err.message : String(err), "error");
        }
      }
    });
  }

  if (phase === "loading") {
    return <div className="mx-auto w-full max-w-5xl px-4 py-10 text-center text-muted">Carregando informações...</div>;
  }

  if (phase === "error") {
    return (
      <div className="mx-auto w-full max-w-5xl px-4 py-10">
        <div className="rounded-2xl border border-line bg-surface p-6 text-center text-danger">{errorMessage}</div>
      </div>
    );
  }

  if (phase === "access-choice") {
    return (
      <div className="mx-auto w-full max-w-5xl px-4 py-10">
        <AccessChoice
          onEnterRestricted={enterRestricted}
          onEnterFull={enterFullAccess}
          onPasswordFormVisibleChange={(visible) => {
            passwordFormVisibleRef.current = visible;
          }}
        />
      </div>
    );
  }

  if (!data) return null;

  const periodSuffix = data.weekOffset === 0 ? " · Semana atual" : "";
  const permissions = data.permissions;
  const permissionLabels = [
    data.includeFinancial === false ? "Acesso sem senha (sem financeiro)" : "Acesso completo",
    permissions.canEdit && "Lançamentos",
    permissions.canMarkDone && "Marcar feitos",
    permissions.canCancel && "Cancelamentos",
    permissions.showLinkedNotes && "Vínculos visíveis",
    permissions.showEntries ? "Lista detalhada" : "Somente resumo"
  ].filter(Boolean) as string[];

  const activeEntries = data.entries.filter((item) => item.status !== "Cancelado");
  // "Entregue" (status do admin) conta como feito para o fornecedor; antes ficava
  // fora de todos os cards e do grafico.
  const doneEntries = activeEntries.filter((item) => item.status === "Feito" || item.status === "Entregue");
  const cancelledEntries = data.entries.filter((item) => item.status === "Cancelado");
  const totalAmount = activeEntries.reduce((sum, item) => sum + Number(item.amount), 0);

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 text-ink">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wide text-muted">Área do fornecedor</span>
          <h2 className="mt-1 text-2xl font-semibold text-ink">{data.supplier.name}</h2>
          <div className="mt-2 flex items-center gap-2">
            <button
              type="button"
              aria-label="Semana anterior"
              disabled={data.canGoBack === false || navBusy}
              onClick={() => navigateWeek(-1)}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-surface text-brand disabled:cursor-not-allowed disabled:bg-surface-2 disabled:text-muted disabled:opacity-60"
            >
              ‹
            </button>
            <p className="text-sm text-muted">
              {formatDate(data.period.startDate)} a {formatDate(data.period.endDate)}
              {periodSuffix}
            </p>
            <button
              type="button"
              aria-label="Próxima semana"
              disabled={data.canGoForward === false || navBusy}
              onClick={() => navigateWeek(1)}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-surface text-brand disabled:cursor-not-allowed disabled:bg-surface-2 disabled:text-muted disabled:opacity-60"
            >
              ›
            </button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {permissionLabels.map((label) => (
            <span key={label} className="rounded-full bg-surface-2 px-3 py-1 text-xs font-semibold text-ink">
              {label}
            </span>
          ))}
          <button
            type="button"
            onClick={() => refresh(true)}
            disabled={refreshing}
            className="rounded-xl border border-line bg-surface px-4 py-2 text-sm font-semibold text-ink transition hover:bg-brand-soft disabled:opacity-60"
          >
            {refreshing ? "Atualizando..." : "Atualizar"}
          </button>
        </div>
      </div>

      {transientMessage && (
        <div
          role={transientMessage.tone === "error" ? "alert" : "status"}
          className={
            transientMessage.tone === "error"
              ? "mb-4 rounded-xl border border-[var(--red)] bg-[#fdecea] px-4 py-2.5 text-sm font-semibold text-[var(--red)]"
              : "mb-4 rounded-xl border border-[var(--green)] bg-[#eaf7ef] px-4 py-2.5 text-sm font-semibold text-[var(--green)]"
          }
        >
          {transientMessage.text}
        </div>
      )}

      <div className="grid gap-5">
        <SummaryCards
          activeCount={activeEntries.length}
          pendingCount={activeEntries.filter((item) => item.status === "A fazer").length}
          doneCount={doneEntries.length}
          cancelledCount={cancelledEntries.length}
          totalAmount={totalAmount}
          includeFinancial={data.includeFinancial}
        />

        {data.includeFinancial && <SupplySummary entries={data.entries} />}

        {data.includeFinancial && (
          <PaymentPreferencePanel
            payables={data.payables}
            payments={data.payments}
            onAdd={addPreference}
            onRemove={requestRemovePreference}
          />
        )}

        {data.includeFinancial && <PayablesSection payables={data.payables} payments={data.payments} />}

        <div className="grid gap-4 sm:grid-cols-2">
          <article className="rounded-2xl border border-line bg-surface p-5">
            <h3 className="mb-3 text-sm font-semibold text-ink">Status dos serviços</h3>
            <StatusDonut
              pending={activeEntries.filter((item) => item.status === "A fazer").length}
              done={doneEntries.length}
              cancelled={cancelledEntries.length}
            />
          </article>
          <article className="rounded-2xl border border-line bg-surface p-5">
            <h3 className="mb-3 text-sm font-semibold text-ink">Serviços mais realizados</h3>
            <ServiceBarChart entries={activeEntries} />
          </article>
        </div>

        {permissions.showEntries && (
          <EntryList
            entries={data.entries}
            canEdit={permissions.canEdit}
            canMarkDone={permissions.canMarkDone}
            canCancel={permissions.canCancel}
            showLinkedNotes={permissions.showLinkedNotes}
            includeFinancial={data.includeFinancial}
            onCreate={openCreateWizard}
            onEdit={openEditWizard}
            onMarkDone={requestMarkDone}
            onCancel={setCancelItem}
          />
        )}
      </div>

      <EntryWizardDialog
        open={wizardOpen}
        editItem={wizardEditItem}
        services={data.services}
        period={data.period}
        canMarkDone={permissions.canMarkDone}
        onClose={() => setWizardOpen(false)}
        onSubmit={submitWizard}
      />

      <CancelDialog item={cancelItem} onClose={() => setCancelItem(null)} onSubmit={submitCancel} />

      <ConfirmDialog
        open={Boolean(confirmState)}
        message={confirmState?.message || ""}
        onConfirm={() => confirmState?.onConfirm()}
        onCancel={() => setConfirmState(null)}
      />
    </div>
  );
}
