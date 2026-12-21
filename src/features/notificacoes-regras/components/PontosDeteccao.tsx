import { useEffect, useState } from 'react';
import { Loader2, Zap } from 'lucide-react';
import { api } from '@/config/api';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from '@/hooks/use-toast';
import { formatApiError } from '@/utils/api-error';

/**
 * Pontos que disparam a falta de energia / DJ caído de cada unidade: a entrada da TON com o
 * contato do relé de subtensão (27) e os inversores que dão a tensão. Salvo por unidade,
 * separado da regra (a mesma unidade serve a todas as regras desses eventos).
 */

interface Config {
  ton_id: string;
  bi: string;
  bi_ok_valor: number;
  inversor_ids: string[] | null;
  reclamar_concessionaria: boolean;
}
interface UnidadeOpcoes {
  unidade_id: string;
  unidade: string;
  planta: string;
  tons: { id: string; nome: string; entradas: string[] }[];
  inversores: { id: string; nome: string }[];
  config: Config | null;
}

const corpo = (r: any) => r?.data?.data?.data ?? r?.data?.data ?? r?.data;
const rotuloEntrada = (k: string) => `BI${k.replace(/^d/, '')}`;

export function PontosDeteccao({ plantaIds, somenteLeitura }: { plantaIds: string[]; somenteLeitura: boolean }) {
  const [unidades, setUnidades] = useState<UnidadeOpcoes[] | null>(null);
  const chave = plantaIds.join(',');

  useEffect(() => {
    if (!chave) { setUnidades([]); return; }
    let vivo = true;
    setUnidades(null);
    api.get(`/falta-energia/deteccao/opcoes?planta_ids=${encodeURIComponent(chave)}`)
      .then((r) => { if (vivo) setUnidades(corpo(r)?.unidades ?? []); })
      .catch((e) => { if (vivo) { setUnidades([]); toast({ title: 'Pontos não carregados', description: formatApiError(e), variant: 'destructive' }); } });
    return () => { vivo = false; };
  }, [chave]);

  return (
    <div className="space-y-2 rounded-md border border-border p-3">
      <div className="flex items-center gap-2 text-sm font-medium">
        <Zap className="h-4 w-4" />
        Pontos que disparam
      </div>
      <p className="text-xs text-muted-foreground">
        Em cada unidade: a entrada da TON ligada no relé de subtensão (27) e os inversores que medem a tensão.
        Vale para todas as regras de Falta de energia e Disjuntor caiu.
      </p>
      {!chave ? (
        <p className="text-xs text-muted-foreground">Escolha a planta acima para ligar os pontos.</p>
      ) : unidades === null ? (
        <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
      ) : unidades.length === 0 ? (
        <p className="text-xs text-muted-foreground">Nenhuma unidade nessas plantas.</p>
      ) : (
        <div className="space-y-3">
          {unidades.map((u) => <UnidadePontos key={u.unidade_id} u={u} somenteLeitura={somenteLeitura} />)}
        </div>
      )}
    </div>
  );
}

function UnidadePontos({ u, somenteLeitura }: { u: UnidadeOpcoes; somenteLeitura: boolean }) {
  const inicial = (): Config => u.config ?? {
    ton_id: u.tons[0]?.id ?? '',
    bi: 'd1',
    bi_ok_valor: 1,
    inversor_ids: null,
    reclamar_concessionaria: false,
  };
  const [ativo, setAtivo] = useState(!!u.config);
  const [cfg, setCfg] = useState<Config>(inicial);
  const [salvando, setSalvando] = useState(false);
  const ton = u.tons.find((t) => t.id === cfg.ton_id);
  const marcados = cfg.inversor_ids ?? [];
  const set = <K extends keyof Config>(k: K, v: Config[K]) => setCfg((c) => ({ ...c, [k]: v }));

  const salvar = async () => {
    setSalvando(true);
    try {
      await api.put(`/falta-energia/deteccao/unidade/${u.unidade_id}`, ativo
        ? { ativo: true, ...cfg, inversor_ids: cfg.inversor_ids?.length ? cfg.inversor_ids : null }
        : { ativo: false });
      toast({ title: ativo ? `Pontos de ${u.unidade} salvos` : `Detecção de ${u.unidade} desligada` });
    } catch (e) {
      toast({ title: 'Não salvou', description: formatApiError(e), variant: 'destructive' });
    } finally {
      setSalvando(false);
    }
  };

  return (
    <fieldset disabled={somenteLeitura || salvando} className="space-y-3 rounded-md bg-muted/40 p-3">
      <label className="flex items-center gap-3 text-sm font-medium">
        <Switch checked={ativo} onCheckedChange={setAtivo} />
        {u.unidade} <span className="font-normal text-muted-foreground">· {u.planta}</span>
      </label>
      {ativo && (u.tons.length === 0 ? (
        <p className="text-xs text-amber-700 dark:text-amber-300">Esta unidade não tem TON. A detecção precisa da entrada do relé de subtensão numa TON.</p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label className="text-xs">TON</Label>
              <Select value={cfg.ton_id} onValueChange={(v) => set('ton_id', v)}>
                <SelectTrigger className="h-9"><SelectValue placeholder="Escolha" /></SelectTrigger>
                <SelectContent>{u.tons.map((t) => <SelectItem key={t.id} value={t.id}>{t.nome}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Entrada do relé de subtensão</Label>
              <Select value={cfg.bi} onValueChange={(v) => set('bi', v)}>
                <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {(ton?.entradas ?? ['d1']).map((k) => <SelectItem key={k} value={k}>{rotuloEntrada(k)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Com tensão OK a entrada fica em</Label>
              <Select value={String(cfg.bi_ok_valor)} onValueChange={(v) => set('bi_ok_valor', Number(v))}>
                <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="1">1 (contato fechado)</SelectItem>
                  <SelectItem value="0">0 (contato aberto)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Inversores que medem a tensão (falta de fase e disjuntor caiu)</Label>
            {u.inversores.length === 0 ? (
              <p className="text-xs text-muted-foreground">Sem inversores: só a entrada do relé vale (falta de fase e disjuntor caiu não são detectados).</p>
            ) : (
              <div className="flex flex-wrap gap-3">
                {u.inversores.map((i) => (
                  <label key={i.id} className="flex cursor-pointer items-center gap-2 text-sm">
                    <Checkbox
                      checked={marcados.length === 0 || marcados.includes(i.id)}
                      onCheckedChange={(v) => {
                        const base = marcados.length === 0 ? u.inversores.map((x) => x.id) : marcados;
                        const novo = v === true ? [...new Set([...base, i.id])] : base.filter((x) => x !== i.id);
                        if (!novo.length) return; // pelo menos um inversor
                        set('inversor_ids', novo.length === u.inversores.length ? null : novo);
                      }}
                    />
                    {i.nome}
                  </label>
                ))}
              </div>
            )}
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <Checkbox checked={cfg.reclamar_concessionaria} onCheckedChange={(v) => set('reclamar_concessionaria', v === true)} />
            Abrir reclamação na concessionária automaticamente (falta de energia e falta de fase)
          </label>
        </>
      ))}
      {!somenteLeitura && (
        <button type="button" className="btn-minimal-outline" onClick={salvar} disabled={salvando || (ativo && !cfg.ton_id)}>
          {salvando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Salvar pontos de {u.unidade}
        </button>
      )}
    </fieldset>
  );
}
