import type { ReactNode } from 'react';

/**
 * Molde único das abas de Relatórios (NEXON-168):
 *   BarraRelatorio  parâmetros (unidade, período) à esquerda · ações (Ver PDF, Baixar) à direita
 *   Painel          prévia do relatório
 *   Painel          "Envio automático", quando o relatório tem envio
 */
export function BarraRelatorio({ parametros, acoes }: { parametros: ReactNode; acoes?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-3 lg:flex-row lg:items-end">
      <div className="grid min-w-0 flex-1 grid-cols-1 gap-3 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-end">{parametros}</div>
      {acoes && <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap lg:justify-end">{acoes}</div>}
    </div>
  );
}

/** Parâmetro da barra: rótulo em cima do controle. `largura` vale só no desktop (lg). */
export function Parametro({ rotulo, children, largura = 'lg:w-64' }: { rotulo: ReactNode; children: ReactNode; largura?: string }) {
  return (
    <label className={`flex min-w-0 flex-col gap-1.5 ${largura}`}>
      <span className="text-xs font-medium text-muted-foreground">{rotulo}</span>
      {children}
    </label>
  );
}

/** Fundo da prévia de documento A4: rola na horizontal só por dentro do painel. */
export function FolhaPrevia({ children }: { children: ReactNode }) {
  return (
    <div className="-m-4 overflow-x-auto bg-muted/40 p-4">
      <div className="mx-auto w-fit rounded-md border bg-white">{children}</div>
    </div>
  );
}
