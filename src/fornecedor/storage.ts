/**
 * Mesmas chaves literais de sessionStorage/localStorage do fornecedor.js
 * vanilla - critico pra conviver com sessoes/links ja abertos.
 */

const ACCESS_KEY = "supplier-access";
const CHOICE_KEY = "supplier-access-choice";
const IDENTIFIER_KEY = "supplier-access-identifier";
const PASSWORD_KEY = "supplier-access-password";
const ENTRY_DISPLAY_KEY = "supplier-portal-entry-display";

export function getStoredAccessCode(): string {
  return sessionStorage.getItem(ACCESS_KEY) || "";
}

export function setStoredAccessCode(value: string): void {
  sessionStorage.setItem(ACCESS_KEY, value);
}

export function getStoredChoice(): string | null {
  return sessionStorage.getItem(CHOICE_KEY);
}

export function setStoredChoice(value: string): void {
  sessionStorage.setItem(CHOICE_KEY, value);
}

export function clearStoredChoice(): void {
  sessionStorage.removeItem(CHOICE_KEY);
}

export function getStoredCredentials(): { identifier?: string; password?: string } {
  const identifier = sessionStorage.getItem(IDENTIFIER_KEY) || "";
  const password = sessionStorage.getItem(PASSWORD_KEY) || "";
  const credentials: { identifier?: string; password?: string } = {};
  if (identifier) credentials.identifier = identifier;
  if (password) credentials.password = password;
  return credentials;
}

export function setStoredCredentials(identifier: string, password: string): void {
  sessionStorage.setItem(IDENTIFIER_KEY, identifier);
  sessionStorage.setItem(PASSWORD_KEY, password);
}

export function getStoredEntryDisplayMode(): "simple" | "full" {
  return localStorage.getItem(ENTRY_DISPLAY_KEY) === "simple" ? "simple" : "full";
}

export function setStoredEntryDisplayMode(mode: "simple" | "full"): void {
  localStorage.setItem(ENTRY_DISPLAY_KEY, mode);
}
