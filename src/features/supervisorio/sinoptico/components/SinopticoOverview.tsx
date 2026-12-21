import { memo } from "react";
import type { ReactNode } from "react";
import { KpiRow } from "./KpiRow";
import { GrandezasEletricasPanel, useTemGrandezas } from "./GrandezasEletricasPanel";
import { DemandaFluxoPanel } from "./DemandaFluxoPanel";
import { AlarmesAtivosPanel } from "./AlarmesAtivosPanel";
import { GraficoConfiguravelPanel } from "./GraficoConfiguravelPanel";
import { useCapacidadesInstalacao } from "../hooks/useCapacidadesInstalacao";

interface SinopticoOverviewProps {
  unidadeId: string;
  unidadeNome?: string;
  plantaNome?: string;
  /** O diagrama unifilar (DiagramV2Wrapper) renderizado pela pagina. */
  children: ReactNode;
}

/**
 * Layout responsivo do sinoptico ao redor do diagrama unifilar.
 *
 * Abaixo de xl: coluna única com scroll (diagrama, KPIs, painéis, gráfico).
 * xl+: tudo numa tela, sem scroll da página — diagrama à esquerda (flex) e coluna
 * de leitura à direita. Usa o mesmo breakpoint (xl) do gráfico, que só estica
 * para preencher a partir de xl: com lg sobrava faixa vazia entre 1024 e 1280.
 */
export function SinopticoOverview({ unidadeId, unidadeNome, children }: SinopticoOverviewProps) {
  return (
    <div className="flex h-full flex-col overflow-y-auto p-1.5 sm:p-2 xl:overflow-hidden">
      {/* Esquerda: diagrama unifilar (a maior parte da tela). Direita: coluna de leitura
          com largura própria (36%, mínimo 400px) — antes dividia quase meio a meio. */}
      <div className="grid grid-cols-1 gap-2 xl:min-h-0 xl:flex-1 xl:grid-cols-[minmax(0,1fr)_minmax(400px,36%)]">
        <div className="order-1 flex min-h-[60vh] overflow-hidden rounded-md border border-border bg-card animate-in fade-in-0 duration-300 xl:min-h-0">
          {children}
        </div>

        <ColunaPaineis unidadeId={unidadeId} unidadeNome={unidadeNome} />
      </div>
    </div>
  );
}

/** Entrada escalonada dos blocos da coluna (uma vez, ao abrir a aba). Some com reduced-motion. */
const entrada = (i: number) => ({
  className: "animate-in fade-in-0 slide-in-from-bottom-1 fill-mode-both duration-300 ease-out motion-reduce:animate-none",
  style: { animationDelay: `${60 + i * 50}ms` },
});

/**
 * Coluna direita (KPIs, grandezas, demanda, gráfico, alarmes). memo: o diagrama
 * chega como `children` novo a cada render da página, o que re-renderizava os
 * painéis e o gráfico junto; isolados, só re-renderizam com os próprios dados.
 * É um container (@container): Grandezas e Demanda só ficam lado a lado quando a
 * coluna tem largura para isso (monitor largo); senão empilham sem espremer.
 */
const ColunaPaineis = memo(function ColunaPaineis({
  unidadeId,
  unidadeNome,
}: {
  unidadeId: string;
  unidadeNome?: string;
}) {
  // NEXON-110: cada painel some sozinho se a instalação não tem o medidor; a grade se ajusta.
  const cap = useCapacidadesInstalacao(unidadeId);
  const temGrandezas = useTemGrandezas(unidadeId);
  const duas = temGrandezas && (cap.existe("carga") || cap.existe("geracao") || cap.existe("rede"));
  const e = entrada;
  return (
    <div className="@container order-2 flex flex-col gap-2 xl:min-h-0 xl:overflow-y-auto">
      <div style={e(0).style} className={`${e(0).className} empty:hidden`}>
        <KpiRow unidadeId={unidadeId} />
      </div>

      {/* Altura do conteúdo (sem esticar): o que sobra vai para o gráfico. */}
      <div
        style={e(1).style}
        className={`${e(1).className} grid shrink-0 gap-2 empty:hidden ${duas ? "@[34rem]:grid-cols-2" : ""}`}
      >
        <GrandezasEletricasPanel unidadeId={unidadeId} />
        <DemandaFluxoPanel unidadeId={unidadeId} />
      </div>

      {/* Gráfico: fica com tudo o que sobra, nunca abaixo de uma altura útil.
          overflow-hidden: com os alarmes crescendo o gráfico encolhe e o SVG (eixos kV/horas)
          vazava por cima do quadro de alarmes (21/12). */}
      <div style={e(2).style} className={`${e(2).className} flex min-h-[240px] flex-1 flex-col overflow-hidden`}>
        <GraficoConfiguravelPanel unidadeId={unidadeId} />
      </div>

      {/* Alarmes — altura do conteudo: vazio vira só um link; com alarmes cresce
          ate 35% da coluna e rola por dentro, tirando espaco do grafico. */}
      <AlarmesAtivosPanel
        unidadeId={unidadeId}
        unidadeNome={unidadeNome}
        className="h-auto shrink-0 xl:max-h-[35%]"
      />
    </div>
  );
});
