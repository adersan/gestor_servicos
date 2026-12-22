/**
 * Chamadas as Netlify Functions do portal de cobranca. Mesma chave de
 * sessionStorage do cliente.js vanilla, pra uma sessao aberta continuar valendo
 * entre as duas versoes.
 */
import type { ClientStatement } from "@/cliente/types";

const TOKEN_KEY = "gestor_servicos_client_token";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export function getToken(): string {
  return sessionStorage.getItem(TOKEN_KEY) || "";
}

export function setToken(token: string): void {
  sessionStorage.setItem(TOKEN_KEY, token);
}

export function clearToken(): void {
  sessionStorage.removeItem(TOKEN_KEY);
}

async function request<T>(path: string, options: RequestInit = {}, timeoutMs = 20000): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    response = await fetch(`/.netlify/functions/${path}`, { ...options, signal: controller.signal });
  } catch (error) {
    // status 0 = falha de rede/tempo, nunca um "acesso invalido".
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new ApiError("O acesso demorou demais para responder. Tente novamente.", 0);
    }
    throw new ApiError("Sem conexão. Verifique a internet e tente novamente.", 0);
  } finally {
    clearTimeout(timeout);
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(result.error || "Não foi possível concluir a operação.", response.status);
  return result as T;
}

export function loginWithPassword(identifier: string, password: string) {
  return request<{ token: string }>("client-login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identifier, password })
  });
}

export function loginWithMagicLink(accessCode: string) {
  return request<{ token: string }>("client-magic-login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ accessCode })
  });
}

export function fetchStatement(billingId = "") {
  const query = billingId ? `?billingId=${encodeURIComponent(billingId)}` : "";
  return request<ClientStatement>(`client-statement${query}`, {
    headers: { Authorization: `Bearer ${getToken()}` }
  });
}

export function createPaymentPreference(billingId: string) {
  return request<{ initPoint: string }>("client-payment-preference", {
    method: "POST",
    headers: { Authorization: `Bearer ${getToken()}` },
    body: JSON.stringify({ billingId })
  });
}
