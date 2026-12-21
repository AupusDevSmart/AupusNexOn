import { useState } from "react";
import { ChevronLeft, ChevronRight, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PanelCard } from "./PanelCard";
import { ConfigGrandezasModal } from "./ConfigGrandezasModal";
import { useGrandezasAgregadas } from "../hooks/useGrandezasAgregadas";
import { useCapacidadesInstalacao } from "../hooks/useCapacidadesInstalacao";
import { AvisoSemComunicacao } from "./AvisoSemComunicacao";
import { useUserStore } from "@/store/useUserStore";
import { desequilibrio, fdProdist, fdProdistLinha, type GrandezasAgregadas } from "../utils/aggregations";
import { useElementosScs, type ElementoScs } from "../hooks/useElementosScs";
import { useInversoresUnidade, useSelecaoFontesGrandezas } from "../hooks/useFontesGrandezasExtras";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Checkbox } from "@/components/ui/checkbox";
import { COR } from "@/components/graficos/cores";
import { usePlano } from "./plano";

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
/** Leitura com tensão (fase-neutro ou entre fases) ou corrente. */
const temGrandezasD = (d: Record<string, unknown> | null | undefined) => lido(d, "Va", "va", "Vab", "Ia", "ia") != null;
const temGrandezas = (e: ElementoScs) => temGrandezasD(e.dados);

/** Barra de uma fase: comprimento relativo à maior das três — o desequilíbrio aparece de relance. */
function BarraFase({ valor, max, cor }: { valor: number | null; max: number; cor: string }) {
  const pct = valor != null && max > 0 ? Math.max(2, (valor / max) * 100) : 0;
  return (
    <span className="mt-1 block h-1 overflow-hidden rounded-full bg-muted" aria-hidden>
      <span
        className="block h-full rounded-full transition-[width] duration-500 ease-out motion-reduce:transition-none"
        style={{ width: `${pct}%`, backgroundColor: cor }}
      />
    </span>
  );
}

function ValoresScs({ d }: { d: Record<string, unknown> | null }) {
  const vab = lido(d, "Vab"), vbc = lido(d, "Vbc"), vca = lido(d, "Vca");
  const va0 = lido(d, "Va", "va"), vb0 = lido(d, "Vb", "vb"), vc0 = lido(d, "Vc", "vc");
  const linha = va0 == null && vb0 == null && vc0 == null && (vab != null || vbc != null || vca != null);
  const [va, vb, vc] = linha ? [vab, vbc, vca] : [va0, vb0, vc0];
  const ia = lido(d, "Ia", "ia"), ib = lido(d, "Ib", "ib"), ic = lido(d, "Ic", "ic");
  const kv = Math.max(va ?? 0, vb ?? 0, vc ?? 0) >= 1000;
  const v = (x: number | null) => fmt(x == null ? null : kv ? x / 1000 : x, kv ? 2 : 0);
  const fd = linha
    ? (vab != null && vbc != null && vca != null && vab > 0 && vbc > 0 && vca > 0 ? fdProdistLinha(vab, vbc, vca) : null)
    : fdProdist(va, vb, vc);
  const fases: Array<[string, number | null, number | null]> = linha
    ? [["AB", va, ia], ["BC", vb, ib], ["CA", vc, ic]]
    : [["A", va, ia], ["B", vb, ib], ["C", vc, ic]];
  const maxV = Math.max(va ?? 0, vb ?? 0, vc ?? 0);
  const maxI = Math.max(ia ?? 0, ib ?? 0, ic ?? 0);
  const uV = kv ? "kV" : "V";
  return (
    <div className="flex flex-1 flex-col justify-center gap-1.5">
      <div className="grid grid-cols-[2rem_minmax(0,1fr)_minmax(0,1fr)] gap-x-3 text-[11px] text-muted-foreground">
        <span>Fase</span>
        <span>Tensão {linha ? "L-L" : "L-N"}</span>
        <span>Corrente</span>
      </div>
      {fases.map(([f, tv, ti]) => (
        <div key={f} className="grid grid-cols-[2rem_minmax(0,1fr)_minmax(0,1fr)] items-center gap-x-3">
          <span className="inline-flex h-5 w-6 items-center justify-center rounded-sm bg-muted text-[11px] font-semibold text-foreground">{f}</span>
          <span className="min-w-0">
            <span className="text-sm font-semibold tabular-nums text-foreground">{v(tv) ?? "—"}</span>
            <span className="ml-1 text-[11px] text-muted-foreground">{uV}</span>
            <BarraFase valor={tv} max={maxV} cor={COR.tensao} />
          </span>
          <span className="min-w-0">
            <span className="text-sm font-semibold tabular-nums text-foreground">{fmt(ti, 1) ?? "—"}</span>
            <span className="ml-1 text-[11px] text-muted-foreground">A</span>
            <BarraFase valor={ti} max={maxI} cor={COR.corrente} />
          </span>
        </div>
      ))}
      <div className="mt-0.5 flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-muted-foreground">
        <span>Deseq. tensão <b className="font-semibold tabular-nums text-foreground">{fmt(fd, 2) ?? "—"}</b> %</span>
        <span>Deseq. corrente <b className="font-semibold tabular-nums text-foreground">{fmt(desequilibrio(ia, ib, ic), 1) ?? "—"}</b> %</span>
      </div>
    </div>
  );
}

interface GrandezasEletricasPanelProps {
  unidadeId: string;
}

function fmt(v: number | null | undefined, dec = 0): string | undefined {
  if (v != null && !Number.isFinite(v)) return undefined;
  if (v == null) return undefined;
  return v.toLocaleString("pt-BR", { minimumFractionDigits: dec, maximumFractionDigits: dec });
}



const semEspaco = (id?: string | null) => (id ?? "").trim();

/** Leitura no formato de payload a partir do agregado dos medidores (mesmo layout do SCS). */
function leituraDoAgregado(g: GrandezasAgregadas | undefined): Record<string, unknown> | null {
  if (!g) return null;
  const k = (v: number | null) => (v == null ? null : v * 1000);
  return {
    Va: g.tensoes.AN, Vb: g.tensoes.BN, Vc: g.tensoes.CN,
    Ia: g.correntes.IA, Ib: g.correntes.IB, Ic: g.correntes.IC,
    Pt: k(g.potenciaKw), Qt: k(g.reativaKvar), FPt: g.fatorPotencia, Freq: g.frequencia,
  };
}

export interface FonteGrandezas {
  /** Chave da escolha: "medidores", id do equipamento SCS ou do inversor. */
  chave: string;
  rotulo: string;
  tipo: "medidores" | "scs" | "inversor";
  elemento: ElementoScs | null;
  dados: Record<string, unknown> | null;
}

/**
 * Fontes do quadro de grandezas: o agregado dos medidores de entrada (só se tiver leitura), os
 * equipamentos SCS com tensão/corrente (o relé do DJ, por ex.) e os inversores — em usina só de
 * geração são eles que medem. O SCS cuja leitura vem de um medidor já agregado não entra de novo
 * (DJ-Carga do Prevest = o mesmo Power Meter de "Medidores").
 * `candidatas` = todas com leitura (lista da engrenagem); `fontes` = as escolhidas (null = todas).
 */
export function useFontesGrandezas(unidadeId: string) {
  const { grandezas, loading, pmIds } = useGrandezasAgregadas(unidadeId);
  const cap = useCapacidadesInstalacao(unidadeId);
  const scs = useElementosScs(unidadeId);
  const invs = useInversoresUnidade(unidadeId);
  const { salva, definir } = useSelecaoFontesGrandezas(unidadeId);
  const temMedidores = !cap.carregando && cap.existe("grandezas_eletricas");
  const jaNoAgregado = new Set(temMedidores ? pmIds.map(semEspaco) : []);
  const agregado = leituraDoAgregado(grandezas);
  const medidoresComLeitura = temMedidores && (loading && !grandezas ? true : temGrandezasD(agregado));
  const candidatas: FonteGrandezas[] = [
    ...(medidoresComLeitura ? [{ chave: "medidores", rotulo: "Medidores", tipo: "medidores" as const, elemento: null, dados: agregado }] : []),
    ...(scs.data ?? [])
      .filter((e) => temGrandezas(e) && !jaNoAgregado.has(semEspaco(e.fonte_id ?? e.equipamento_id)))
      .map((e) => ({ chave: e.equipamento_id, rotulo: e.rotulo, tipo: "scs" as const, elemento: e, dados: e.dados })),
    ...(invs.data ?? [])
      .filter((i) => temGrandezasD(i.dados))
      .map((i) => ({ chave: i.id, rotulo: i.nome, tipo: "inversor" as const, elemento: null, dados: i.dados })),
  ];
  const fontes = salva == null ? candidatas : candidatas.filter((c) => salva.includes(c.chave));
  return {
    carregando: cap.carregando || scs.isLoading || invs.isLoading,
    candidatas, fontes, temMedidores, cap, definir,
    carregandoAgregado: loading && !grandezas,
  };
}

/** O painel aparece? (há alguma fonte com tensão/corrente) — para a grade lado a lado. */
export function useTemGrandezas(unidadeId: string): boolean {
  const { carregando, candidatas } = useFontesGrandezas(unidadeId);
  return !carregando && candidatas.length > 0;
}

/** Engrenagem do quadro: marca de quem mostrar as grandezas (medidores, SCS, inversores). */
function EscolhaFontes({ candidatas, fontes, definir, onMedidores }: {
  candidatas: FonteGrandezas[]; fontes: FonteGrandezas[]; definir: (ids: string[] | null) => void; onMedidores?: () => void;
}) {
  const marcadas = new Set(fontes.map((f) => f.chave));
  const alternar = (k: string) => {
    const novo = new Set(marcadas);
    if (novo.has(k)) novo.delete(k); else novo.add(k);
    definir(novo.size === candidatas.length ? null : candidatas.filter((c) => novo.has(c.chave)).map((c) => c.chave));
  };
  const grupos: Array<[string, FonteGrandezas[]]> = [
    ["Medição", candidatas.filter((c) => c.tipo !== "inversor")],
    ["Inversores", candidatas.filter((c) => c.tipo === "inversor")],
  ];
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="h-7 w-7 touch:h-10 touch:w-10" aria-label="Escolher equipamentos">
          <Settings2 className="h-4 w-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-3">
        <p className="mb-2 text-xs font-semibold">Mostrar grandezas de</p>
        <div className="flex max-h-72 flex-col gap-3 overflow-y-auto">
          {grupos.filter(([, cs]) => cs.length).map(([titulo, cs]) => (
            <div key={titulo} className="flex flex-col gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{titulo}</span>
              {cs.map((c) => (
                <label key={c.chave} className="flex cursor-pointer items-center gap-2 text-sm">
                  <Checkbox checked={marcadas.has(c.chave)} onCheckedChange={() => alternar(c.chave)} />
                  <span className="truncate">{c.rotulo}</span>
                </label>
              ))}
            </div>
          ))}
        </div>
        {onMedidores && (
          <button type="button" onClick={onMedidores} className="mt-3 text-xs font-medium text-muted-foreground hover:text-foreground hover:underline">
            Medidores que entram no agregado…
          </button>
        )}
      </PopoverContent>
    </Popover>
  );
}

/**
 * Painel de grandezas elétricas (R3): tensões, correntes, desequilíbrios, potência, FP e
 * frequência — o mesmo layout para o agregado dos medidores e para cada equipamento SCS.
 * Setas trocam entre as fontes.
 */
export function GrandezasEletricasPanel({ unidadeId }: GrandezasEletricasPanelProps) {
  const [configOpen, setConfigOpen] = useState(false);
  // Escolher os medidores grava no diagrama (PATCH /diagramas/:id): cadastro técnico (NEXON-20).
  const podeConfigurar = useUserStore((s) => s.capacidades.cadastroTecnico);
  const { carregando, candidatas, fontes, temMedidores, cap, definir } = useFontesGrandezas(unidadeId);
  const [fonteIdx, setFonteIdx] = useState(0);
  const plano = usePlano();
  if (carregando || !candidatas.length) return null;
  const atual = fontes.length ? fontes[Math.min(fonteIdx, fontes.length - 1)] : null;
  const passo = (d: number) => setFonteIdx((i) => (Math.min(i, fontes.length - 1) + d + fontes.length) % fontes.length);

  return (
    <>
      <PanelCard
        titulo="Grandezas elétricas"
        className="xl:min-h-0"
        action={
          <div className="flex items-center gap-0.5">
          {!atual ? null : fontes.length > 1 ? (
            <div className="flex items-center gap-0.5">
              <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="Equipamento anterior" onClick={() => passo(-1)}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className="max-w-[9rem] truncate text-xs font-medium" title={atual.rotulo}>{atual.rotulo}</span>
              <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="Próximo equipamento" onClick={() => passo(1)}>
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          ) : (
            <span className="max-w-[9rem] truncate text-xs text-muted-foreground" title={atual.rotulo}>{atual.rotulo}</span>
          )}
          <EscolhaFontes candidatas={candidatas} fontes={fontes} definir={definir}
            onMedidores={podeConfigurar && temMedidores ? () => setConfigOpen(true) : undefined} />
          </div>
        }
      >
        {!atual ? (
          <p className="m-auto text-xs text-muted-foreground">Nenhum equipamento marcado. Escolha na engrenagem.</p>
        ) : (
          <>
            {!plano && atual.tipo === "medidores" && cap.semComunicacao("grandezas_eletricas") && <AvisoSemComunicacao capacidade={cap.get("grandezas_eletricas")} />}
            <ValoresScs d={atual.dados} />
          </>
        )}
      </PanelCard>
      {podeConfigurar && <ConfigGrandezasModal open={configOpen} onOpenChange={setConfigOpen} unidadeId={unidadeId} />}
    </>
  );
}
