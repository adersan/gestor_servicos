import type {
  SupplierApiResponse,
  SupplierCredentials,
  SupplierPaymentPreferencePayload,
  SupplierSaveEntryPayload
} from "@/fornecedor/types";

async function postJson<T>(url: string, body: unknown, fallbackError: string): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || fallbackError);
  return data as T;
}

export function fetchSupplierData(
  accessCode: string,
  weekOffset: number,
  credentials: SupplierCredentials = {}
): Promise<SupplierApiResponse> {
  return postJson(
    "/.netlify/functions/supplier-portal-data",
    { accessCode, weekOffset, ...credentials },
    "Não foi possível abrir este acesso."
  );
}

function saveRequest(accessCode: string, body: Record<string, unknown>): Promise<{ success: boolean }> {
  return postJson(
    "/.netlify/functions/supplier-portal-save",
    { ...body, accessCode },
    "Não foi possível concluir esta ação."
  );
}

export function saveSupplierEntry(accessCode: string, payload: SupplierSaveEntryPayload) {
  return saveRequest(accessCode, { action: "save", ...payload });
}

export function markEntryDone(accessCode: string, entryId: string) {
  return saveRequest(accessCode, { action: "mark_done", entryId });
}

export function cancelEntry(accessCode: string, entryId: string, reason: string) {
  return saveRequest(accessCode, { action: "cancel", entryId, reason });
}

export function savePaymentPreference(accessCode: string, payload: SupplierPaymentPreferencePayload) {
  return saveRequest(accessCode, { action: "payment_preference", ...payload });
}

export function removePaymentPreference(accessCode: string, payableId: string, preferenceId: string) {
  return saveRequest(accessCode, { action: "payment_preference_remove", payableId, preferenceId });
}
