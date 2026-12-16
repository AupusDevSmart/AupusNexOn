import { useCallback, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/config/api";
import { equipamentosDadosService } from "@/services/equipamentos-dados.service";

const numero = (v: unknown): number | undefined => {
  if (v == null || v === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};

/**
 * Leitura do inversor no formato plano do quadro de grandezas. Os inversores mandam aninhado
 * (`voltage.phase_a-b`, `current.phase_a`, `power.active_total`…); a tensão vem ENTRE FASES.
 * Campos planos que já existirem (Va, Ia, Pt…) passam direto.
 */
export function leituraPlanaInversor(d: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
  if (!d) return null;
  const out: Record<string, unknown> = { ...d };
  const v = (d.voltage ?? {}) as Record<string, unknown>;
  const c = (d.current ?? {}) as Record<string, unknown>;
  const p = (d.power ?? {}) as Record<string, unknown>;
  const set = (k: string, x: number | undefined) => { if (x != null && out[k] == null) out[k] = x; };
  set("Vab", numero(v["phase_a-b"]));
  set("Vbc", numero(v["phase_b-c"]));
  set("Vca", numero(v["phase_c-a"]));
  set("Va", numero(v.phase_a));
  set("Vb", numero(v.phase_b));
  set("Vc", numero(v.phase_c));
  set("Ia", numero(c.phase_a));
  set("Ib", numero(c.phase_b));
  set("Ic", numero(c.phase_c));
  set("Pt", numero(p.active_total));
  set("Qt", numero(p.reactive_total));
  set("FPt", numero(p.power_factor));
  set("Freq", numero(p.frequency));
  return out;
}

export interface InversorLeitura { id: string; nome: string; dados: Record<string, unknown> | null }

/** Inversores da instalação com a última leitura (fonte do quadro de grandezas em usina só de geração). */
export function useInversoresUnidade(unidadeId?: string) {
  const uid = unidadeId?.trim() ?? "";
  return useQuery<InversorLeitura[]>({
    queryKey: ["grandezas-inversores", uid],
    enabled: !!uid,
    refetchInterval: 30_000,
    queryFn: async () => {
      const r = await api.get(`/unidades/${uid}/equipamentos`, { params: { mqtt_habilitado: true, limit: 100 } });
      const arr: any[] = r.data?.data ?? r.data ?? [];
      const invs = arr.filter((e) =>
        /INVERSOR/i.test(String(e.tipo_equipamento_rel?.codigo ?? ""))
        || /inversor/i.test(String(e.tipo_equipamento_rel?.categoria?.nome ?? ""))
        || /INVERSOR/i.test(String(e.tipo_equipamento ?? "")));
      const lidos = await Promise.all(invs.map(async (e) => {
        const id = String(e.id).trim();
        const dados = await equipamentosDadosService.getLatest(id).then((x: any) => x?.dado?.dados ?? null).catch(() => null);
        return { id, nome: String(e.tag || e.nome || id), dados: leituraPlanaInversor(dados) };
      }));
      return lidos.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR", { numeric: true }));
    },
  });
}

// ---- Escolha das fontes do quadro de grandezas (engrenagem do quadro), por instalação, no navegador.
// null = todas as que têm leitura. ----
const CHAVE = (uid: string) => `nexon:grandezas-fontes:${uid}`;
const EVENTO = "nexon-grandezas-fontes";

function ler(uid: string): string[] | null {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE(uid)) ?? "null");
    return Array.isArray(v) ? v.map(String) : null;
  } catch {
    return null;
  }
}

export function useSelecaoFontesGrandezas(unidadeId?: string) {
  const uid = unidadeId?.trim() ?? "";
  const [salva, setSalva] = useState<string[] | null>(() => (uid ? ler(uid) : null));
  useEffect(() => {
    setSalva(uid ? ler(uid) : null);
    const sync = () => setSalva(uid ? ler(uid) : null);
    window.addEventListener(EVENTO, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(EVENTO, sync);
      window.removeEventListener("storage", sync);
    };
  }, [uid]);
  const definir = useCallback((ids: string[] | null) => {
    if (!uid) return;
    if (ids == null) localStorage.removeItem(CHAVE(uid));
    else localStorage.setItem(CHAVE(uid), JSON.stringify(ids));
    window.dispatchEvent(new Event(EVENTO));
  }, [uid]);
  return { salva, definir };
}
