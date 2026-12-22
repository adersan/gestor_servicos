import { createRoot } from "react-dom/client";

import { Fornecedor } from "@/fornecedor/Fornecedor";
import "@/index.css";

// Chamado pelo script inline no fim do fornecedor.html, so quando a flag
// "gestor-servicos-react-fornecedor" esta ligada.
window.mountReactFornecedor = (root: HTMLElement) => {
  createRoot(root).render(<Fornecedor />);
};
