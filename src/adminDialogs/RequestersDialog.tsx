/**
 * Dialogo "Solicitantes - <cliente>" (#clientRequesterDialog) em React: busca, selecionar,
 * editar/excluir o selecionado e cadastrar novo. As gravacoes sao as do app.js
 * (saveManagedRequester / renameManagedRequester / deleteManagedRequester). Igual em qualquer tela
 * (o dialogo antigo tambem nao tinha etapas).
 */
import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import { app } from "@/adminDialogs/bridge";

export interface RequestersOpenArgs { key: number; clientId: string }

export function RequestersDialog({ args, onClosed }: { args: RequestersOpenArgs; onClosed: () => void }) {
  const client = app.clientById(args.clientId);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [newName, setNewName] = useState("");
  const [, setTick] = useState(0);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const refresh = () => setTick((value) => value + 1);

  useEffect(() => {
    dialogRef.current?.showModal();
    setTimeout(() => searchRef.current?.focus(), 0);
  }, []);

  const close = () => dialogRef.current?.close();
  const term = search.trim();
  const requesters = app.requestersForClient(args.clientId).filter((item) => app.matchesSearch(term, item.name));
  const selected = requesters.find((item) => item.id === selectedId);

  function add() {
    if (app.saveManagedRequester(args.clientId, newName)) {
      setNewName("");
      refresh();
    }
  }

  function edit() {
    if (!selected) {
      app.showAppAlert("Selecione um solicitante para editar.", { type: "warning" });
      return;
    }
    const name = window.prompt("Nome do solicitante:", selected.name);
    if (name === null) return;
    const result = app.renameManagedRequester(selected.id, name);
    if (!result.ok) {
      app.showAppAlert(result.error, { type: "warning" });
      return;
    }
    app.showAppAlert("Solicitante atualizado com sucesso.", { type: "success" });
    refresh();
  }

  async function remove() {
    if (!selected) {
      app.showAppAlert("Selecione um solicitante para excluir.", { type: "warning" });
      return;
    }
    if (!(await app.showAppConfirm(`Excluir o solicitante "${selected.name}"?`))) return;
    app.deleteManagedRequester(selected.id);
    app.showAppAlert("Solicitante excluído com sucesso.", { type: "success" });
    setSelectedId("");
    refresh();
  }

  function onKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key !== "Enter" || event.shiftKey) return;
    const target = event.target as HTMLInputElement;
    if (target.tagName === "BUTTON") return;
    event.preventDefault();
    event.stopPropagation();
    if (target.name === "requesterSearch") nameRef.current?.focus();
    else if (target.name === "requesterName") add();
  }

  return (
    <dialog ref={dialogRef} id="rdClientRequesterDialog" className="rd-client-requester-dialog" onClose={onClosed}>
      <form method="dialog" onSubmit={(event) => event.preventDefault()} onKeyDown={onKeyDown}>
        <div className="dialog-heading">
          <h2>{`Solicitantes - ${client?.name || ""}`}</h2>
          <button className="icon-button" type="button" aria-label="Fechar" onClick={close}>×</button>
        </div>
        <label>Buscar solicitante
          <input ref={searchRef} name="requesterSearch" type="search" placeholder="Digite o nome" value={search} onChange={(event) => setSearch(event.target.value)} />
        </label>
        <div className="requester-manager-list">
          {requesters.length ? requesters.map((item) => (
            <button key={item.id} className={`requester-manager-item${item.id === selectedId ? " active" : ""}`} type="button" onClick={() => setSelectedId(item.id)}>
              <strong>{item.name}</strong>
              <span>{item.id === selectedId ? "Selecionado" : "Selecionar"}</span>
            </button>
          )) : <div className="notification-empty"><strong>Nenhum solicitante encontrado.</strong></div>}
        </div>
        <div className="requester-manager-actions">
          <button className="secondary" type="button" onClick={edit}>Editar selecionado</button>
          <button className="danger-button" type="button" onClick={remove}>Excluir selecionado</button>
        </div>
        <label>Novo solicitante
          <span className="requester-entry-row">
            <input ref={nameRef} name="requesterName" placeholder="Nome do solicitante" value={newName} onChange={(event) => setNewName(event.target.value)} />
            <button className="secondary" type="button" onClick={add}>+</button>
          </span>
        </label>
        <div className="dialog-actions">
          <button className="secondary" type="button" onClick={close}>Fechar</button>
          <button className="primary" type="button" onClick={close}>Concluir</button>
        </div>
      </form>
    </dialog>
  );
}
