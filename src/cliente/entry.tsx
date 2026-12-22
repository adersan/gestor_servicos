import { createRoot } from "react-dom/client";

import { Cliente } from "@/cliente/Cliente";
import "@/index.css";

// Chamado pelo script inline no fim do cliente.html.
window.mountReactCliente = (root: HTMLElement) => {
  createRoot(root).render(<Cliente />);
};
