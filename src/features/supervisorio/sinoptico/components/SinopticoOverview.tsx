import { memo, useRef } from "react";
import type { CSSProperties, ReactNode } from "react";
import { useEstadoLembrado } from "@/hooks/useEstadoLembrado";
import { KpiRow } from "./KpiRow";
import { GrandezasEletricasPanel, useTemGrandezas } from "./GrandezasEletricasPanel";
import { DemandaFluxoPanel } from "./DemandaFluxoPanel";
import { AlarmesAtivosPanel } from "./AlarmesAtivosPanel";
import { GraficoConfiguravelPanel } from "./GraficoConfiguravelPanel";
import { textoSemComunicacao, useCapacidadesInstalacao } from "../hooks/useCapacidadesInstalacao";
import { PlanoContext } from "./plano";
import { DivisoriaPaineis, LEITURAS_PADRAO, limitarLeituras } from "./DivisoriaPaineis";
import { WifiOff } from "lucide-react";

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
  const gradeRef = useRef<HTMLDivElement>(null);
  const [guardado, setLeituras] = useEstadoLembrado<number>("sinoptico:largura-leituras", LEITURAS_PADRAO);
  const leituras = limitarLeituras(guardado);
  return (
    <div className="flex h-full flex-col overflow-y-auto p-1.5 sm:p-2 xl:overflow-hidden">
      {/* Esquerda: unifilar (mínimo 480px). Direita: Leituras, 45% por padrão (NEXON-251) e
          ajustável na divisória; o mínimo de cada lado vale sobre a % escolhida. */}
      <div
        ref={gradeRef}
        style={{ "--leituras": `${leituras}%` } as CSSProperties}
        className="grid grid-cols-1 gap-2 xl:min-h-0 xl:flex-1 xl:grid-cols-[minmax(480px,1fr)_8px_minmax(400px,var(--leituras))] xl:gap-x-0"
      >
        <div className="order-1 flex min-h-[60vh] overflow-hidden rounded-md border border-border bg-card animate-in fade-in-0 duration-300 xl:min-h-0">
          {children}
        </div>

        <DivisoriaPaineis gradeRef={gradeRef} valor={leituras} onChange={setLeituras} />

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
      {/* Painel de leituras: UMA superfície (status ao vivo, KPIs, fases, demanda) em vez
          de quatro cartões; as seções se separam por linha fina. */}
      <PlanoContext.Provider value={true}>
        <div
          style={e(0).style}
          className={`${e(0).className} flex shrink-0 flex-col divide-y divide-border/70 overflow-hidden rounded-md border bg-card`}
        >
          <CabecalhoLeituras unidadeId={unidadeId} />
          <div className="empty:hidden">
            <KpiRow unidadeId={unidadeId} />
          </div>
          <div
            className={`grid divide-y divide-border/70 empty:hidden ${duas ? "@[34rem]:grid-cols-2 @[34rem]:divide-x @[34rem]:divide-y-0" : ""}`}
          >
            <GrandezasEletricasPanel unidadeId={unidadeId} />
            <DemandaFluxoPanel unidadeId={unidadeId} />
          </div>
        </div>
      </PlanoContext.Provider>

      {/* Gráfico: fica com tudo o que sobra, nunca abaixo de uma altura útil.
          overflow-hidden: com os alarmes crescendo o gráfico encolhe e o SVG (eixos kV/horas)
          vazava por cima do quadro de alarmes (21/12). */}
      <div style={e(1).style} className={`${e(1).className} flex min-h-[240px] flex-1 flex-col overflow-hidden`}>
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

/**
 * Cabeçalho do painel de leituras: um estado só para a medição da unidade — "Ao vivo"
 * (ponto pulsando) ou o motivo de não haver leitura. Substitui os avisos repetidos que
 * cada bloco mostrava.
 */
function CabecalhoLeituras({ unidadeId }: { unidadeId: string }) {
  const cap = useCapacidadesInstalacao(unidadeId);
  const chave = cap.semComunicacao("medicao_entrada")
    ? "medicao_entrada"
    : cap.semComunicacao("grandezas_eletricas")
      ? "grandezas_eletricas"
      : null;
  return (
    <div className="flex h-9 items-center justify-between gap-2 px-3">
      <h3 className="text-[13px] font-semibold tracking-tight text-foreground">Leituras</h3>
      {cap.carregando ? null : chave ? (
        <span className="flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
          <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden />
          <span className="truncate">{textoSemComunicacao(cap.get(chave))}</span>
        </span>
      ) : (
        <span className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
          <span className="relative flex h-2 w-2" aria-hidden>
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-60 motion-reduce:animate-none" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
          </span>
          Ao vivo
        </span>
      )}
    </div>
  );
}
