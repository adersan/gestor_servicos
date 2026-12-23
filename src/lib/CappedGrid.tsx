import { useLayoutEffect, useRef, type ReactNode } from "react";

// Lista em cards com rolagem interna: mostra ate `limit` cards (completando a
// linha do ultimo) e rola o resto por dentro, para os botoes e filtros acima
// da lista continuarem alcancaveis sem rolar a pagina inteira. Mesmo objetivo
// das tabelas de 8 linhas (Pagamentos), so que a altura e medida nos cards
// reais, ja que o numero de colunas muda com a largura da tela.
export function CappedGrid({ className, limit = 8, children }: { className: string; limit?: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const measure = () => {
      const kids = Array.from(el.children) as HTMLElement[];
      if (kids.length <= limit) {
        el.style.maxHeight = "";
        return;
      }
      // Lista escondida (aba fechada): sem medida valida, nao limita nada.
      if (!kids[0].getBoundingClientRect().height) {
        el.style.maxHeight = "";
        return;
      }
      const top = el.getBoundingClientRect().top - el.scrollTop;
      const limitTop = kids[limit - 1].getBoundingClientRect().top;
      let bottom = 0;
      for (const kid of kids) {
        const rect = kid.getBoundingClientRect();
        if (rect.top <= limitTop + 1) bottom = Math.max(bottom, rect.bottom);
      }
      el.style.maxHeight = `${Math.ceil(bottom - top)}px`;
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    Array.from(el.children).forEach((kid) => observer.observe(kid));
    return () => observer.disconnect();
  });

  return (
    <div ref={ref} className={`${className} overflow-y-auto`}>
      {children}
    </div>
  );
}
