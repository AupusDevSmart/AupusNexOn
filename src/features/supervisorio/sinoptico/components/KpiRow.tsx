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

export function KpiRow({ unidadeId }: KpiRowProps) {
  const { grandezas, loading } = useGrandezasAgregadas(unidadeId);
  const cap = useCapacidadesInstalacao(unidadeId);
  const { fontes } = useFontesGrandezas(unidadeId);

  if (cap.carregando) return null;
  // NEXON-110: os 4 cards vêm dos medidores. Sem medição de entrada, saem do 1º equipamento SCS
  // com tensão/corrente (o relé do DJ, por ex.) — a mesma faixa em toda instalação.
  if (!cap.existe("medicao_entrada")) {
    const f = fontes.find((x) => x.elemento);
    if (!f) return null;
    const d = f.dados;
    const p = lido(d, "Pt", "pa_total");
    const v = mediaDe([lido(d, "Va", "va"), lido(d, "Vb", "vb"), lido(d, "Vc", "vc")]);
    const kv = v != null && v >= 1000;
    const fp = lido(d, "FPt") ?? mediaDe([lido(d, "cosfi_a"), lido(d, "cosfi_b"), lido(d, "cosfi_c")]);
    const i = mediaDe([lido(d, "Ia", "ia"), lido(d, "Ib", "ib"), lido(d, "Ic", "ic")]);
    const de = `Leitura do ${f.rotulo}`;
    return (
      <div className="grid grid-cols-4 gap-1.5">
        <KpiCard icon={Zap} titulo="Potência ativa" abrev="Pot." valor={fmt(p == null ? null : p / 1000, 1)} unidade="kW" legenda={de} />
        <KpiCard icon={Activity} titulo="Tensão média (L-N)" abrev="Tensão" valor={fmt(v == null ? null : kv ? v / 1000 : v, kv ? 2 : 0)} unidade={kv ? "kV" : "V"} legenda={de} />
        <KpiCard icon={Gauge} titulo="Fator de potência" abrev="FP" valor={fp != null ? Math.abs(fp).toFixed(2) : undefined} legenda={de} />
        <KpiCard icon={Waves} titulo="Corrente média" abrev="Corr." valor={fmt(i, 1)} unidade="A" legenda={de} />
      </div>
    );
  }

  return (
    <div className="space-y-1">
    {cap.semComunicacao("medicao_entrada") && <AvisoSemComunicacao capacidade={cap.get("medicao_entrada")} />}
    <div className="grid grid-cols-4 gap-1.5">
      <KpiCard
        icon={Zap}
        titulo="Potência líquida"
        abrev="Pot."
        valor={fmt(grandezas?.potenciaKw, 1)}
        unidade="kW"
        legenda="Soma dos medidores"
        loading={loading}
      />
      <KpiCard
        icon={Activity}
        titulo="Tensão média (L-N)"
        abrev="Tensão"
        valor={fmt(grandezas?.tensaoMediaLN, 0)}
        unidade="V"
        legenda="Média dos medidores"
        loading={loading}
      />
      <KpiCard
        icon={Gauge}
        titulo="Fator de potência"
        abrev="FP"
        valor={grandezas?.fatorPotencia != null ? grandezas.fatorPotencia.toFixed(2) : undefined}
        legenda="Pt / St dos medidores"
        loading={loading}
      />
      <KpiCard
        icon={Waves}
        titulo="Corrente média"
        abrev="Corr."
        valor={fmt(grandezas?.correnteMedia, 1)}
        unidade="A"
        legenda="Média das fases dos medidores"
        loading={loading}
      />
    </div>
    </div>
  );
}
