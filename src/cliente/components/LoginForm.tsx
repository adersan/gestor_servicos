import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";

export function LoginForm({
  initialMessage,
  onLogin
}: {
  initialMessage: string;
  onLogin: (identifier: string, password: string) => Promise<void>;
}) {
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(initialMessage);
  const passwordRef = useRef<HTMLInputElement>(null);
  const identifierRef = useRef<HTMLInputElement>(null);

  useEffect(() => setError(initialMessage), [initialMessage]);
  useEffect(() => identifierRef.current?.focus(), []);

  function onIdentifierKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter" || event.shiftKey) return;
    event.preventDefault();
    passwordRef.current?.focus();
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!identifier.trim()) { identifierRef.current?.focus(); return; }
    if (!password) { passwordRef.current?.focus(); return; }
    setBusy(true);
    setError("");
    try {
      await onLogin(identifier.trim(), password);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível entrar.");
      setBusy(false);
    }
  }

  return (
    <section className="mx-auto mt-6 grid max-w-md gap-3 rounded-2xl border border-line bg-surface p-6 shadow-sm">
      <span className="text-xs font-bold uppercase tracking-widest text-muted">Acesso temporário</span>
      <h2 className="m-0 text-xl font-bold text-ink">Consulte sua cobrança</h2>
      <p className="m-0 text-sm text-muted">Use o identificador e a senha recebidos junto com a cobrança.</p>
      <form method="post" onSubmit={submit} className="grid gap-3">
        <label className="grid gap-1 text-xs font-semibold text-muted">Identificador
          <input
            ref={identifierRef}
            name="identifier"
            autoComplete="username"
            placeholder="GS-00000000"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            onKeyDown={onIdentifierKey}
            className="w-full rounded-lg border border-line bg-white px-3 py-2.5 text-base text-ink"
          />
        </label>
        <label className="grid gap-1 text-xs font-semibold text-muted">Senha
          <input
            ref={passwordRef}
            name="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full rounded-lg border border-line bg-white px-3 py-2.5 text-base text-ink"
          />
        </label>
        <button type="submit" disabled={busy} className="w-full rounded-xl bg-brand px-4 py-3 text-sm font-semibold text-white disabled:opacity-60">
          {busy ? "Entrando..." : "Entrar"}
        </button>
        {error && <p className="m-0 text-sm text-danger" role="alert">{error}</p>}
      </form>
    </section>
  );
}
