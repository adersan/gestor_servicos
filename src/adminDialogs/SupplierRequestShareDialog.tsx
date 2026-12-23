/**
 * "Enviar serviços agora?" (#supplierRequestShareDialog) em React: oferece o envio dos servicos de
 * fornecedor recem-criados pelo WhatsApp. Mesmas classes de CSS e mesmo comportamento da janela
 * antiga: caixas por servico e "Marcar por servico" (todos/nenhum/parcial), saudacao opcional,
 * foco no primeiro "Compartilhar", Enter numa caixa compartilha, depois de compartilhar o botao
 * vira "Compartilhado" e o dialogo fecha quando todos os fornecedores ja foram enviados.
 * O envio em si e shareSupplierRequests (supplier.js), a mesma funcao da janela antiga.
 * Os botoes aqui nao usam os atributos data-* da janela antiga (eles leem a tela antiga).
 */
import { useEffect, useRef, useState } from "react";

import { app, supplierModule } from "@/adminDialogs/bridge";

export interface SupplierRequestShareCard {
  supplierId: string;
  name: string;
  isGroup: boolean;
  destination: string;
  groups: Array<{ name: string; count: number }>;
  items: Array<{ id: string; reference: string; description: string; groupIndex: number }>;
}

export interface SupplierRequestShareOpenArgs { key: number; cards: SupplierRequestShareCard[]; resolve: () => void }

export function SupplierRequestShareDialog({ args, onClosed }: { args: SupplierRequestShareOpenArgs; onClosed: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const buttonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const settled = useRef(false);
  const [checked, setChecked] = useState<Set<string>>(() => new Set(args.cards.flatMap((card) => card.items.map((item) => item.id))));
  const [greeting, setGreeting] = useState<Set<string>>(() => new Set());
  const [shared, setShared] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    dialogRef.current?.showModal();
    // Foco no primeiro "Compartilhar" (e nao no X) para o Enter enviar direto.
    buttonRefs.current[args.cards[0]?.supplierId]?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function finish() {
    if (settled.current) return;
    settled.current = true;
    args.resolve();
  }

  function close() {
    finish();
    dialogRef.current?.close();
  }

  function toggleEntry(id: string) {
    setChecked((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  function toggleGroup(card: SupplierRequestShareCard, groupIndex: number, on: boolean) {
    setChecked((current) => {
      const next = new Set(current);
      card.items.filter((item) => item.groupIndex === groupIndex).forEach((item) => { if (on) next.add(item.id); else next.delete(item.id); });
      return next;
    });
  }

  async function share(card: SupplierRequestShareCard) {
    if (shared.has(card.supplierId)) return;
    try {
      await supplierModule().shareSupplierRequests(
        card.supplierId,
        card.items.filter((item) => checked.has(item.id)).map((item) => item.id),
        greeting.has(card.supplierId),
      );
      // Fecha quando todos os fornecedores ja foram enviados; para compartilhar de novo
      // existe o botao nos Detalhes do lancamento (cliente e fornecedor).
      const nextShared = new Set(shared).add(card.supplierId);
      setShared(nextShared);
      const pending = args.cards.find((item) => !nextShared.has(item.supplierId));
      if (pending) buttonRefs.current[pending.supplierId]?.focus();
      else close();
    } catch (error) {
      if ((error as { name?: string })?.name !== "AbortError") {
        app.showAppAlert("Não foi possível abrir o compartilhamento do WhatsApp.", { type: "error" });
      }
    }
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLDialogElement>) {
    // Botao focado ja responde ao Enter sozinho; nas caixas de marcar, Enter compartilha.
    if (event.key !== "Enter" || (event.target as HTMLElement).tagName === "BUTTON") return;
    event.preventDefault();
    const cardEl = (event.target as HTMLElement).closest("[data-rd-share-card]") as HTMLElement | null;
    const own = args.cards.find((card) => card.supplierId === cardEl?.dataset.rdShareCard);
    const target = own || args.cards.find((card) => !shared.has(card.supplierId));
    if (target && !shared.has(target.supplierId)) void share(target);
  }

  return (
    <dialog
      ref={dialogRef}
      id="rdSupplierRequestShareDialog"
      className="supplier-request-share-dialog"
      onKeyDown={onKeyDown}
      onCancel={(event) => { event.preventDefault(); close(); }}
      onClose={() => { finish(); onClosed(); }}
    >
      <div className="supplier-request-share-content">
        <div className="dialog-heading">
          <div><span className="eyebrow">Solicitação ao fornecedor</span><h2>Enviar serviços agora?</h2></div>
          <button className="icon-button" type="button" onClick={close}>×</button>
        </div>
        <p className="meta">Marque os serviços. Para grupos, escolha o grupo quando o WhatsApp abrir.</p>
        <div className="supplier-request-share-list">
          {args.cards.map((card) => (
            <section className="supplier-request-share-card" key={card.supplierId} data-rd-share-card={card.supplierId}>
              <div><h3>{card.name}</h3><span>{card.destination}</span></div>
              {card.groups.length > 1 && (
                <div className="supplier-share-groups">
                  <span>Marcar por serviço</span>
                  {card.groups.map((group, index) => {
                    const members = card.items.filter((item) => item.groupIndex === index);
                    const count = members.filter((item) => checked.has(item.id)).length;
                    return (
                      <label className="supplier-share-group" key={index}>
                        <input
                          type="checkbox"
                          checked={count === members.length}
                          ref={(el) => { if (el) el.indeterminate = count > 0 && count < members.length; }}
                          onChange={(event) => toggleGroup(card, index, event.target.checked)}
                        />
                        <span>{group.name} ({group.count})</span>
                      </label>
                    );
                  })}
                </div>
              )}
              {card.items.map((item) => (
                <label className="supplier-share-option" key={item.id}>
                  <input type="checkbox" checked={checked.has(item.id)} onChange={() => toggleEntry(item.id)} />
                  <span><strong>{item.reference}</strong><small>{item.description}</small></span>
                </label>
              ))}
              <label className="supplier-share-greeting">
                <input
                  type="checkbox"
                  checked={greeting.has(card.supplierId)}
                  onChange={(event) => setGreeting((current) => {
                    const next = new Set(current);
                    if (event.target.checked) next.add(card.supplierId); else next.delete(card.supplierId);
                    return next;
                  })}
                />
                <span>Incluir saudação</span>
              </label>
              <button
                className="primary"
                type="button"
                ref={(el) => { buttonRefs.current[card.supplierId] = el; }}
                disabled={shared.has(card.supplierId)}
                onClick={() => void share(card)}
              >
                {shared.has(card.supplierId) ? "Compartilhado" : card.isGroup ? "Compartilhar no WhatsApp" : "Enviar pelo WhatsApp"}
              </button>
            </section>
          ))}
        </div>
        <button className="secondary full" type="button" onClick={close}>Agora não</button>
      </div>
    </dialog>
  );
}
