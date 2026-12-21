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
 * Mobile: coluna unica com scroll (status, KPIs, diagrama, grafico, paineis).
 * Desktop (xl+): tudo cabe em uma tela (100vh, sem scroll da pagina). Status e
 * KPIs no topo; faixa central ocupa o resto (flex-1) dividida em
 * [esquerda 2/3 = diagrama + grafico empilhados | direita 1/3 = os 3 paineis].
 * Como a coluna de paineis usa a altura inteira (diagrama + grafico), as cards
 * cabem sem scroll proprio.
 */
export function SinopticoOverview({ unidadeId, unidadeNome, children }: SinopticoOverviewProps) {
  return (
    <div className="flex h-full flex-col gap-2 overflow-y-auto px-2 pb-2 pt-1 sm:px-3 lg:overflow-hidden">
      {/* Esquerda: diagrama unifilar sozinho (altura inteira).
          Direita: KPIs -> [Grandezas | Demanda] -> grafico -> Alarmes (empilhados). */}
      <div className="grid grid-cols-1 gap-2 lg:min-h-0 lg:flex-1 lg:grid-cols-[1.1fr_1fr]">
        {/* Diagrama unifilar — sozinho na esquerda */}
        <div className="order-1 flex min-h-[60vh] overflow-hidden rounded-sm border border-border lg:min-h-0">
          {children}
        </div>

        <ColunaPaineis unidadeId={unidadeId} unidadeNome={unidadeNome} />
      </div>
    </div>
  );
}

/**
 * Coluna direita (KPIs, grandezas, demanda, gráfico, alarmes). memo: o diagrama
 * chega como `children` novo a cada render da página, o que re-renderizava os
 * painéis e o gráfico junto; isolados, só re-renderizam com os próprios dados.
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
  // Rola quando nao couber (telas baixas / notebook); em telas altas o grafico
  // (flex-1) preenche e nao aparece scroll.
  return (
    <div className="order-2 flex flex-col gap-1.5 lg:min-h-0 lg:overflow-y-auto">
      <KpiRow unidadeId={unidadeId} />

      {/* Grandezas e Demanda lado a lado */}
      {/* Altura do conteúdo (sem esticar): o que sobra vai para o gráfico. */}
      <div className={`grid shrink-0 gap-1.5 empty:hidden ${duas ? "sm:grid-cols-2" : ""}`}>
        <GrandezasEletricasPanel unidadeId={unidadeId} />
        <DemandaFluxoPanel unidadeId={unidadeId} />
      </div>

      {/* Grafico — entre Demanda e Alarmes; fica com tudo o que sobra (via de
          regra o maior bloco da coluna), nunca abaixo de uma altura util. */}
      {/* overflow-hidden: com os alarmes crescendo o gráfico encolhe e o SVG (eixos kV/horas)
          vazava por cima do quadro de alarmes (21/12). */}
      <div className="flex min-h-[260px] flex-1 flex-col overflow-hidden">
        <GraficoConfiguravelPanel unidadeId={unidadeId} />
      </div>

      {/* Alarmes — altura do conteudo: vazio fica minimo; com alarmes cresce
          ate 35% da coluna e rola por dentro, tirando espaco do grafico. */}
      <AlarmesAtivosPanel
        unidadeId={unidadeId}
        unidadeNome={unidadeNome}
        className="h-auto shrink-0 lg:max-h-[35%]"
      />
    </div>
  );
});
