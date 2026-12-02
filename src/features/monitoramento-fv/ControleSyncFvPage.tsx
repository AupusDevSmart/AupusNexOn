import { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/config/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { BotaoAtualizar, Kpi, KpiFaixa, Painel, type Tom } from '@/core/components/common/padrao';
import { CampoForm, msgErro, useConfirmar } from './envio-compartilhado';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { BaseTable, limiteValido, paginaValida, POR_PAGINA_PADRAO } from '@/core/components/common/base-table/BaseTable';
import type { TableColumn } from '@/core/types/base';
import { useFiltrosNaUrl } from '@/hooks/useEstadoLembrado';
import { InversorNuvemConfig } from './InversorNuvemConfig';

interface Config {
  unidade_id: string; nome: string; provedor: string; provedor_planta_id: string;
  predicao: number | null; frequencia_min: number; ativo: boolean; ultima_sync: string | null; req_hora: number;
}
type LinhaConfig = Config & { id: string };
interface Budget { provedor: string; req_hora: number; limite: number; folga: number; usinas_ativas: number }
interface UnidadeDisp { unidade_id: string; nome: string }

const PROVEDORES = [
  { v: 'isolarcloud', l: 'iSolarCloud' },
  { v: 'fusion_solar', l: 'Fusion Solar' },
  { v: 'deye', l: 'Deye' },
];
const FREQS = [
  { v: 1440, l: 'Diária' }, { v: 720, l: '12 em 12h' }, { v: 360, l: '6 em 6h' },
  { v: 60, l: 'A cada 1h' }, { v: 30, l: 'A cada 30 min' }, { v: 15, l: 'A cada 15 min' }, { v: 5, l: 'A cada 5 min' },
];
const freqLabel = (m: number) => FREQS.find((f) => f.v === m)?.l ?? `${m} min`;

/** Página e itens por página na URL com prefixo da aba (`?syncPage=&syncLimit=`), NEXON-158. */
const FILTROS_INICIAIS = { syncPage: 1, syncLimit: POR_PAGINA_PADRAO };

export function ControleSyncFvPage() {
  const [configs, setConfigs] = useState<Config[]>([]);
  const [budget, setBudget] = useState<Budget[]>([]);
  const [disp, setDisp] = useState<UnidadeDisp[]>([]);
  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [confirmar, dialogo] = useConfirmar();
  const [novo, setNovo] = useState({ unidadeId: '', provedor: 'isolarcloud', plantaId: '', predicao: '', freq: 1440 });
  const [plantasProv, setPlantasProv] = useState<Array<{ id: string; nome: string; capacidade_kwp: number | null }>>([]);
  const [loadingPlantas, setLoadingPlantas] = useState(false);
  const [filtros, setFiltros] = useFiltrosNaUrl('monitoramento-fv:sync', FILTROS_INICIAIS);
  const limite = limiteValido(filtros.syncLimit, FILTROS_INICIAIS.syncLimit);
  const pagina = paginaValida(filtros.syncPage);

  const carregar = useCallback(async () => {
    setLoading(true);
    setErro(null);
    try {
      const [r, d] = await Promise.all([
        api.get('/monitoramento-fv/config'),
        api.get('/monitoramento-fv/config/unidades-disponiveis'),
      ]);
      const data = r?.data?.data ?? r?.data;
      setConfigs(data?.configs ?? []);
      setBudget(data?.budget ?? []);
      setDisp((d?.data?.data ?? d?.data ?? []) as UnidadeDisp[]);
    } catch (e: any) {
      setErro(msgErro(e, 'Não foi possível carregar as usinas do sync.'));
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { carregar(); }, [carregar]);

  // Busca as plantas do provedor selecionado (pro seletor, em vez de digitar o ID).
  useEffect(() => {
    let vivo = true;
    setLoadingPlantas(true);
    setPlantasProv([]);
    api.get(`/monitoramento-fv/config/plantas-provedor?provedor=${novo.provedor}`)
      .then((r: any) => { if (vivo) setPlantasProv((r?.data?.data ?? r?.data ?? []) as any[]); })
      .catch(() => { if (vivo) setPlantasProv([]); })
      .finally(() => { if (vivo) setLoadingPlantas(false); });
    return () => { vivo = false; };
  }, [novo.provedor]);

  const salvar = async (c: Partial<Config> & { unidadeId: string; provedor: string; plantaId: string; predicao: number | null; freq: number; ativo: boolean }) => {
    try {
      await api.put('/monitoramento-fv/config', {
        unidadeId: c.unidadeId, provedorMonitoramento: c.provedor, provedorPlantaId: c.plantaId,
        predicaoDiariaKwh: c.predicao, frequenciaMin: c.freq, ativo: c.ativo,
      });
      toast.success('Configuração salva');
      await carregar();
      return true;
    } catch (e: any) {
      toast.error(msgErro(e, 'Não foi possível salvar'));
      return false;
    }
  };

  const salvarNovo = async () => {
    if (!novo.unidadeId) { toast.error('Escolha a usina'); return; }
    if (!novo.plantaId.trim()) { toast.error('Informe a planta no provedor'); return; }
    const ok = await salvar({ unidadeId: novo.unidadeId, provedor: novo.provedor, plantaId: novo.plantaId.trim(),
      predicao: novo.predicao ? Number(novo.predicao) : null, freq: novo.freq, ativo: true });
    // Mantém o que foi digitado quando a API recusa (ex.: estourou o teto de requisições).
    if (ok) setNovo({ unidadeId: '', provedor: 'isolarcloud', plantaId: '', predicao: '', freq: 1440 });
  };

  const toggleAtivo = (c: Config) => salvar({ unidadeId: c.unidade_id, provedor: c.provedor, plantaId: c.provedor_planta_id, predicao: c.predicao, freq: c.frequencia_min, ativo: !c.ativo });
  const mudarFreq = (c: Config, freq: number) => salvar({ unidadeId: c.unidade_id, provedor: c.provedor, plantaId: c.provedor_planta_id, predicao: c.predicao, freq, ativo: c.ativo });

  const remover = async (c: Config) => {
    const ok = await confirmar({
      titulo: `Tirar ${c.nome} do sync?`,
      descricao: 'A geração desta usina deixa de ser puxada da nuvem. O que já foi gravado continua.',
      confirmar: 'Tirar do sync',
      perigo: true,
    });
    if (!ok) return;
    try {
      await api.delete(`/monitoramento-fv/config?unidadeId=${encodeURIComponent(c.unidade_id)}`);
      toast.success(`${c.nome} saiu do sync`);
      await carregar();
    } catch (e: any) { toast.error(msgErro(e, 'Não foi possível remover')); }
  };

  const provLabel = (v: string) => PROVEDORES.find((p) => p.v === v)?.l ?? v;

  const linhas: LinhaConfig[] = configs.map((c) => ({ ...c, id: c.unidade_id }));
  const totalPages = Math.max(1, Math.ceil(linhas.length / limite));
  // Enquanto carrega, mantém a página pedida (a lista ainda está vazia).
  const atual = loading && configs.length === 0 ? pagina : Math.min(pagina, totalPages);
  // Usina inativa fica apagada, como a linha inteira era antes.
  const apagada = (c: Config) => (!c.ativo ? 'opacity-50' : '');

  const colunas: TableColumn<LinhaConfig>[] = [
    { key: 'nome', label: 'Usina', primaryOnMobile: true, render: (c) => <span className={`font-medium ${apagada(c)}`}>{c.nome}</span> },
    { key: 'provedor', label: 'Provedor', render: (c) => <span className={apagada(c)}>{provLabel(c.provedor)}</span> },
    { key: 'provedor_planta_id', label: 'ID planta', render: (c) => <span className={`font-mono text-xs ${apagada(c)}`}>{c.provedor_planta_id}</span> },
    {
      key: 'frequencia_min',
      label: 'Periodicidade',
      render: (c) => (
        <Select value={String(c.frequencia_min)} onValueChange={(v) => mudarFreq(c, Number(v))}>
          <SelectTrigger className="h-8 w-36"><SelectValue>{freqLabel(c.frequencia_min)}</SelectValue></SelectTrigger>
          <SelectContent>{FREQS.map((f) => <SelectItem key={f.v} value={String(f.v)}>{f.l}</SelectItem>)}</SelectContent>
        </Select>
      ),
    },
    { key: 'req_hora', label: 'Req./hora', className: 'text-right', render: (c) => <span className={`tabular-nums ${apagada(c)}`}>{c.req_hora}</span> },
    { key: 'ultima_sync', label: 'Última sync', render: (c) => <span className="text-xs text-muted-foreground">{c.ultima_sync ?? '—'}</span> },
    {
      key: 'ativo',
      label: 'Estado',
      render: (c) => (
        <label className="inline-flex cursor-pointer items-center gap-2 text-xs">
          <Switch checked={c.ativo} onCheckedChange={() => toggleAtivo(c)} aria-label={c.ativo ? `Pausar sync de ${c.nome}` : `Ligar sync de ${c.nome}`} />
          <span className={c.ativo ? 'text-foreground' : 'text-muted-foreground'}>{c.ativo ? 'Ligado' : 'Pausado'}</span>
        </label>
      ),
    },
  ];

  const tomBudget = (pct: number): Tom | undefined => (pct >= 90 ? 'perigo' : pct >= 70 ? 'aviso' : undefined);

  return (
    // Desktop: a aba ocupa a altura e só a tabela rola (NEXON-158).
    <div className="space-y-6 sm:flex sm:h-full sm:flex-col sm:space-y-0 sm:gap-6">
      {dialogo}

      {/* Uso do teto de 2000 requisições/hora por provedor */}
      {budget.length > 0 && (
        <KpiFaixa colunas={3} className="mb-0">
          {budget.map((b) => {
            const pct = b.limite > 0 ? Math.min(100, (b.req_hora / b.limite) * 100) : 0;
            return (
              <Kpi
                key={b.provedor}
                rotulo={provLabel(b.provedor)}
                valor={b.req_hora.toLocaleString('pt-BR')}
                unidade={`de ${b.limite.toLocaleString('pt-BR')} req./hora`}
                detalhe={`${b.usinas_ativas} usina${b.usinas_ativas === 1 ? '' : 's'} ligada${b.usinas_ativas === 1 ? '' : 's'} · sobra ${b.folga.toLocaleString('pt-BR')}`}
                tom={tomBudget(pct)}
              />
            );
          })}
        </KpiFaixa>
      )}

      <Painel
        titulo="Adicionar usina ao sync"
        descricao="De qual nuvem puxar a geração e com que frequência. Cada provedor aceita até 2000 requisições por hora; acima disso a configuração é recusada."
      >
        <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <CampoForm rotulo="Usina (ainda fora do sync)" className="sm:col-span-2">
            <Select value={novo.unidadeId} onValueChange={(v) => setNovo((s) => ({ ...s, unidadeId: v }))}>
              <SelectTrigger><SelectValue placeholder={disp.length ? 'Selecionar usina' : 'Todas já estão no sync'} /></SelectTrigger>
              <SelectContent>{disp.map((u) => <SelectItem key={u.unidade_id} value={u.unidade_id}>{u.nome}</SelectItem>)}</SelectContent>
            </Select>
          </CampoForm>
          <CampoForm rotulo="Provedor">
            <Select value={novo.provedor} onValueChange={(v) => setNovo((s) => ({ ...s, provedor: v }))}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{PROVEDORES.map((p) => <SelectItem key={p.v} value={p.v}>{p.l}</SelectItem>)}</SelectContent>
            </Select>
          </CampoForm>
          <CampoForm rotulo="Planta no provedor">
            {loadingPlantas || plantasProv.length > 0 ? (
              <Select value={novo.plantaId} onValueChange={(v) => setNovo((s) => ({ ...s, plantaId: v }))}>
                <SelectTrigger><SelectValue placeholder={loadingPlantas ? 'Buscando plantas…' : 'Selecionar planta'} /></SelectTrigger>
                <SelectContent>
                  {plantasProv.map((p) => (
                    <SelectItem key={p.id} value={p.id}>{p.nome} ({p.id})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <Input value={novo.plantaId} onChange={(e) => setNovo((s) => ({ ...s, plantaId: e.target.value }))} placeholder="Código da planta" />
            )}
          </CampoForm>
          <CampoForm rotulo="Frequência">
            <Select value={String(novo.freq)} onValueChange={(v) => setNovo((s) => ({ ...s, freq: Number(v) }))}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{FREQS.map((f) => <SelectItem key={f.v} value={String(f.v)}>{f.l}</SelectItem>)}</SelectContent>
            </Select>
          </CampoForm>
          <CampoForm rotulo="Meta por dia (kWh)">
            <Input inputMode="decimal" value={novo.predicao} onChange={(e) => setNovo((s) => ({ ...s, predicao: e.target.value }))} placeholder="Opcional" />
          </CampoForm>
        </div>
        <div className="mt-4 flex justify-end">
          <Button onClick={salvarNovo} disabled={!disp.length} className="w-full sm:w-auto">
            <Plus className="mr-2 h-4 w-4" />Adicionar ao sync
          </Button>
        </div>
      </Painel>

      {/* Desktop: só a tabela rola, com a paginação sempre à vista (NEXON-158). */}
      <section className="sm:flex sm:min-h-64 sm:flex-1 sm:flex-col">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold">Usinas no sync</h2>
          <BotaoAtualizar onClick={carregar} carregando={loading} />
        </div>
        <div className="sm:min-h-0 sm:flex-1">
          <BaseTable
            data={linhas.slice((atual - 1) * limite, atual * limite)}
            columns={colunas}
            pagination={{ page: atual, limit: limite, total: linhas.length, totalPages }}
            loading={loading && configs.length === 0}
            onPageChange={(syncPage) => setFiltros((f) => ({ ...f, syncPage }))}
            onLimitChange={(syncLimit) => setFiltros((f) => ({ ...f, syncLimit, syncPage: 1 }))}
            onDelete={(c: LinhaConfig) => { void remover(c); }}
            error={erro}
            onRetry={carregar}
            emptyMessage="Nenhuma usina no sync"
            emptyDescription="Adicione uma usina acima para começar a puxar a geração da nuvem."
          />
        </div>
      </section>

      <InversorNuvemConfig
        fusionUnidades={configs
          .filter((c) => c.provedor === 'fusion_solar')
          .map((c) => ({ unidade_id: c.unidade_id, nome: c.nome }))}
      />
    </div>
  );
}

export default ControleSyncFvPage;
