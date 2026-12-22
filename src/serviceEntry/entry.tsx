import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

import type { ServiceEntry } from "@/types/global";
import type { ImportRequest } from "@/serviceEntry/bridge";
import { ServiceEntryDialog, type OpenArgs } from "@/serviceEntry/ServiceEntryDialog";
import "@/index.css";

function ServiceEntryHost() {
  const [args, setArgs] = useState<OpenArgs | null>(null);
  useEffect(() => {
    // Chamado por openEntryForm (app.js) no desktop quando o dialogo React esta ligado.
    window.openReactServiceEntry = (item, preferredClientId = "", request = null) => {
      setArgs({ key: Date.now(), item: item || null, preferredClientId: preferredClientId || "", request: request || null });
    };
    return () => { delete window.openReactServiceEntry; };
  }, []);
  if (!args) return null;
  return <ServiceEntryDialog key={args.key} args={args} onClosed={() => setArgs((current) => (current?.key === args.key ? null : current))} />;
}

window.mountReactServiceEntry = (root: HTMLElement) => {
  createRoot(root).render(<ServiceEntryHost />);
};

declare global {
  interface Window {
    openReactServiceEntry?: (item?: ServiceEntry | null, preferredClientId?: string, request?: ImportRequest | null) => void;
    mountReactServiceEntry?: (root: HTMLElement) => void;
  }
}
