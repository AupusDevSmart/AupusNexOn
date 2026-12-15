import { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/config/api";

/**
 * Equipamentos com SCS da instalação (DJ, medidor, carregador…) + a última leitura de cada um,
 * de GET /iot/unidade/:id/elementos-scs. `fonte_id` é quem publica a leitura (o PM/SSU associado
 * ou o relé que lê o DJ) — é dele que sai a curva do dia.
 */
export interface ElementoScs {
  equipamento_id: string;
  fonte_id?: string;
  rotulo: string;
  tipo: string | null;
  comando: boolean;
  status: boolean;
  medicao: boolean;
  dados: Record<string, unknown> | null;
  ts: string | null;
}

export function useElementosScs(unidadeId?: string) {
  const uid = unidadeId?.trim() ?? "";
  return useQuery({
    queryKey: ["elementos-scs", uid],
    enabled: !!uid,
    refetchInterval: 30_000,
    queryFn: async (): Promise<ElementoScs[]> => {
      const r = await api.get(`/iot/unidade/${uid}/elementos-scs`);
      const corpo = r?.data?.data?.data ?? r?.data?.data ?? r?.data;
      return Array.isArray(corpo?.elementos) ? corpo.elementos : [];
    },
  });
}

// ---- Escolha (engrenagem): por instalação, no navegador. null = todos com leitura. ----
const CHAVE = (uid: string) => `nexon:scs-graficos:${uid}`;
const EVENTO = "nexon-scs-selecao";

function lerSelecao(uid: string): string[] | null {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE(uid)) ?? "null");
    return Array.isArray(v) ? v.map(String) : null;
  } catch {
    return null;
  }
}

/** Equipamentos SCS escolhidos para os medidores e gráficos (o card de cima e o gráfico usam a mesma escolha). */
export function useSelecaoScs(unidadeId: string | undefined, elementos: ElementoScs[] | undefined) {
  const uid = unidadeId?.trim() ?? "";
  const [salva, setSalva] = useState<string[] | null>(() => (uid ? lerSelecao(uid) : null));
  useEffect(() => {
    setSalva(uid ? lerSelecao(uid) : null);
    const sync = () => setSalva(uid ? lerSelecao(uid) : null);
    window.addEventListener(EVENTO, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(EVENTO, sync);
      window.removeEventListener("storage", sync);
    };
  }, [uid]);

  const comLeitura = useMemo(() => (elementos ?? []).filter((e) => e.dados && Object.keys(grandezasScs(e.dados)).length > 0), [elementos]);
  const selecionados = useMemo(
    () => (salva == null ? comLeitura.map((e) => e.equipamento_id) : salva),
    [salva, comLeitura],
  );
  const definir = useCallback(
    (ids: string[]) => {
      if (!uid) return;
      localStorage.setItem(CHAVE(uid), JSON.stringify(ids));
      window.dispatchEvent(new Event(EVENTO));
    },
    [uid],
  );
  return { selecionados, definir };
}

// ---- Grandezas: o relé (URP6000: va/ia/pa_total/pr_total/freq/cosfi_*) e o medidor (Va/Ia/Pt/Qt/FPt/Freq). ----
export type ChaveGrandeza = "V" | "I" | "P" | "Q" | "FP" | "F";
export interface Grandeza {
  chave: ChaveGrandeza;
  rotulo: string;
  valor: number;
  unidade: string;
  casas: number;
  /** Preenchimento do arco (0–100) quando há referência; sem referência o arco fica vazio. */
  pct?: number;
}

const num = (d: Record<string, unknown>, ...ks: string[]) => {
  for (const k of ks) {
    const v = d[k];
    if (v == null || v === "") continue;
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
};
const media = (xs: Array<number | null>) => {
  const v = xs.filter((x): x is number => x != null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};
/** Tensão nominal mais próxima (fase-neutro) — 100% do arco. */
const NOMINAIS_V = [127, 220, 254, 380, 7967, 13800];
const nominalDe = (v: number) => NOMINAIS_V.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));

/** Valores de uma leitura (por fase: média). Só entra o que a leitura tiver. */
export function grandezasScs(d: Record<string, unknown> | null | undefined): Partial<Record<ChaveGrandeza, Grandeza>> {
  if (!d) return {};
  const out: Partial<Record<ChaveGrandeza, Grandeza>> = {};
  const V = media([num(d, "Va", "va"), num(d, "Vb", "vb"), num(d, "Vc", "vc")]);
  if (V != null) {
    const kv = V >= 1000;
    out.V = { chave: "V", rotulo: "Tensão", valor: kv ? V / 1000 : V, unidade: kv ? "kV" : "V", casas: kv ? 2 : 0, pct: (V / nominalDe(V)) * 100 };
  }
  const I = media([num(d, "Ia", "ia"), num(d, "Ib", "ib"), num(d, "Ic", "ic")]);
  if (I != null) out.I = { chave: "I", rotulo: "Corrente", valor: I, unidade: "A", casas: 1 };
  const P = num(d, "Pt", "pa_total");
  if (P != null) out.P = { chave: "P", rotulo: "Potência", valor: P / 1000, unidade: "kW", casas: 1 };
  const Q = num(d, "Qt", "pr_total");
  if (Q != null) out.Q = { chave: "Q", rotulo: "Reativo", valor: Q / 1000, unidade: "kvar", casas: 1 };
  let FP = num(d, "FPt");
  if (FP == null) FP = media([num(d, "cosfi_a"), num(d, "cosfi_b"), num(d, "cosfi_c")]);
  if (FP != null) out.FP = { chave: "FP", rotulo: "Fator de potência", valor: FP, unidade: "", casas: 2, pct: Math.abs(FP) * 100 };
  const F = num(d, "Freq", "freq");
  if (F != null && F > 0) out.F = { chave: "F", rotulo: "Frequência", valor: F, unidade: "Hz", casas: 2, pct: (F / 60) * 100 };
  return out;
}

export const ORDEM_GRANDEZAS: ChaveGrandeza[] = ["V", "I", "P", "Q", "FP", "F"];
