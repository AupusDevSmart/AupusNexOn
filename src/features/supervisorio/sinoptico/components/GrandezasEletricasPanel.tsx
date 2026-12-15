import { useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PanelCard } from "./PanelCard";
import { ConfigGrandezasModal } from "./ConfigGrandezasModal";
import { useGrandezasAgregadas } from "../hooks/useGrandezasAgregadas";
import { useCapacidadesInstalacao } from "../hooks/useCapacidadesInstalacao";
import { AvisoSemComunicacao } from "./AvisoSemComunicacao";
import { useUserStore } from "@/store/useUserStore";
import { useElementosScs, useSelecaoScs, type ElementoScs } from "../hooks/useElementosScs";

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
/** Desequilíbrio (%): maior desvio da média / média. */
function deseq(xs: Array<number | null>): number | null {
  const v = xs.filter((x): x is number => x != null);
  if (v.length < 3) return null;
  const m = v.reduce((a, b) => a + b, 0) / v.length;
  return m > 0.5 ? (Math.max(...v.map((x) => Math.abs(x - m))) / m) * 100 : null;
}
/** Equipamento SCS (relé, medidor) com tensão ou corrente na leitura. */
const temGrandezas = (e: ElementoScs) => lido(e.dados, "Va", "va", "Ia", "ia") != null;

function ValoresScs({ d }: { d: Record<string, unknown> | null }) {
  const va = lido(d, "Va", "va"), vb = lido(d, "Vb", "vb"), vc = lido(d, "Vc", "vc");
  const ia = lido(d, "Ia", "ia"), ib = lido(d, "Ib", "ib"), ic = lido(d, "Ic", "ic");
  const kv = Math.max(va ?? 0, vb ?? 0, vc ?? 0) >= 1000;
  const v = (x: number | null) => fmt(x == null ? null : kv ? x / 1000 : x, kv ? 2 : 0);
  const P = lido(d, "Pt", "pa_total"), Q = lido(d, "Qt", "pr_total");
  let fp = lido(d, "FPt");
  if (fp == null) {
    const cs = [lido(d, "cosfi_a"), lido(d, "cosfi_b"), lido(d, "cosfi_c")].filter((x): x is number => x != null);
    fp = cs.length ? cs.reduce((a, b) => a + b, 0) / cs.length : null;
  }
  const f = lido(d, "Freq", "freq");
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-2">
      <Bloco titulo="Tensões (L-N)">
        <Grandeza rotulo="Van" valor={v(va)} unidade={kv ? "kV" : "V"} />
        <Grandeza rotulo="Vbn" valor={v(vb)} unidade={kv ? "kV" : "V"} />
        <Grandeza rotulo="Vcn" valor={v(vc)} unidade={kv ? "kV" : "V"} />
      </Bloco>
      <Bloco titulo="Correntes">
        <Grandeza rotulo="IA" valor={fmt(ia, 1)} unidade="A" />
        <Grandeza rotulo="IB" valor={fmt(ib, 1)} unidade="A" />
        <Grandeza rotulo="IC" valor={fmt(ic, 1)} unidade="A" />
      </Bloco>
      <div className="col-span-2 grid grid-cols-2 gap-x-4">
        <Grandeza rotulo="Desequilíbrio Tensão" valor={fmt(deseq([va, vb, vc]), 1)} unidade="%" />
        <Grandeza rotulo="Desequilíbrio Corrente" valor={fmt(deseq([ia, ib, ic]), 1)} unidade="%" />
      </div>
      <div className="col-span-2 grid grid-cols-2 gap-x-4 border-t pt-2">
        <div className="flex flex-col gap-0.5">
          <Grandeza rotulo="Ativa" valor={fmt(P == null ? null : P / 1000, 1)} unidade="kW" />
          <Grandeza rotulo="Reativa" valor={fmt(Q == null ? null : Q / 1000, 1)} unidade="kvar" />
        </div>
        <div className="flex flex-col gap-0.5">
          <Grandeza rotulo="Fator de potência" valor={fmt(fp, 2)} />
          <Grandeza rotulo="Frequência" valor={fmt(f != null && f > 0 ? f : null, 2)} unidade="Hz" />
        </div>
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

/** Linha rotulo + valor para a grade de grandezas. */
function Grandeza({ rotulo, valor, unidade, carregando }: { rotulo: string; valor?: string; unidade?: string; carregando?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <span className="text-xs text-muted-foreground">{rotulo}</span>
      {carregando ? (
        <Skeleton className="h-3.5 w-12 rounded-sm" />
      ) : (
      <span className="text-sm font-medium text-foreground tabular-nums">
        {valor ?? "--"}
        {unidade && <span className="ml-1 text-xs font-normal text-muted-foreground">{unidade}</span>}
      </span>
      )}
    </div>
  );
}

function Bloco({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground/80">
        {titulo}
      </span>
      {children}
    </div>
  );
}

/** O painel aparece? (medidor de entrada ou equipamento SCS marcado com tensão/corrente) — para a grade lado a lado. */
export function useTemGrandezas(unidadeId: string): boolean {
  const cap = useCapacidadesInstalacao(unidadeId);
  const scs = useElementosScs(unidadeId);
  const selecao = useSelecaoScs(unidadeId, scs.data);
  if (cap.carregando) return false;
  return cap.existe("grandezas_eletricas")
    || (scs.data ?? []).some((e) => selecao.selecionados.includes(e.equipamento_id) && temGrandezas(e));
}

/**
 * Painel de grandezas elétricas detalhadas (R3), agregado dos mesmos PMs da R2.
 * Campos reais do M160: tensão L-N (Va/Vb/Vc) e correntes (Ia/Ib/Ic);
 * desequilíbrio é calculado. Sem L-L e sem frequência (M160 não reporta).
 */
export function GrandezasEletricasPanel({ unidadeId }: GrandezasEletricasPanelProps) {
  const { grandezas, loading } = useGrandezasAgregadas(unidadeId);
  // Só a primeira carga: nos polls seguintes o valor antigo fica até o novo chegar.
  const sk = loading && !grandezas;
  const [configOpen, setConfigOpen] = useState(false);
  // Escolher os medidores grava no diagrama (PATCH /diagramas/:id): cadastro técnico (NEXON-20).
  const podeConfigurar = useUserStore((s) => s.capacidades.cadastroTecnico);
  const cap = useCapacidadesInstalacao(unidadeId);
  const t = grandezas?.tensoes;
  const c = grandezas?.correntes;

  // NEXON-110: só com medidor de entrada que mede tensão/corrente. Tensão de inversor não
  // entra aqui (não é o ponto de conexão).
  // Fontes: os medidores de entrada (agregado) e os equipamentos SCS marcados na engrenagem do
  // card de demanda que leem tensão/corrente (o relé do DJ, por ex.). Setas trocam entre elas.
  const scs = useElementosScs(unidadeId);
  const selecao = useSelecaoScs(unidadeId, scs.data);
  const [fonteIdx, setFonteIdx] = useState(0);
  if (cap.carregando) return null;
  const temMedidores = cap.existe("grandezas_eletricas");
  const elementosScs = (scs.data ?? []).filter((e) => selecao.selecionados.includes(e.equipamento_id) && temGrandezas(e));
  const fontes: Array<{ rotulo: string; elemento: ElementoScs | null }> = [
    ...(temMedidores ? [{ rotulo: "Medidores", elemento: null }] : []),
    ...elementosScs.map((e) => ({ rotulo: e.rotulo, elemento: e })),
  ];
  if (!fontes.length) return null;
  const atual = fontes[Math.min(fonteIdx, fontes.length - 1)];
  const passo = (d: number) => setFonteIdx((i) => (Math.min(i, fontes.length - 1) + d + fontes.length) % fontes.length);

  return (
    <>
      <PanelCard
        titulo="Grandezas elétricas"
        className="xl:min-h-0"
        action={
          <div className="flex items-center gap-0.5">
          {fontes.length > 1 ? (
            <div className="flex items-center gap-0.5">
              <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="Equipamento anterior" onClick={() => passo(-1)}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className="max-w-[9rem] truncate text-xs font-medium" title={atual.rotulo}>{atual.rotulo}</span>
              <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="Próximo equipamento" onClick={() => passo(1)}>
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          ) : atual.elemento ? (
            <span className="max-w-[9rem] truncate text-xs text-muted-foreground" title={atual.rotulo}>{atual.rotulo}</span>
          ) : null}
          {podeConfigurar && temMedidores ? (
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 touch:h-10 touch:w-10"
            aria-label="Configurar medidores"
            onClick={() => setConfigOpen(true)}
          >
            <Settings2 className="h-4 w-4" />
          </Button>
          ) : null}
          </div>
        }
      >
      {atual.elemento ? <ValoresScs d={atual.elemento.dados} /> : <>
      {cap.semComunicacao("grandezas_eletricas") && <AvisoSemComunicacao capacidade={cap.get("grandezas_eletricas")} />}
      <div className="grid grid-cols-2 gap-x-4 gap-y-2">
        <Bloco titulo="Tensões (L-N)">
          <Grandeza carregando={sk} rotulo="Van" valor={fmt(t?.AN, 0)} unidade="V" />
          <Grandeza carregando={sk} rotulo="Vbn" valor={fmt(t?.BN, 0)} unidade="V" />
          <Grandeza carregando={sk} rotulo="Vcn" valor={fmt(t?.CN, 0)} unidade="V" />
        </Bloco>
        <Bloco titulo="Correntes">
          <Grandeza carregando={sk} rotulo="IA" valor={fmt(c?.IA, 1)} unidade="A" />
          <Grandeza carregando={sk} rotulo="IB" valor={fmt(c?.IB, 1)} unidade="A" />
          <Grandeza carregando={sk} rotulo="IC" valor={fmt(c?.IC, 1)} unidade="A" />
        </Bloco>
        {/* Desequilibrio (sem titulo de bloco): Tensao a esquerda, Corrente a direita */}
        <div className="col-span-2 grid grid-cols-2 gap-x-4">
          <Grandeza carregando={sk} rotulo="Desequilíbrio Tensão" valor={fmt(grandezas?.desequilibrioTensao, 1)} unidade="%" />
          <Grandeza carregando={sk} rotulo="Desequilíbrio Corrente" valor={fmt(grandezas?.desequilibrioCorrente, 1)} unidade="%" />
        </div>
      </div>
      </>}
      </PanelCard>
      {podeConfigurar && <ConfigGrandezasModal open={configOpen} onOpenChange={setConfigOpen} unidadeId={unidadeId} />}
    </>
  );
}
