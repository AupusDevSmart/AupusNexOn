import { useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import NumberFlow from "@number-flow/react";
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
 * Medidor horizontal: rótulo e valor na linha de cima, trilho com a % da contratada
 * embaixo. Cor da grandeza; passou de 100% fica âmbar e o trilho mostra o excesso.
 * Ocupa um terço da altura do velocímetro antigo e lê-se igual de longe.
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
  const acima = (pct ?? 0) > 100;
  // Escala do trilho: 0–100% normalmente; acima disso a escala estica e a marca da
  // contratada fica onde está o 100%.
  const escala = acima ? Math.min(pct ?? 100, 200) : 100;
  const preenchido = Math.max(0, Math.min(100, ((pct ?? 0) / escala) * 100));
  const marca = (100 / escala) * 100;
  const corBarra = acima ? COR.consumo : cor;

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="flex items-baseline justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: corBarra }} aria-hidden />
          <span className="truncate">{rotulo}</span>
        </span>
        <span className="flex shrink-0 items-baseline gap-1">
          <span className="text-base font-semibold leading-none tabular-nums text-foreground">
            {valor == null ? "—" : <NumberFlow value={valor} locales="pt-BR" format={{ maximumFractionDigits: 1, minimumFractionDigits: 1 }} />}
          </span>
          <span className="text-[11px] text-muted-foreground">kW</span>
          {pct != null && valor != null && (
            <span className={`ml-1 text-[11px] font-semibold tabular-nums ${acima ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground"}`}>
              {Math.round(pct)}%
            </span>
          )}
        </span>
      </div>
      <div
        className="relative h-1.5 rounded-full bg-muted"
        role="meter"
        aria-label={`${rotulo}: ${Math.round(pct ?? 0)}% da contratada`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pct ?? 0)}
      >
        <span
          className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-700 ease-out motion-reduce:transition-none"
          style={{ width: `${preenchido}%`, backgroundColor: corBarra }}
        />
        {acima && <span className="absolute -inset-y-0.5 w-px bg-foreground/70" style={{ left: `${marca}%` }} aria-hidden />}
      </div>
      {aviso ? (
        <span className="text-[11px] font-medium leading-tight text-amber-700 dark:text-amber-300">{aviso}</span>
      ) : (
        <span className="text-[11px] leading-tight text-muted-foreground">
          {contratada ? `de ${contratada} kW contratada` : "sem demanda contratada"}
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
  if (cap.carregando || n === 0) return null;

  return (
    <>
      <PanelCard
        titulo="Demanda"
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
        <div className="flex flex-col gap-3" role="status" aria-label="Carregando demanda">
          {Array.from({ length: n }, (_, i) => i).map((i) => (
            <div key={i} className="flex flex-col gap-1.5">
              <Skeleton className="h-3 w-full rounded-sm" />
              <Skeleton className="h-1.5 w-full rounded-full" />
            </div>
          ))}
        </div>
        ) : (
        <div className="flex flex-1 flex-col justify-center gap-2.5">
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
              // Sem leitura não há sentido do fluxo: qualquer contratada aqui seria chute.
              aviso={redeKw == null ? "sem leitura do medidor da rede" : undefined}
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
