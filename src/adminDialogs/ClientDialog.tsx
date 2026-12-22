/**
 * Cadastro de cliente ("Novo cliente"/"Editar cliente") em React. Mesmas abas Principal/Cadastro,
 * mesmos campos e classes de CSS do #clientDialog antigo (no celular tambem sao abas, nao etapas -
 * decisao do usuario); a gravacao e a mesma (window.saveClient).
 */
import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import { app, adminState, type ClientInput } from "@/adminDialogs/bridge";
import type { Client } from "@/types/global";
import { focusNextFormField } from "@/shared/wizard";

export interface ClientOpenArgs {
  key: number;
  client: Client | null;
}

type Tab = "main" | "profile";
type TextField = Exclude<keyof ClientInput, "clientId" | "priceGroup" | "billingFrequency">;
const MAIN_FIELDS = ["name", "phone", "priceGroup", "billingFrequency"];

function initialValues(client: Client | null): ClientInput {
  const value = (name: string) => String((client as unknown as Record<string, unknown> | null)?.[name] ?? "");
  return {
    clientId: client?.id || "",
    name: value("name"),
    phone: value("phone"),
    document: value("document"),
    email: value("email"),
    contactName: value("contactName"),
    zipCode: value("zipCode"),
    address: value("address"),
    addressNumber: value("addressNumber"),
    addressComplement: value("addressComplement"),
    neighborhood: value("neighborhood"),
    city: value("city"),
    state: value("state"),
    notes: value("notes"),
    priceGroup: value("priceGroup"),
    billingFrequency: value("billingFrequency") || "semanal"
  };
}

export function ClientDialog({ args, onClosed }: { args: ClientOpenArgs; onClosed: () => void }) {
  const { client } = args;
  const [values, setValues] = useState<ClientInput>(() => initialValues(client));
  const [tab, setTab] = useState<Tab>("main");
  const dialogRef = useRef<HTMLDialogElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const priceTables = adminState().priceTables || [];

  useEffect(() => {
    dialogRef.current?.showModal();
    setTimeout(() => focusField("name"), 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function focusField(name: string) {
    (formRef.current?.elements.namedItem(name) as HTMLElement | null)?.focus();
  }

  function set(name: keyof ClientInput, value: string) {
    setValues((current) => ({ ...current, [name]: value }));
  }

  function close() {
    dialogRef.current?.close();
  }

  function showField(name: string) {
    const target: Tab = MAIN_FIELDS.includes(name) ? "main" : "profile";
    setTab(target);
    setTimeout(() => focusField(name), 30);
  }

  function save() {
    const emailField = formRef.current?.elements.namedItem("email") as HTMLInputElement | null;
    if (emailField && values.email.trim() && !emailField.checkValidity()) {
      app.showAppAlert("Informe um e-mail válido.", { type: "warning" });
      showField("email");
      return;
    }
    const result = app.saveClient(values, { onCommitted: close });
    if (!result.ok) {
      app.showAppAlert(result.error, { type: "warning" });
      if (result.field) showField(result.field);
    }
  }

  // Enter igual ao generico dos dialogos antigos: proximo campo visivel da aba aberta; no ultimo salva.
  // Observacoes (textarea) quebra linha normalmente.
  function onKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key !== "Enter" || event.shiftKey) return;
    const target = event.target as HTMLElement;
    if (target.tagName === "BUTTON" || target.tagName === "TEXTAREA") return;
    event.preventDefault();
    event.stopPropagation();
    if (formRef.current) focusNextFormField(formRef.current, target);
  }

  const textInput = (name: TextField, label: string, props: Record<string, unknown> = {}) => (
    <label>{label}
      <input
        name={name}
        value={values[name]}
        onChange={(event) => set(name, event.target.value)}
        {...props}
      />
    </label>
  );

  return (
    <dialog ref={dialogRef} id="rdClientDialog" className="rd-client-dialog" onClose={onClosed}>
      <form
        ref={formRef}
        method="dialog"
        noValidate
        onKeyDown={onKeyDown}
        onSubmit={(event) => { event.preventDefault(); save(); }}
      >
        <div className="dialog-heading">
          <h2>{client ? "Editar cliente" : "Novo cliente"}</h2>
          <button className="icon-button" type="button" aria-label="Fechar" onClick={close}>×</button>
        </div>
        <div className="dialog-tabs" role="tablist" aria-label="Dados do cliente">
          <button className={tab === "main" ? "active" : ""} type="button" onClick={() => setTab("main")}>Principal</button>
          <button className={tab === "profile" ? "active" : ""} type="button" onClick={() => setTab("profile")}>Cadastro</button>
        </div>
        <section className={`client-dialog-panel${tab === "main" ? "" : " hidden"}`}>
          {textInput("name", "Nome", { required: true })}
          {textInput("phone", "WhatsApp", { required: true, placeholder: "(00) 00000-0000" })}
          <label>Tabela de preços
            <select name="priceGroup" required value={values.priceGroup} onChange={(event) => set("priceGroup", event.target.value)}>
              <option value="">Selecione</option>
              {priceTables.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>
          <label>Frequência de cobrança
            <select name="billingFrequency" value={values.billingFrequency} onChange={(event) => set("billingFrequency", event.target.value)}>
              <option value="semanal">Semanal</option>
              <option value="quinzenal">Quinzenal</option>
              <option value="mensal">Mensal</option>
            </select>
          </label>
        </section>
        <section className={`client-dialog-panel${tab === "profile" ? "" : " hidden"}`}>
          <label>CPF ou CNPJ
            <input
              name="document"
              placeholder="Opcional"
              value={values.document}
              onChange={(event) => set("document", app.formatCpfCnpjInput(event.target.value))}
            />
          </label>
          {textInput("email", "E-mail", { type: "email", placeholder: "cliente@email.com" })}
          {textInput("contactName", "Contato", { placeholder: "Responsável ou setor" })}
          {textInput("zipCode", "CEP", { placeholder: "00000-000" })}
          {textInput("address", "Endereço", { placeholder: "Rua, avenida, travessa" })}
          {textInput("addressNumber", "Número", { placeholder: "Número" })}
          {textInput("addressComplement", "Complemento", { placeholder: "Sala, bloco, referência" })}
          {textInput("neighborhood", "Bairro")}
          {textInput("city", "Cidade")}
          {textInput("state", "UF", { maxLength: 2, placeholder: "SP" })}
          <label>Observações
            <textarea name="notes" rows={3} placeholder="Dados cadastrais adicionais" value={values.notes} onChange={(event) => set("notes", event.target.value)} />
          </label>
        </section>
        <div className="dialog-actions">
          <button className="secondary" type="button" onClick={close}>Cancelar</button>
          <button className="primary" type="submit">Salvar cliente</button>
        </div>
      </form>
    </dialog>
  );
}
