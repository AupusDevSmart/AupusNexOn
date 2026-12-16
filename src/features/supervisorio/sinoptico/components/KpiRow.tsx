import { Activity, Gauge, Waves, Zap } from "lucide-react";
import { KpiCard } from "./KpiCard";
import { useGrandezasAgregadas } from "../hooks/useGrandezasAgregadas";
import { useCapacidadesInstalacao } from "../hooks/useCapacidadesInstalacao";
import { AvisoSemComunicacao } from "./AvisoSemComunicacao";
import { useFontesGrandezas } from "./GrandezasEletricasPanel";

interface KpiRowProps {
  unidadeId: string;
}

function fmt(v: number | null | undefined, dec = 0): string | undefined {
  if (v == null) return undefined;
  return v.toLocaleString("pt-BR", { minimumFractionDigits: dec, maximumFractionDigits: dec });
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

/** Os 4 cards: potência ativa, reativa, FP e frequência (tensão/corrente ficam no quadro de grandezas). */
function Cards({ p, q, fp, f, legenda, loading }: {
  p: number | null; q: number | null; fp: number | null; f: number | null; legenda: string; loading?: boolean;
}) {
  return (
    <div className="grid grid-cols-4 gap-1.5">
      <KpiCard icon={Zap} titulo="Potência ativa" abrev="Ativa" valor={fmt(p, 1)} unidade="kW" legenda={legenda} loading={loading} />
      <KpiCard icon={Waves} titulo="Potência reativa" abrev="Reativa" valor={fmt(q, 1)} unidade="kvar" legenda={legenda} loading={loading} />
      <KpiCard icon={Gauge} titulo="Fator de potência" abrev="FP" valor={fmt(fp == null ? null : Math.abs(fp), 2)} legenda={legenda} loading={loading} />
      <KpiCard icon={Activity} titulo="Frequência" abrev="Freq." valor={fmt(f != null && f > 0 ? f : null, 2)} unidade="Hz" legenda={legenda} loading={loading} />
    </div>
  );
}

export function KpiRow({ unidadeId }: KpiRowProps) {
  const { grandezas, loading } = useGrandezasAgregadas(unidadeId);
  const cap = useCapacidadesInstalacao(unidadeId);
  const { fontes } = useFontesGrandezas(unidadeId);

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
    <div className="space-y-1">
      {cap.semComunicacao("medicao_entrada") && <AvisoSemComunicacao capacidade={cap.get("medicao_entrada")} />}
      <Cards p={grandezas?.potenciaKw ?? null} q={grandezas?.reativaKvar ?? null} fp={grandezas?.fatorPotencia ?? null}
        f={grandezas?.frequencia ?? null} legenda="Medidores (soma de potência, média de frequência)" loading={loading} />
    </div>
  );
}
