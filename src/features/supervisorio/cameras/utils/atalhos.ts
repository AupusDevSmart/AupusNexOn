/** Onde a seta ou a letra já tem dono: campo de texto, controle deslizante. */
const COM_DONO = 'input,textarea,select,[contenteditable="true"],[role="slider"],[role="separator"]';
/** Janela, folha ou menu aberto por cima da aba (a ajuda dos atalhos não conta). */
const POR_CIMA = '[role="dialog"]:not([data-atalhos]),[role="alertdialog"],[role="menu"],[role="listbox"]';

/** A tecla é da aba Câmeras? Não rouba de quem já tratou, de campo nem de janela aberta. */
export function atalhoLiberado(e: KeyboardEvent): boolean {
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return false;
  if (e.target instanceof Element && e.target.closest(COM_DONO)) return false;
  return !document.querySelector(POR_CIMA);
}

/** Vizinho na lista, dando a volta nas pontas; sem atual, o primeiro (ou o último, andando para trás). */
export function vizinho<T extends { id: string }>(lista: T[], atualId: string | null | undefined, passo: number): T | null {
  if (lista.length === 0) return null;
  const i = lista.findIndex((x) => x.id === atualId);
  if (i < 0) return passo > 0 ? lista[0] : lista[lista.length - 1];
  return lista[(((i + passo) % lista.length) + lista.length) % lista.length];
}
