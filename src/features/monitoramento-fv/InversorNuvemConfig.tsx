import { useCallback, useEffect, useMemo, useState } from 'react';
import { Cloud, Loader2, Play } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/config/api';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { EstadoErro, EstadoVazio, Painel } from '@/core/components/common/padrao';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

interface FusionUnidade { unidade_id: string; nome: string }
interface HuaweiInv { devId: string; esn: string | null; name: string; model: string | null }
interface Candidato { id: string; nome: string; classificacao: string | null }
interface MapRow { equipamento_id: string; device_id: string; device_esn: string | null; device_name: string | null }
interface Dispositivos { plant_code: string; huawei: HuaweiInv[]; candidatos: Candidato[]; mapa: MapRow[] }

const NONE = '__none__';

/**
 * Config do fallback por-inversor (nuvem Fusion/Huawei). Admin escolhe uma usina
 * Fusion, vê os inversores da nuvem e vincula cada um ao equipamento NexON que o
 * representa. Depois disso, quando a TON fica obsoleta (> 40 min), o modal "Dados
 * em Tempo Real" do inversor mostra a leitura da nuvem no lugar do "sem dado".
 */
export function InversorNuvemConfig({ fusionUnidades }: { fusionUnidades: FusionUnidade[] }) {
  const [unidadeId, setUnidadeId] = useState('');
  const [data, setData] = useState<Dispositivos | null>(null);
  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [rodando, setRodando] = useState(false);

  const carregar = useCallback(async (uid: string) => {
    if (!uid) { setData(null); return; }
    setLoading(true); setErro(null);
    try {
      const r = await api.get(`/monitoramento-fv/inversores-nuvem/dispositivos?unidadeId=${encodeURIComponent(uid)}`);
      setData((r?.data?.data ?? r?.data) as Dispositivos);
    } catch (e: any) {
      setErro(e?.response?.data?.message || 'Não foi possível buscar os inversores na nuvem.');
      setData(null);
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { carregar(unidadeId); }, [unidadeId, carregar]);

  const mapaPorDevice = useMemo(
    () => new Map((data?.mapa ?? []).map((m) => [m.device_id, m])),
    [data],
  );

  const vincular = async (deviceId: string, equipamentoId: string) => {
    try {
      if (equipamentoId) {
        await api.post('/monitoramento-fv/inversores-nuvem/mapa', { equipamentoId, deviceId });
      } else {
        const m = mapaPorDevice.get(deviceId);
        if (m) await api.delete(`/monitoramento-fv/inversores-nuvem/mapa?equipamentoId=${encodeURIComponent(m.equipamento_id)}`);
      }
      await carregar(unidadeId);
      toast.success(equipamentoId ? 'Inversor vinculado' : 'Vínculo removido');
    } catch (e: any) {
      toast.error(e?.response?.data?.message || 'Não foi possível salvar o vínculo');
    }
  };

  const rodarAgora = async () => {
    setRodando(true);
    try {
      const r = await api.post('/monitoramento-fv/inversores-nuvem/sync', {});
      const d = (r?.data?.data ?? r?.data) as { escritos: number; pulados_ton_viva: number; erros: string[] };
      const resumo = `${d.escritos} leitura(s) gravada(s) · ${d.pulados_ton_viva} pulada(s) porque a TON está enviando`;
      if (d.erros?.length) toast.warning(resumo, { description: d.erros.join('; ') });
      else toast.success(resumo);
    } catch (e: any) {
      toast.error(e?.response?.data?.message || 'Não foi possível buscar na nuvem agora');
    } finally { setRodando(false); }
  };

  return (
    <Painel
      titulo="Leitura por inversor pela nuvem (Fusion Solar)"
      descricao="Quando a TON passa de 40 minutos sem dado, a janela Dados em tempo real do inversor mostra a leitura da nuvem (potência, temperatura, FP, geração), de hora em hora. Só a Fusion Solar dá dado por inversor."
      acoes={
        <Button size="sm" variant="outline" onClick={rodarAgora} disabled={rodando}>
          {rodando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Play className="mr-2 h-4 w-4" />}Buscar agora
        </Button>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Select value={unidadeId} onValueChange={setUnidadeId} disabled={fusionUnidades.length === 0}>
            <SelectTrigger className="w-full sm:w-72" aria-label="Usina Fusion Solar">
              <SelectValue placeholder={fusionUnidades.length ? 'Escolher usina Fusion Solar' : 'Nenhuma usina Fusion Solar no sync'} />
            </SelectTrigger>
            <SelectContent>
              {fusionUnidades.map((u) => <SelectItem key={u.unidade_id} value={u.unidade_id}>{u.nome}</SelectItem>)}
            </SelectContent>
          </Select>
          {data?.plant_code && <span className="text-xs text-muted-foreground">Planta <code className="font-mono">{data.plant_code}</code></span>}
        </div>

        {!unidadeId ? null : loading ? (
          <div className="space-y-2" aria-busy="true">
            {[0, 1, 2].map((i) => <Skeleton key={i} className="h-9 w-full" />)}
          </div>
        ) : erro ? (
          <EstadoErro mensagem="Não foi possível buscar os inversores." detalhe={erro} onTentarDeNovo={() => carregar(unidadeId)} />
        ) : data && data.huawei.length === 0 ? (
          <EstadoVazio icone={Cloud} titulo="A nuvem não devolveu inversores" descricao="Confira na Fusion Solar se a planta tem inversores cadastrados." />
        ) : data ? (
          <div className="overflow-x-auto rounded-md border">
            <Table className="table-minimal min-w-full">
              <TableHeader>
                <TableRow>
                  <TableHead>Inversor na nuvem</TableHead>
                  <TableHead>Número de série</TableHead>
                  <TableHead>Equipamento no NexON</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.huawei.map((inv) => {
                  const m = mapaPorDevice.get(inv.devId);
                  return (
                    <TableRow key={inv.devId}>
                      <TableCell>
                        {inv.name}
                        {inv.model && <span className="ml-1 text-xs text-muted-foreground">{inv.model}</span>}
                      </TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground">{inv.esn ?? '—'}</TableCell>
                      <TableCell>
                        <Select
                          value={m?.equipamento_id ?? NONE}
                          onValueChange={(v) => vincular(inv.devId, v === NONE ? '' : v)}
                        >
                          <SelectTrigger className="h-8 w-56 sm:w-64" aria-label={`Equipamento para ${inv.name}`}><SelectValue placeholder="Nenhum" /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value={NONE}>Nenhum</SelectItem>
                            {data.candidatos.map((c) => (
                              <SelectItem key={c.id} value={c.id}>
                                {c.nome}{c.classificacao ? ` (${c.classificacao})` : ''}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        ) : null}
      </div>
    </Painel>
  );
}

export default InversorNuvemConfig;
