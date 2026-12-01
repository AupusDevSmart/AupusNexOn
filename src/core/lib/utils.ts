import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * Unwrap API response that may be wrapped in multiple layers:
 * - { success, data: { data: [...], pagination } } (NexOn raw)
 * - { data: [...], pagination } (after interceptor unwrap)
 * - [...] (already unwrapped array)
 *
 * Returns { data: any[], pagination: any }
 */
export function unwrapApiResponse(responseData: any): { data: any[]; pagination: any } {
  if (!responseData) return { data: [], pagination: {} };

  // Already an array
  if (Array.isArray(responseData)) return { data: responseData, pagination: {} };

  // { success, data: { data: [...], pagination } }
  if (responseData.success !== undefined && responseData.data) {
    return unwrapApiResponse(responseData.data);
  }

  // { data: [...], pagination: {...} }
  if (Array.isArray(responseData.data)) {
    return { data: responseData.data, pagination: responseData.pagination || {} };
  }

  // { data: { data: [...], pagination } } (double wrapped)
  if (responseData.data?.data && Array.isArray(responseData.data.data)) {
    return { data: responseData.data.data, pagination: responseData.data.pagination || responseData.pagination || {} };
  }

  // Fallback
  return { data: [], pagination: {} };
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
