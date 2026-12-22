import { useEffect, useState } from "react";

import { formatDate, formatMoney } from "@/acompanhamento/format";
import { groupedServices, sortBillingGroups } from "@/acompanhamento/grouping";
import { billingRequesterSummary } from "@/acompanhamento/pdf";
import { createPaymentPreference } from "@/cliente/api";
import { ServiceTable } from "@/cliente/components/ServiceTable";
import { copyText, isCardPaymentMethod, pixKeyFrom } from "@/cliente/format";
import type { ClientStatement } from "@/cliente/types";

const SUMMARY_CARDS = [
  { key: "previous", label: "Saldo anterior", className: "bg-[#fff7eb]" },
  { key: "services", label: "Serviços", className: "bg-[#eef6ff]" },
  { key: "payments", label: "Pagamentos", className: "bg-[#edf9f2]" },
  { key: "open", label: "Total em aberto", className: "bg-brand-soft" }
] as const;

function CardPaymentButton({ billingId, surchargePercent }: { billingId: string; surchargePercent: number }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  // Voltar do Mercado Pago pelo botao "voltar" do navegador restaura a pagina
  // do cache (bfcache) com o estado de antes de sair - o botao ficava travado
  // em "Abrindo pagamento...". Destrava quando a pagina volta assim.
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      setBusy(false);
      setMessage("");
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  async function pay() {
    if (busy) return;
    setBusy(true);
    setMessage("Abrindo pagamento...");
    try {
      const result = await createPaymentPreference(billingId);
      window.location.href = result.initPoint;
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Não foi possível abrir o pagamento.");
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 grid gap-1">
      <button
        type="button"
        onClick={pay}
        disabled={busy}
        className="w-full rounded-xl bg-brand px-4 py-3 text-sm font-semibold text-white disabled:opacity-60 sm:w-auto sm:justify-self-start"
      >
        {busy ? "Abrindo pagamento..." : "Outras formas de pagamento"}
      </button>
      {surchargePercent > 0 && <p className="text-xs text-muted">Este link inclui acréscimo de {surchargePercent}%.</p>}
      {message && !busy && <p className="text-xs text-danger" role="alert">{message}</p>}
    </div>
  );
}

export function StatementView({ statement }: { statement: ClientStatement }) {
  const { billing, services, payments, paymentMethods } = statement;
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const paymentTotal = payments.reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const openAmount = Number(billing.open_amount ?? billing.total_due);
  const serviceGroups = sortBillingGroups(groupedServices(services));
  const requesterRows = billingRequesterSummary(serviceGroups);
  const listedMethods = paymentMethods.filter((method) => !isCardPaymentMethod(method));
  const canPayByCard = paymentMethods.some(isCardPaymentMethod)
    && openAmount > 0.001
    && !["Paga", "Cancelada", "Consolidada"].includes(billing.status);
  const values = {
    previous: Number(billing.previous_balance),
    services: Number(billing.services_total),
    payments: paymentTotal,
    open: openAmount
  };
  const maxValue = Math.max(values.services, paymentTotal, Math.abs(values.previous), 1);

  return (
    <div className="grid grid-cols-1 gap-5">
      <section className="min-w-0 rounded-2xl border border-line bg-surface p-4 sm:p-5">
        <h3 className="mb-3 text-sm font-semibold text-ink">Formas de pagamento</h3>
        {!listedMethods.length && !canPayByCard ? (
          <p className="text-sm text-muted">Consulte as formas de pagamento com o responsável.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {listedMethods.map((method) => {
              const isPix = String(method.type || "").toUpperCase().includes("PIX") && method.details;
              return (
                <article key={method.id} className="rounded-xl border border-line bg-surface-2 p-3">
                  <strong className="text-sm text-ink">{method.name} ({method.type})</strong>
                  <p className="mt-1 break-words text-xs text-muted">{method.details || ""}</p>
                  {isPix && (
                    <button
                      type="button"
                      onClick={async () => {
                        await copyText(pixKeyFrom(method.details!));
                        setCopiedId(method.id);
                        setTimeout(() => setCopiedId((current) => (current === method.id ? null : current)), 1800);
                      }}
                      className="mt-2 rounded-lg border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink hover:bg-brand-soft"
                    >
                      {copiedId === method.id ? "Chave copiada" : "Copiar chave PIX"}
                    </button>
                  )}
                  {method.payment_link && (
                    <a href={method.payment_link} target="_blank" rel="noopener" className="mt-2 block text-xs font-semibold text-brand underline">
                      Abrir link de pagamento
                    </a>
                  )}
                </article>
              );
            })}
          </div>
        )}
        {canPayByCard && (
          <CardPaymentButton billingId={billing.id} surchargePercent={Number(billing.snapshot?.cardSurchargePercent || 0)} />
        )}
      </section>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {SUMMARY_CARDS.map((card) => (
          <article key={card.key} className={`rounded-xl border border-line p-4 ${card.className}`}>
            <span className="block text-xs text-muted">{card.label}</span>
            <strong className="mt-1 block text-lg text-ink">{formatMoney(values[card.key])}</strong>
          </article>
        ))}
      </div>

      <section className="min-w-0 rounded-2xl border border-line bg-surface p-4 sm:p-5">
        <h3 className="mb-3 text-sm font-semibold text-ink">Resumo gráfico</h3>
        <div className="grid gap-2">
          {[
            { label: "Saldo anterior", value: values.previous, color: "bg-muted" },
            { label: "Serviços", value: values.services, color: "bg-[var(--blue)]" },
            { label: "Pagamentos", value: paymentTotal, color: "bg-[var(--green)]" }
          ].map((row) => (
            <div key={row.label} className="grid grid-cols-[100px_1fr_auto] items-center gap-3 text-xs text-ink">
              <span className="text-muted">{row.label}</span>
              <div className="h-2 rounded-full bg-surface-2">
                <i className={`block h-2 rounded-full ${row.color}`} style={{ width: `${(Math.abs(row.value) / maxValue) * 100}%` }} />
              </div>
              <strong>{formatMoney(row.value)}</strong>
            </div>
          ))}
        </div>
      </section>

      <section className="min-w-0 rounded-2xl border border-line bg-surface p-4 sm:p-5">
        <h3 className="mb-3 text-sm font-semibold text-ink">Resumo por solicitante</h3>
        {!requesterRows.length ? (
          <p className="text-sm text-muted">Nenhum solicitante informado neste período.</p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {requesterRows.map((group) => (
              <article key={group.requester} className="rounded-xl border border-line bg-surface-2 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong className="text-sm text-ink">{group.requester}</strong>
                  <span className="text-xs text-muted">{group.count} serviço(s) - {formatMoney(group.total)}</span>
                </div>
                <ul className="mt-2 grid gap-1 text-xs text-muted">
                  {group.services.map((service) => (
                    <li key={service.name}>{service.name}: {service.count} - {formatMoney(service.total)}</li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        )}
        <h3 className="mb-3 mt-5 text-sm font-semibold text-ink">Serviços do período</h3>
        <ServiceTable groups={serviceGroups} emptyText="Nenhum serviço neste fechamento." />
      </section>

      <section className="min-w-0 rounded-2xl border border-line bg-surface p-4 sm:p-5">
        <h3 className="mb-3 text-sm font-semibold text-ink">Pagamentos</h3>
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-line text-xs text-muted">
              <th className="px-2 py-2 font-semibold">Data</th>
              <th className="py-2 pr-2 font-semibold">Descrição</th>
              <th className="px-2 py-2 text-right font-semibold">Valor</th>
            </tr>
          </thead>
          <tbody>
            {payments.length ? (
              payments.map((item) => (
                <tr key={item.id} className="border-b border-line last:border-0">
                  <td className="px-2 py-2 text-xs text-muted">{formatDate(item.payment_date)}</td>
                  <td className="py-2 pr-2 text-xs text-ink">{item.method || item.notes || "-"}</td>
                  <td className="px-2 py-2 text-right text-xs font-semibold text-[var(--green)]">{formatMoney(item.amount)}</td>
                </tr>
              ))
            ) : (
              <tr><td colSpan={3} className="px-2 py-2 text-xs text-muted">Nenhum pagamento neste fechamento.</td></tr>
            )}
          </tbody>
        </table>
      </section>
    </div>
  );
}
