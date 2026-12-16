import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { EquipamentoConfig } from "@/features/supervisorio/components/ConfiguracaoDemandaModal";
import type { FluxoFontes } from "../hooks/useConfiguracaoDemanda";

/**
 * Configuração PRÓPRIA do painel Demanda/Fluxo: quais dispositivos formam Geração, Carga e Rede.
 * Não mexe na lista do gráfico de demanda (cada painel tem a sua). Abre com a escolha salva ou,
 * sem escolha, com a regra automática pré-marcada; qualquer grupo pode ser marcado mesmo que a
 * regra não tenha achado nada.
 *   Geração → inversores · Carga → power meters · Rede → SSU / medidor da concessionária / gateway / PM.
 */
const CAT_GERACAO = new Set(["Inversor PV"]);
const CAT_CARGA = new Set(["Power Meter"]);
const CAT_REDE = new Set(["Padrão de Energia - Ramal de Entrada", "Gateway", "Medidor SSU", "Power Meter"]);

type Grupo = keyof FluxoFontes;

const GRUPOS: Array<{ chave: Grupo; titulo: string; dica: string; aceita: (e: EquipamentoConfig) => boolean }> = [
  { chave: "geracao", titulo: "Geração", dica: "Inversores somados como geração.", aceita: (e) => CAT_GERACAO.has(e.categoria) || e.fluxoEnergia === "GERACAO" },
  { chave: "carga", titulo: "Carga", dica: "Power meters somados como consumo.", aceita: (e) => CAT_CARGA.has(e.categoria) },
  { chave: "rede", titulo: "Rede", dica: "Medição no ponto de entrega (importa/exporta): SSU, medidor da concessionária, PM ou relé do DJ de entrada.", aceita: (e) => CAT_REDE.has(e.categoria) || e.fluxoEnergia === "BIDIRECIONAL" },
];

function numOuNull(s: string): number | null {
  const t = s.trim().replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function FontesDemandaFluxoModal({
  open,
  onOpenChange,
  equipamentos,
  fontesAtuais,
  escolhidas,
  demandaGeracao,
  demandaCarga,
  extrasRede = [],
  onSalvar,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  equipamentos: EquipamentoConfig[];
  /** O que o painel usa hoje (escolha salva ou regra automática). */
  fontesAtuais: FluxoFontes;
  /** true = há escolha salva (mostra "Voltar ao automático"). */
  escolhidas: boolean;
  demandaGeracao: number | null;
  demandaCarga: number | null;
  /** Medição dos equipamentos SCS (ex.: DJ-MED lido pelo relé), oferecida em Rede. id = quem publica a leitura. */
  extrasRede?: Array<{ id: string; nome: string; detalhe: string }>;
  onSalvar: (fontes: FluxoFontes | null, demandas: { demandaGeracao: number | null; demandaCarga: number | null }) => Promise<void>;
}) {
  const [sel, setSel] = useState<FluxoFontes>(fontesAtuais);
  const [dg, setDg] = useState("");
  const [dc, setDc] = useState("");
  const [salvando, setSalvando] = useState(false);

  // Reabre sempre a partir do estado atual.
  useEffect(() => {
    if (!open) return;
    setSel({ geracao: [...fontesAtuais.geracao], carga: [...fontesAtuais.carga], rede: [...fontesAtuais.rede] });
    setDg(demandaGeracao != null ? String(demandaGeracao) : "");
    setDc(demandaCarga != null ? String(demandaCarga) : "");
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const candidatos = useMemo(() => {
    const out = {} as Record<Grupo, EquipamentoConfig[]>;
    for (const g of GRUPOS) out[g.chave] = equipamentos.filter(g.aceita).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    const jaTem = new Set(out.rede.map((e) => e.id));
    const extras = extrasRede
      .filter((x) => !jaTem.has(x.id))
      .map((x): EquipamentoConfig => ({ id: x.id, nome: x.nome, tipo: "", categoria: x.detalhe, fluxoEnergia: "BIDIRECIONAL", selecionado: false, multiplicador: 1, online: true }));
    out.rede = [...out.rede, ...extras];
    return out;
  }, [equipamentos, extrasRede]);

  const alternar = (g: Grupo, id: string, marcar: boolean) =>
    setSel((s) => ({ ...s, [g]: marcar ? [...new Set([...s[g], id])] : s[g].filter((x) => x !== id) }));

  const salvar = async (fontes: FluxoFontes | null) => {
    // Tudo vazio esconderia o painel (e a engrenagem junto): pede pelo menos um.
    if (fontes && !fontes.geracao.length && !fontes.carga.length && !fontes.rede.length) {
      toast.error("Marque ao menos um dispositivo, ou use \"Voltar ao automático\".");
      return;
    }
    setSalvando(true);
    try {
      await onSalvar(fontes, { demandaGeracao: numOuNull(dg), demandaCarga: numOuNull(dc) });
      toast.success(fontes ? "Fontes do painel salvas" : "Painel voltou à regra automática");
      onOpenChange(false);
    } catch (e) {
      const msg = (e as { response?: { data?: { message?: string } } })?.response?.data?.message;
      toast.error(msg ? `Não salvou: ${msg}` : "Não salvou. Tente de novo.");
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Demanda / Fluxo</DialogTitle>
          <DialogDescription>
            Escolha os dispositivos de cada medidor. Vale só para este painel.
            {!escolhidas && " Marcado pela regra automática."}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          {GRUPOS.map((g) => (
            <section key={g.chave} className="flex flex-col gap-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-sm font-semibold">{g.titulo}</h3>
                <span className="text-xs text-muted-foreground">{sel[g.chave].length} selecionado(s)</span>
              </div>
              <p className="text-xs text-muted-foreground">{g.dica}</p>
              {candidatos[g.chave].length === 0 ? (
                <p className="rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">Nenhum dispositivo deste tipo na instalação.</p>
              ) : (
                <div className="flex flex-col divide-y rounded-md border">
                  {candidatos[g.chave].map((e) => {
                    const marcado = sel[g.chave].includes(e.id);
                    const idHtml = `fdf-${g.chave}-${e.id}`;
                    return (
                      <label key={e.id} htmlFor={idHtml} className="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm hover:bg-muted/50">
                        <Checkbox id={idHtml} checked={marcado} onCheckedChange={(v) => alternar(g.chave, e.id, v === true)} />
                        <span className="min-w-0 flex-1 truncate">{e.nome}</span>
                        <span className="shrink-0 text-xs text-muted-foreground">{e.categoria || e.tipo}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </section>
          ))}

          <section className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <Label htmlFor="fdf-dg" className="text-xs">Demanda de geração (kW)</Label>
              <Input id="fdf-dg" inputMode="decimal" value={dg} onChange={(e) => setDg(e.target.value)} placeholder="—" />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="fdf-dc" className="text-xs">Demanda de carga (kW)</Label>
              <Input id="fdf-dc" inputMode="decimal" value={dc} onChange={(e) => setDc(e.target.value)} placeholder="—" />
            </div>
          </section>
        </div>

        <DialogFooter className="mt-auto gap-2 sm:justify-between">
          {escolhidas ? (
            <Button variant="ghost" disabled={salvando} onClick={() => void salvar(null)}>Voltar ao automático</Button>
          ) : <span />}
          <div className="flex gap-2">
            <Button variant="outline" disabled={salvando} onClick={() => onOpenChange(false)}>Cancelar</Button>
            <Button disabled={salvando} onClick={() => void salvar(sel)}>{salvando ? "Salvando…" : "Salvar"}</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
