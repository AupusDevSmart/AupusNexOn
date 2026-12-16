import { useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Velocimetro } from "@/components/graficos/velocimetro";
import { COR } from "@/components/graficos/cores";
import { FontesDemandaFluxoModal } from "./FontesDemandaFluxoModal";
import { PanelCard } from "./PanelCard";
import { useDemandaFluxo } from "../hooks/useDemandaFluxo";
import { useConfiguracaoDemanda } from "../hooks/useConfiguracaoDemanda";
import { useCapacidadesInstalacao } from "../hooks/useCapacidadesInstalacao";
import { useElementosScs } from "../hooks/useElementosScs";

interface DemandaFluxoPanelProps {
  unidadeId: string;
}

function fmt(v: number | null | undefined): string | undefined {
  if (v == null) return undefined;
  return v.toLocaleString("pt-BR", { maximumFractionDigits: 0 });
}

function pctDe(v: number | null, ref: number | null): number | undefined {
  if (v == null || ref == null || ref <= 0) return undefined;
  return (v / ref) * 100;
}

/**
 * Medidor circular (Gauge do bklit): a demanda atual no centro e o arco
 * preenchido pela % em relacao a demanda contratada. Cor da grandeza (carga
 * azul, geracao verde); quando passa de 100% (acima da contratada) fica ambar.
 */
function GaugeDemanda({
  rotulo,
  valor,
  pct,
  cor,
  contratada,
  aviso,
}: {
  aviso?: string;
  rotulo: string;
  valor?: number | null;
  pct?: number;
  cor: string;
  contratada?: string;
}) {
  const p = Math.min(100, Math.max(0, pct ?? 0));
  const acimaDaContratada = (pct ?? 0) > 100;

  return (
    <div className="flex min-w-0 flex-col items-center gap-1">
      <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        {rotulo}
      </span>

      <Velocimetro
        size={128}
        value={p}
        totalNotches={36}
        activeFill={acimaDaContratada ? COR.consumo : cor}
        valor={valor}
        unidade="kW"
        rotulo={valor != null && pct != null ? `${Math.round(pct)}%` : undefined}
      />

      {aviso ? (
        <span className="text-center text-[10px] font-medium leading-tight text-amber-700 dark:text-amber-300">{aviso}</span>
      ) : (
      <span className="text-center text-[10px] leading-tight text-muted-foreground opacity-70">
        {contratada ? `de ${contratada} kW contratada` : "contratada —"}
      </span>
      )}
    </div>
  );
}

/**
 * Painel Demanda / Fluxo (R4): demanda de Carga e de Geracao como medidores
 * circulares (% da contratada), lado a lado. Sem saldo.
 */
export function DemandaFluxoPanel({ unidadeId }: DemandaFluxoPanelProps) {
  const { cargaKw, geracaoKw, redeKw, temRede, fontes, fontesEscolhidas, demandaCarga, demandaGeracao, loading } = useDemandaFluxo(unidadeId);
  // Rede (medidor de entrada): medidor próprio. Importando compara com a demanda de carga;
  // exportando, com a de geração.
  const redeImporta = (redeKw ?? 0) < 0;
  const redeAbs = redeKw == null ? null : Math.abs(redeKw);
  const redeContratada = redeImporta ? demandaCarga : demandaGeracao;
  // Config PRÓPRIA do painel (fluxo_fontes): não mexe na seleção do gráfico de demanda.
  const { equipamentosDisponiveis, salvarFluxo } = useConfiguracaoDemanda(unidadeId);
  const [configOpen, setConfigOpen] = useState(false);
  // Medição dos equipamentos SCS (ex.: DJ-MED pelo relé) pode ser a Rede.
  const scs = useElementosScs(unidadeId);
  const extrasRede = (scs.data ?? [])
    .filter((e) => (e.medicao || e.dados) && e.fonte_id)
    .map((e) => ({ id: e.fonte_id!.trim(), nome: e.rotulo, detalhe: e.fonte_id!.trim() === e.equipamento_id.trim() ? "SCS" : "SCS · leitura do relé/medidor" }));
  // NEXON-110: só os medidores que existem na instalação (Inversores → Geração, medidor de
  // entrada → Carga, medidor da concessionária → Rede). Sem resposta da API, como antes.
  const cap = useCapacidadesInstalacao(unidadeId);
  // Com fontes escolhidas no modal do painel, mostra exatamente os grupos que têm dispositivo.
  const mostraCarga = fontesEscolhidas ? fontes.carga.length > 0 : cap.existe("carga");
  const mostraGeracao = fontesEscolhidas ? fontes.geracao.length > 0 : cap.existe("geracao");
  const mostraRede = fontesEscolhidas ? fontes.rede.length > 0 : cap.capacidades ? cap.existe("rede") : temRede;
  const n = [mostraCarga, mostraGeracao, mostraRede].filter(Boolean).length;
  const colunas = n >= 3 ? 'grid-cols-3' : n === 2 ? 'grid-cols-2' : 'grid-cols-1';
  if (cap.carregando || n === 0) return null;

  return (
    <>
      <PanelCard
        className="xl:min-h-0"
        action={
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            aria-label="Configurar demanda"
            onClick={() => setConfigOpen(true)}
          >
            <Settings2 className="h-4 w-4" />
          </Button>
        }
      >
        {loading ? (
        <div className={`grid ${colunas} gap-3`} role="status" aria-label="Carregando demanda">
          {Array.from({ length: n }, (_, i) => i).map((i) => (
            <div key={i} className="flex flex-col items-center gap-1">
              <Skeleton className="h-2.5 w-12 rounded-sm" />
              <Skeleton className="h-[100px] w-[100px] rounded-full" />
              <Skeleton className="h-2 w-16 rounded-sm" />
            </div>
          ))}
        </div>
        ) : (
        <div className={`grid flex-1 content-center ${colunas} gap-3`}>
          {mostraCarga && (
          <GaugeDemanda
            rotulo="Carga"
            valor={cargaKw}
            pct={pctDe(cargaKw, demandaCarga)}
            cor={COR.potencia}
            contratada={fmt(demandaCarga)}
          />
          )}
          {mostraGeracao && (
          <GaugeDemanda
            rotulo="Geração"
            valor={geracaoKw}
            pct={pctDe(geracaoKw, demandaGeracao)}
            cor={COR.geracao}
            contratada={fmt(demandaGeracao)}
          />
          )}
          {mostraRede && (
            <GaugeDemanda
              rotulo={redeKw == null ? 'Rede' : redeImporta ? 'Rede · importa' : 'Rede · exporta'}
              valor={redeAbs}
              pct={pctDe(redeAbs, redeContratada)}
              cor={COR.tensao}
              contratada={fmt(redeContratada)}
            />
          )}
        </div>
        )}
      </PanelCard>

      <FontesDemandaFluxoModal
        open={configOpen}
        onOpenChange={setConfigOpen}
        equipamentos={equipamentosDisponiveis}
        fontesAtuais={fontes}
        escolhidas={fontesEscolhidas}
        demandaGeracao={demandaGeracao}
        demandaCarga={demandaCarga}
        extrasRede={extrasRede}
        onSalvar={salvarFluxo}
      />
    </>
  );
}
