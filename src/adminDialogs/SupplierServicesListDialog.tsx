/**
 * "Serviços de <fornecedor>" (#supplierServicesDialog) em React: lista de custos do fornecedor com
 * busca, seleção por caixa/linha, Editar selecionado, Excluir selecionados e Adicionar serviço.
 * Mesmas classes de CSS do diálogo antigo; a exclusão em lote é a mesma do supplier.js
 * (deleteSupplierServices) e a lista se redesenha quando os dados mudam (refreshReactSupplierServicesList).
 */
import { useEffect, useRef, useState } from "react";

import { adminState, app, formatMoney, supplierModule } from "@/adminDialogs/bridge";

export interface SupplierServicesListOpenArgs { key: number; supplierId: string }

export function SupplierServicesListDialog({ args, onClosed }: { args: SupplierServicesListOpenArgs; onClosed: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [, setTick] = useState(0);

  useEffect(() => {
    dialogRef.current?.showModal();
    const refresh = () => setTick((value) => value + 1);
    (window as unknown as { refreshReactSupplierServicesList?: () => void }).refreshReactSupplierServicesList = refresh;
    return () => { delete (window as unknown as { refreshReactSupplierServicesList?: () => void }).refreshReactSupplierServicesList; };
  }, []);

  const state = adminState();
  const supplierName = state.suppliers.find((item) => item.id === args.supplierId)?.name || "fornecedor";
  const services = state.supplierServices.filter((item) =>
    item.supplierId === args.supplierId && app.matchesSearch(search.trim(), [item.code, item.name].join(" ")));
  const visibleIds = services.map((item) => item.id);
  const checked = selected.filter((id) => state.supplierServices.some((item) => item.id === id));
  const allChecked = visibleIds.length > 0 && visibleIds.every((id) => checked.includes(id));

  const close = () => dialogRef.current?.close();
  const toggle = (id: string) => setSelected((current) => (current.includes(id) ? current.filter((value) => value !== id) : [...current, id]));

  async function removeSelected() {
    const deleted = await supplierModule().deleteSupplierServices(checked);
    if (deleted) setSelected([]);
  }

  function editSelected() {
    const item = supplierModule().supplierServiceById(checked[0]);
    if (item) supplierModule().openSupplierService(item);
  }

  return (
    <dialog ref={dialogRef} id="rdSupplierServicesDialog" className="wide-dialog" onClose={onClosed}>
      <div className="supplier-report-dialog">
        <div className="dialog-heading">
          <div><span className="eyebrow">Custos</span><h2>{`Serviços de ${supplierName}`}</h2></div>
          <button className="icon-button" type="button" aria-label="Fechar" onClick={close}>×</button>
        </div>
        <div className="section-heading compact-heading">
          <input
            id="rdSupplierServicesDialogSearch"
            type="search"
            placeholder="Buscar serviço ou código"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <div className="heading-actions">
            {checked.length === 1 && <button className="table-action" type="button" onClick={editSelected}>Editar selecionado</button>}
            {checked.length > 0 && <button className="danger-button" type="button" onClick={removeSelected}>Excluir selecionados</button>}
            <button className="primary" type="button" onClick={() => supplierModule().openSupplierService(null, args.supplierId)}>Adicionar serviço</button>
          </div>
        </div>
        <div>
          {services.length ? (
            <div className="catalog-table-wrap supplier-services-table-wrap">
              <table className="catalog-table supplier-services-table">
                <thead>
                  <tr>
                    <th><input type="checkbox" checked={allChecked} onChange={(event) => setSelected(event.target.checked ? visibleIds : [])} /></th>
                    <th>Código</th><th>Serviço</th><th>Custo</th>
                  </tr>
                </thead>
                <tbody>
                  {services.map((item) => (
                    <tr key={item.id} onClick={() => toggle(item.id)}>
                      <td><input type="checkbox" checked={checked.includes(item.id)} onClick={(event) => event.stopPropagation()} onChange={() => toggle(item.id)} /></td>
                      <td>{item.code || "-"}</td>
                      <td>{item.name}</td>
                      <td>{formatMoney(item.cost)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty"><strong>Nenhum registro.</strong><span>Use os botões acima para começar.</span></div>
          )}
        </div>
        <div className="dialog-actions">
          <button className="secondary" type="button" onClick={close}>Fechar</button>
        </div>
      </div>
    </dialog>
  );
}
