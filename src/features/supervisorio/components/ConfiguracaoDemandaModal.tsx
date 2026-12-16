import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { ChevronDown } from "lucide-react";
import React, { useState, useEffect, useMemo } from "react";
import { toast } from "sonner";

import {
  CATEGORIA_FLUXO,
  resolverFluxoEquipamento,
  type FluxoEnergia,
  type FluxoManualSelecao,
} from "../utils/categoria-fluxo";
import { formatApiError } from "@/utils/api-error";
import { equipamentoNaConfig } from "../utils/equipamento-na-config";

export interface EquipamentoConfig {
  id: string;
  nome: string;
  /** Codigo do tipo_equipamento (legado; mantido pra compat). */
  tipo: string;
  /** Nome da categoria (`tipo_equipamento_rel.categoria.nome`) — fonte de verdade do fluxo. */
  categoria: string;
  fluxoEnergia: FluxoEnergia;
  selecionado: boolean;
  multiplicador: number;
  online: boolean;
  /** Está no diagrama unifilar (`noDiagrama` da API). undefined = desconhecido, mostra. */
  noDiagrama?: boolean;
}

export interface ConfiguracaoDemanda {
  equipamentos: EquipamentoConfig[];
  /** Decisão do admin pros equipamentos cuja categoria eh AMBIGUA. */
  fluxoManual?: Record<string, FluxoManualSelecao>;
  mostrarDetalhes: boolean;
  intervaloAtualizacao: number;
  aplicarPerdas: boolean;
  fatorPerdas: number;
  /** Demanda contratada de geração (kW) — unidades.demanda_geracao; linha do gráfico. */
  demandaGeracao?: number | null;
  /** Demanda contratada de carga (kW) — unidades.demanda_carga; medidor de consumo. */
  demandaCarga?: number | null;
}

/** Só o que mede energia entra na lista: categoria NEUTRO (TON, disjuntor…) ou desconhecida fica de fora. */
function medeEnergia(e: EquipamentoConfig): boolean {
  return (CATEGORIA_FLUXO[e.categoria] ?? 'NEUTRO') !== 'NEUTRO';
}

interface ConfiguracaoDemandaModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  configuracao: ConfiguracaoDemanda;
  onSalvar: (config: ConfiguracaoDemanda) => void | Promise<void>;
  equipamentosDisponiveis: EquipamentoConfig[];
  /**
   * Equipamentos com SCS da instalação: os marcados viram medidores (card de cima) e gráficos
   * (tudo o que a leitura tiver). Vale na hora, salva no navegador por instalação.
   */
  scs?: {
    elementos: Array<{ equipamento_id: string; rotulo: string; tipo: string | null; dados: Record<string, unknown> | null }>;
    /** Inversores: marcados, também ganham gráfico próprio (mesma escolha, mesma chave). */
    inversores?: Array<{ id: string; nome: string; dados: Record<string, unknown> | null }>;
    selecionados: string[];
    onChange: (ids: string[]) => void;
  };
}

/** Campo vazio = sem demanda (null); número negativo ou inválido também. */
function lerKw(valor: string): number | null {
  const n = parseFloat(valor.replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function ConfiguracaoDemandaModal({
  open,
  onOpenChange,
  configuracao,
  onSalvar,
  equipamentosDisponiveis,
  scs,
}: ConfiguracaoDemandaModalProps) {
  const [config, setConfig] = useState<ConfiguracaoDemanda>(configuracao);
  const [maisOpcoes, setMaisOpcoes] = useState(false);
  // Escolha dos gráficos por equipamento: só vale ao salvar (Cancelar descarta).
  const [scsSel, setScsSel] = useState<string[]>(scs?.selecionados ?? []);

  // Seleção salva quando o modal abriu: decide quem fica visível mesmo fora do diagrama.
  const selecionadosNaOrigem = useMemo(() => {
    const ids = new Set<string>();
    for (const e of configuracao.equipamentos ?? []) if (e.selecionado) ids.add(e.id);
    for (const e of equipamentosDisponiveis ?? []) if (e.selecionado) ids.add(e.id);
    return ids;
  }, [configuracao, equipamentosDisponiveis]);
  const visivel = (eq: EquipamentoConfig) => equipamentoNaConfig(eq, selecionadosNaOrigem.has(eq.id));
  const equipamentosVisiveis = config.equipamentos
    .filter((e) => medeEnergia(e) && visivel(e))
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR", { numeric: true }));

  // Mescla equipamentos disponíveis com seleção persistida na configuração.
  useEffect(() => {
    if (equipamentosDisponiveis?.length) {
      const mesclados = equipamentosDisponiveis.map((equip) => {
        const salvo = configuracao.equipamentos?.find((e) => e.id === equip.id);
        return { ...equip, selecionado: salvo?.selecionado ?? equip.selecionado };
      });
      setConfig({ ...configuracao, equipamentos: mesclados });
    } else {
      setConfig(configuracao);
    }
  }, [configuracao, equipamentosDisponiveis]);

  useEffect(() => {
    if (open) setScsSel(scs?.selecionados ?? []);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleToggleEquipamento = (id: string) => {
    setConfig(prev => ({
      ...prev,
      equipamentos: prev.equipamentos.map(eq =>
        eq.id === id ? { ...eq, selecionado: !eq.selecionado } : eq
      )
    }));
  };
  const alternarScs = (id: string, marcar: boolean) =>
    setScsSel((s) => (marcar ? [...new Set([...s, id])] : s.filter((x) => x !== id)));

  const [salvando, setSalvando] = useState(false);

  const nCurva = config.equipamentos.filter((e) => e.selecionado).length;
  const handleSalvar = async () => {
    if (nCurva === 0 && scsSel.length === 0) {
      toast.error("Marque ao menos um equipamento.");
      return;
    }
    // Só confirma sucesso se o onSalvar (persistência na API) resolver.
    setSalvando(true);
    try {
      await onSalvar(config);
      scs?.onChange(scsSel);
      toast.success("Gráfico configurado");
      onOpenChange(false);
    } catch (err) {
      toast.error(formatApiError(err));
    } finally {
      setSalvando(false);
    }
  };

  const handleResetar = () => {
    setConfig({
      equipamentos: equipamentosDisponiveis,
      fluxoManual: {},
      mostrarDetalhes: true,
      intervaloAtualizacao: 60,
      aplicarPerdas: true,
      fatorPerdas: 3,
      demandaGeracao: config.demandaGeracao,
      demandaCarga: config.demandaCarga,
    });
  };

  const rotuloFluxo = (e: EquipamentoConfig) => {
    const f = resolverFluxoEquipamento(e.categoria, e.id, config.fluxoManual ?? {});
    return f === "GERACAO" ? "Geração" : f === "CONSUMO" ? "Carga" : f === "BIDIRECIONAL" ? "Rede" : null;
  };

  const elementosScs = scs?.elementos ?? [];
  const inversores = scs?.inversores ?? [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Gráfico de demanda</DialogTitle>
          <DialogDescription>Escolha o que aparece no gráfico. Vale só para este gráfico.</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-5">
          {scs && (elementosScs.length > 0 || inversores.length > 0) && (
            <Secao titulo="Gráficos por equipamento" dica="Cada marcado ganha um gráfico com tudo o que a leitura dele tiver: tensão, corrente, potência, reativo, FP e frequência.">
              <Lista>
                {elementosScs.map((e) => (
                  <Linha key={e.equipamento_id} id={`cdm-scs-${e.equipamento_id}`} nome={e.rotulo} detalhe={e.dados ? "SCS" : "SCS · sem leitura"}
                    marcado={scsSel.includes(e.equipamento_id)} onChange={(v) => alternarScs(e.equipamento_id, v)} />
                ))}
                {inversores.map((i) => (
                  <Linha key={i.id} id={`cdm-inv-${i.id}`} nome={i.nome} detalhe={i.dados ? "Inversor" : "Inversor · sem leitura"}
                    marcado={scsSel.includes(i.id)} onChange={(v) => alternarScs(i.id, v)} />
                ))}
              </Lista>
            </Secao>
          )}

          <Secao titulo="Curva de demanda" dica="Equipamentos somados nas curvas de Geração, Carga e Rede.">
            {equipamentosVisiveis.length === 0 ? (
              <p className="rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">Nenhum medidor de energia no diagrama desta instalação.</p>
            ) : (
              <Lista>
                {equipamentosVisiveis.map((e) => {
                  const ambiguo = (CATEGORIA_FLUXO[e.categoria] ?? "NEUTRO") === "AMBIGUO";
                  const fluxo = rotuloFluxo(e);
                  return (
                    <div key={e.id} className="flex items-center gap-2 px-3 py-2 text-sm hover:bg-muted/50">
                      <Checkbox id={`cdm-eq-${e.id}`} checked={e.selecionado} onCheckedChange={() => handleToggleEquipamento(e.id)} />
                      <label htmlFor={`cdm-eq-${e.id}`} className="min-w-0 flex-1 cursor-pointer truncate">
                        {e.nome}
                        {e.noDiagrama === false && <span className="ml-1.5 text-xs text-amber-600">fora do diagrama</span>}
                      </label>
                      {ambiguo ? (
                        <Select
                          value={config.fluxoManual?.[e.id] ?? "IGNORAR"}
                          onValueChange={(v) => setConfig((prev) => ({ ...prev, fluxoManual: { ...(prev.fluxoManual ?? {}), [e.id]: v as FluxoManualSelecao } }))}
                        >
                          <SelectTrigger className="h-7 w-[110px] text-xs" aria-label={`Fluxo de ${e.nome}`}><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="GERACAO">Geração</SelectItem>
                            <SelectItem value="CONSUMO">Carga</SelectItem>
                            <SelectItem value="BIDIRECIONAL">Rede</SelectItem>
                            <SelectItem value="IGNORAR">Não somar</SelectItem>
                          </SelectContent>
                        </Select>
                      ) : (
                        <span className="shrink-0 text-xs text-muted-foreground">{fluxo ?? e.categoria}</span>
                      )}
                    </div>
                  );
                })}
              </Lista>
            )}
          </Secao>

          <section className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <Label htmlFor="demandaGeracao" className="text-xs">Demanda de geração (kW)</Label>
              <Input type="number" id="demandaGeracao" inputMode="decimal" min={0} step={0.01} placeholder="—"
                value={config.demandaGeracao ?? ""} onChange={(e) => setConfig((prev) => ({ ...prev, demandaGeracao: lerKw(e.target.value) }))} />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="demandaCarga" className="text-xs">Demanda de carga (kW)</Label>
              <Input type="number" id="demandaCarga" inputMode="decimal" min={0} step={0.01} placeholder="—"
                value={config.demandaCarga ?? ""} onChange={(e) => setConfig((prev) => ({ ...prev, demandaCarga: lerKw(e.target.value) }))} />
            </div>
          </section>

          <section className="flex flex-col gap-3">
            <button type="button" onClick={() => setMaisOpcoes((v) => !v)} aria-expanded={maisOpcoes}
              className="flex w-fit items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground">
              <ChevronDown className={`h-3.5 w-3.5 transition-transform ${maisOpcoes ? "rotate-180" : ""}`} />
              Mais opções
            </button>
            {maisOpcoes && (
              <div className="flex flex-col gap-3 rounded-md border p-3">
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                  <Checkbox checked={config.aplicarPerdas} onCheckedChange={(c) => setConfig((prev) => ({ ...prev, aplicarPerdas: !!c }))} />
                  Aplicar fator de perdas do sistema
                </label>
                {config.aplicarPerdas && (
                  <div className="ml-6 flex items-center gap-2">
                    <Input type="number" id="perdas" min={0} max={10} step={0.5} className="h-8 w-20" aria-label="Percentual de perdas"
                      value={config.fatorPerdas} onChange={(e) => setConfig((prev) => ({ ...prev, fatorPerdas: parseFloat(e.target.value) || 0 }))} />
                    <span className="text-xs text-muted-foreground">% (típico 2,5–5)</span>
                  </div>
                )}
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                  <Checkbox checked={config.mostrarDetalhes} onCheckedChange={(c) => setConfig((prev) => ({ ...prev, mostrarDetalhes: !!c }))} />
                  Mostrar detalhes no gráfico
                </label>
              </div>
            )}
          </section>
        </div>

        <DialogFooter className="mt-auto gap-2 sm:justify-between">
          <Button variant="ghost" onClick={handleResetar} disabled={salvando}>Resetar</Button>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)} disabled={salvando}>Cancelar</Button>
            <Button onClick={handleSalvar} disabled={salvando}>{salvando ? "Salvando…" : "Salvar"}</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Secao({ titulo, dica, children }: { titulo: string; dica: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="text-sm font-semibold">{titulo}</h3>
      <p className="text-xs text-muted-foreground">{dica}</p>
      {children}
    </section>
  );
}

function Lista({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-col divide-y rounded-md border">{children}</div>;
}

function Linha({ id, nome, detalhe, marcado, onChange }: { id: string; nome: string; detalhe: string; marcado: boolean; onChange: (v: boolean) => void }) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm hover:bg-muted/50">
      <Checkbox id={id} checked={marcado} onCheckedChange={(v) => onChange(v === true)} />
      <span className="min-w-0 flex-1 truncate">{nome}</span>
      <span className="shrink-0 text-xs text-muted-foreground">{detalhe}</span>
    </label>
  );
}
