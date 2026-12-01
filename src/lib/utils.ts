import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Camadas do NexON web (NEXON-162). Radix empilha portais no <body> na ordem de
 * abertura, entao camadas com o MESMO z ficam certas sozinhas (a ultima aberta
 * fica por cima):
 *   z-[9999]  Dialog, AlertDialog, Sheet (fundo escuro + conteudo)
 *   z-[10000] Popover, DropdownMenu, Tooltip, Select, Combobox (flutuantes)
 *   z-[10001] Toast
 * Quem passa z-* no className do conteudo leva o fundo escuro junto: senao o
 * conteudo fica ATRAS do proprio fundo e nada mais e clicavel.
 */
export function zDoClassName(className?: string): string | undefined {
  return className?.split(/\s+/).find((t) => /^z-/.test(t))
}
