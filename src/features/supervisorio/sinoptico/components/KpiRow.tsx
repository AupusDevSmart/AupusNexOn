import { Activity, Gauge, Waves, Zap, type LucideIcon } from "lucide-react";
import NumberFlow from "@number-flow/react";
import { ComDica } from "@/components/ui/com-dica";
import { Skeleton } from "@/components/ui/skeleton";
import { useGrandezasAgregadas } from "../hooks/useGrandezasAgregadas";
import { useCapacidadesInstalacao } from "../hooks/useCapacidadesInstalacao";
import { AvisoSemComunicacao } from "./AvisoSemComunicacao";
import { useFontesGrandezas } from "./GrandezasEletricasPanel";
import { usePlano } from "./plano";
import { cn } from "@/lib/utils";

interface KpiRowProps {
  unidadeId: string;
}

/**
 * Faixa de KPIs agregados dos Power Meters (R2).
 * Campos reais do M160: Pt (W → exibido em kW), Va/Vb/Vc (L-N), Ia/Ib/Ic, FP = Pt/St.
 * Frequência e L-L não existem no M160 (decisão: removidos).
 */
/** Número da leitura (primeiro campo presente). */
function lido(d: Record<string, unknown> | null | undefined, ...ks: string[]): number | null {
  if (!d) return null;
  for (const k of ks) {
    const v = d[k];
    if (v == null || v === "") continue;
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
}
const mediaDe = (vs: Array<number | null>) => {
  const ok = vs.filter((v): v is number => v != null);
  return ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : null;
};

/** Uma célula da faixa: rótulo curto em cima, número animado (NumberFlow) embaixo. */
function Celula({ icon: Icon, titulo, abrev, valor, dec, unidade, legenda, loading }: {
  icon: LucideIcon; titulo: string; abrev: string; valor: number | null; dec: number; unidade?: string; legenda: string; loading?: boolean;
}) {
  return (
    <ComDica dica={`${titulo} · ${legenda}`} lado="bottom">
      <div className="flex min-w-0 flex-col gap-0.5 px-2.5 py-1.5" tabIndex={0} aria-label={titulo}>
        <span className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
          <Icon className="h-3 w-3 shrink-0" aria-hidden />
          <span className="truncate">{abrev}</span>
        </span>
        {loading ? (
          <Skeleton className="h-5 w-14 rounded-sm" />
        ) : (
          <span className="flex items-baseline gap-1 truncate text-base font-semibold leading-tight tabular-nums text-foreground @[30rem]:text-lg">
            {valor == null ? (
              <span className="text-muted-foreground">—</span>
            ) : (
              <NumberFlow value={valor} locales="pt-BR" format={{ minimumFractionDigits: dec, maximumFractionDigits: dec }} />
            )}
            {unidade && <span className="text-[11px] font-normal text-muted-foreground">{unidade}</span>}
          </span>
        )}
      </div>
    </ComDica>
  );
}

/** Faixa única com as 4 leituras: potência ativa, reativa, FP e frequência (tensão/corrente
 *  ficam no quadro de grandezas). Uma borda só, divisórias finas — sem 4 cards soltos. */
function Cards({ p, q, fp, f, legenda, loading }: {
  p: number | null; q: number | null; fp: number | null; f: number | null; legenda: string; loading?: boolean;
}) {
  const plano = usePlano();
  return (
    <div className={cn("grid grid-cols-4 divide-x divide-border/70", !plano && "rounded-md border bg-card")}>
      <Celula icon={Zap} titulo="Potência ativa" abrev="Ativa" valor={p} dec={1} unidade="kW" legenda={legenda} loading={loading} />
      <Celula icon={Waves} titulo="Potência reativa" abrev="Reativa" valor={q} dec={1} unidade="kvar" legenda={legenda} loading={loading} />
      <Celula icon={Gauge} titulo="Fator de potência" abrev="FP" valor={fp == null ? null : Math.abs(fp)} dec={2} legenda={legenda} loading={loading} />
      <Celula icon={Activity} titulo="Frequência" abrev="Freq." valor={f != null && f > 0 ? f : null} dec={2} unidade="Hz" legenda={legenda} loading={loading} />
    </div>
  );
}

export function KpiRow({ unidadeId }: KpiRowProps) {
  const { grandezas, loading } = useGrandezasAgregadas(unidadeId);
  const cap = useCapacidadesInstalacao(unidadeId);
  const { fontes } = useFontesGrandezas(unidadeId);
  const plano = usePlano();

  if (cap.carregando) return null;
  // NEXON-110: os cards vêm dos medidores. Sem medição de entrada, saem do 1º equipamento SCS
  // com tensão/corrente (o relé do DJ, por ex.) — a mesma faixa em toda instalação.
  if (!cap.existe("medicao_entrada")) {
    const f = fontes.find((x) => x.tipo === "scs");
    if (!f) return null;
    const d = f.dados;
    const kw = (v: number | null) => (v == null ? null : v / 1000);
    const fp = lido(d, "FPt") ?? mediaDe([lido(d, "cosfi_a"), lido(d, "cosfi_b"), lido(d, "cosfi_c")]);
    return <Cards p={kw(lido(d, "Pt", "pa_total"))} q={kw(lido(d, "Qt", "pr_total"))} fp={fp} f={lido(d, "Freq", "freq")} legenda={`Leitura do ${f.rotulo}`} />;
  }

  return (
    <div className="space-y-1.5">
      {!plano && cap.semComunicacao("medicao_entrada") && <AvisoSemComunicacao capacidade={cap.get("medicao_entrada")} />}
      <Cards p={grandezas?.potenciaKw ?? null} q={grandezas?.reativaKvar ?? null} fp={grandezas?.fatorPotencia ?? null}
        f={grandezas?.frequencia ?? null} legenda="Medidores (soma de potência, média de frequência)" loading={loading} />
    </div>
  );
}
