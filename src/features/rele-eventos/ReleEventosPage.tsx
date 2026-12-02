import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Bell, Clock, Cpu, Pause, Play, Plus, ShieldAlert, Tag, Zap } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/config/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ComDica } from '@/components/ui/com-dica';
import { Layout } from '@/components/common/Layout';
import { TitleCard } from '@/components/common/title-card';
import { BaseFilters } from '@/components/common/base-filters/BaseFilters';
import { BaseTable, limiteValido, paginaValida, POR_PAGINA_PADRAO } from '@/core/components/common/base-table/BaseTable';
import { Aviso, BotaoAtualizar, Kpi, KpiFaixa, Painel, StatusBadge } from '@/core/components/common/padrao';
import type { BaseFilters as FiltrosBase, FilterConfig, TableColumn } from '@/core/types/base';
import { useFiltrosNaUrl } from '@/hooks/useEstadoLembrado';

type FiltrosTela = FiltrosBase & { device: string };
const filtrosConfig: FilterConfig[] = [{ key: 'device', type: 'search', placeholder: 'Buscar relé' }];

/** Mensagem de erro da API, ou o texto padrão. */
const msgErro = (err: unknown, padrao: string): string =>
  (err as { response?: { data?: { message?: string } } })?.response?.data?.message || padrao;

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- envelope da API varia por rota
const unwrap = (r: any) => r?.data?.data?.data ?? r?.data?.data ?? r?.data;

interface Evento {
  id: string;
  device: string;
  origem_protocolo: string;
  ts_fonte: string | null;
  ts_recebido: string;
  hora_confiavel: boolean;
  tipo_registro: number | null;
  fun: number | null;
  inf: number | null;
  evento: string | null;
  estado: string | null;
  tempo_relativo_ms: number | null;
  falta_num: number | null;
  valor: number | null;
  equipamento_nome: string | null;
}
/** Filtro por relé, página e itens por página na URL e lembrados (NEXON-158). */
const FILTROS_INICIAIS = { device: '', page: 1, limit: POR_PAGINA_PADRAO };

const fmtHora = (ts: string | null) => {
  if (!ts) return '—';
  // "YYYY-MM-DD HH:MM:SS.mmm" -> "DD/MM HH:MM:SS.mmm"
  const [d, h] = ts.split(' ');
  const [, mo, da] = d.split('-');
  return `${da}/${mo} ${h ?? ''}`;
};

const colunas: TableColumn<Evento>[] = [
  {
    key: 'ts_fonte',
    label: 'Hora (relé)',
    className: 'w-[150px]',
    render: (e) => (
      <div className="flex items-center gap-1 font-mono text-xs">
        {!e.hora_confiavel && (
          <ComDica dica="O relógio do relé estava fora de hora: esta hora pode estar errada.">
            <span tabIndex={0} aria-label="Hora pode estar errada" className="nx-tom-aviso nx-tom-texto inline-flex">
              <AlertTriangle className="h-3 w-3 shrink-0" />
            </span>
          </ComDica>
        )}
        {fmtHora(e.ts_fonte)}
      </div>
    ),
  },
  {
    key: 'device',
    label: 'Relé',
    render: (e) => (
      <div className="text-xs">
        <div className="font-medium">{e.device}</div>
        {e.equipamento_nome && <div className="text-xs text-muted-foreground">{e.equipamento_nome}</div>}
      </div>
    ),
  },
  {
    key: 'evento',
    label: 'Evento',
    primaryOnMobile: true,
    render: (e) => (
      <span className="flex flex-wrap items-center gap-1.5 text-xs">
        {e.evento ?? (
          <>
            <span className="font-mono text-muted-foreground">FUN={e.fun} INF={e.inf}</span>
            <StatusBadge tom="aviso">sem nome</StatusBadge>
          </>
        )}
      </span>
    ),
  },
  {
    key: 'estado',
    label: 'Estado',
    className: 'w-[90px]',
    render: (e) =>
      e.estado === 'on' ? (
        <StatusBadge tom="perigo" ponto>Ativo</StatusBadge>
      ) : e.estado === 'off' ? (
        <StatusBadge tom="neutro" ponto>Normal</StatusBadge>
      ) : e.estado ? (
        <StatusBadge>{e.estado}</StatusBadge>
      ) : null,
  },
  {
    key: 'tempo_relativo_ms',
    label: 'T. relativo',
    className: 'w-[90px]',
    render: (e) =>
      e.tempo_relativo_ms != null && e.tempo_relativo_ms !== 65535 ? (
        <span className="flex items-center gap-1 text-xs font-mono"><Clock className="h-3 w-3 text-muted-foreground" />{e.tempo_relativo_ms} ms</span>
      ) : <span className="text-xs font-mono">—</span>,
  },
  {
    key: 'falta_num',
    label: 'Falta',
    className: 'w-[70px]',
    render: (e) => <span className="text-xs font-mono">{e.falta_num ? e.falta_num : '—'}</span>,
  },
  {
    key: 'valor',
    label: 'Valor',
    className: 'w-[90px]',
    render: (e) => <span className="text-xs font-mono">{e.valor != null ? e.valor.toFixed(3) : '—'}</span>,
  },
];

interface CodigoDesconhecido { protocolo: string; fun: number; inf: number; ocorrencias: number }

/**
 * SOE — eventos de proteção com timestamp da FONTE (o relé).
 * Ordenado pela hora do relé, não a de chegada. Ver docs/IOT-SOE-EVENTOS-RELE.md.
 */
export function ReleEventosPage() {
  const [eventos, setEventos] = useState<Evento[]>([]);
  const [desconhecidos, setDesconhecidos] = useState<CodigoDesconhecido[]>([]);
  const [loading, setLoading] = useState(true);
  const [filtros, setFiltros] = useFiltrosNaUrl('rele-eventos', FILTROS_INICIAIS);
  const device = String(filtros.device ?? '');
  const setDevice = (valor: string) => setFiltros((f) => ({ ...f, device: valor, page: 1 }));
  const [erro, setErro] = useState<string | null>(null);
  const [atualizando, setAtualizando] = useState(false);
  const [nomeando, setNomeando] = useState<Record<string, string>>({});
  const [verCodigos, setVerCodigos] = useState(false);
  const [auto, setAuto] = useState(true);

  const carregar = useCallback(async () => {
    setAtualizando(true);
    try {
      const [e, d] = await Promise.all([
        api.get(`/rele-eventos?limit=200${device.trim() ? `&device=${encodeURIComponent(device.trim())}` : ''}`),
        api.get('/rele-eventos/codigos/desconhecidos'),
      ]);
      setEventos(unwrap(e) ?? []);
      setDesconhecidos(unwrap(d) ?? []);
      setErro(null);
    } catch (err) {
      const msg = msgErro(err, 'Não foi possível carregar os eventos.');
      setErro(msg);
      // Com a atualização automática, o mesmo aviso não se repete a cada 10 s.
      toast.error(msg, { id: 'rele-eventos-carga' });
    } finally {
      setLoading(false);
      setAtualizando(false);
    }
  }, [device]);

  useEffect(() => { void carregar(); }, [carregar]);
  useEffect(() => {
    if (!auto) return;
    const t = setInterval(() => void carregar(), 10000);
    return () => clearInterval(t);
  }, [auto, carregar]);

  const salvarCodigo = async (c: CodigoDesconhecido) => {
    const key = `${c.protocolo}/${c.fun}/${c.inf}`;
    const nome = (nomeando[key] ?? '').trim();
    if (!nome) { toast.error('Dê um nome ao evento.'); return; }
    try {
      const r = await api.post('/rele-eventos/codigos', { protocolo: c.protocolo, fun: c.fun, inf: c.inf, evento: nome });
      const n = unwrap(r)?.reprocessados ?? 0;
      toast.success(`"${nome}" salvo`, {
        description: n > 0 ? `${n} ${n === 1 ? 'evento antigo recebeu' : 'eventos antigos receberam'} o nome.` : undefined,
      });
      setNomeando((p) => ({ ...p, [key]: '' }));
      await carregar();
    } catch (err) {
      toast.error(msgErro(err, 'Não foi possível salvar o nome.'));
    }
  };

  // Paginação no cliente sobre os 200 eventos mais recentes que a API devolve.
  const limite = limiteValido(filtros.limit, FILTROS_INICIAIS.limit);
  const pagina = paginaValida(filtros.page);
  const totalPaginas = Math.max(1, Math.ceil(eventos.length / limite));
  // Enquanto carrega, mantém a página pedida (a lista ainda está vazia).
  const atual = loading && eventos.length === 0 ? pagina : Math.min(pagina, totalPaginas);

  // Indicadores dos eventos já carregados (os 200 mais recentes).
  const kpis = useMemo(() => ({
    atuacoes: eventos.filter((e) => e.estado === 'on').length,
    reles: new Set(eventos.map((e) => e.device)).size,
    horaDuvidosa: eventos.filter((e) => !e.hora_confiavel).length,
  }), [eventos]);

  return (
    <Layout>
      <Layout.Main>
        {/* Desktop: a tela ocupa a altura e só a tabela rola (NEXON-158). */}
        <div className="flex flex-col w-full sm:h-full">
          <TitleCard
            title="Alarmes e eventos"
            description="O que os relés de proteção registraram, na ordem em que aconteceu."
            icon={Bell}
            count={loading ? undefined : eventos.length}
          />

          <div className="flex flex-col lg:flex-row gap-3 mb-6">
            <div className="flex-1">
              <BaseFilters<FiltrosTela>
                filters={{ device }}
                config={filtrosConfig}
                onFilterChange={(f) => { if (f.device !== undefined) setDevice(f.device); }}
              />
            </div>
            <div className="flex gap-2">
              <ComDica dica={auto ? 'Pausar a atualização automática' : 'Atualizar sozinho a cada 10 segundos'}>
                <Button
                  type="button"
                  variant="outline"
                  aria-pressed={auto}
                  onClick={() => setAuto((a) => !a)}
                  className="flex-1 whitespace-nowrap lg:flex-none"
                >
                  {auto ? <Pause className="mr-2 h-4 w-4" /> : <Play className="mr-2 h-4 w-4" />}
                  {auto ? 'Ao vivo' : 'Pausado'}
                </Button>
              </ComDica>
              <BotaoAtualizar onClick={() => void carregar()} carregando={atualizando && !auto} />
            </div>
          </div>

          <KpiFaixa colunas={4}>
            <Kpi rotulo="Eventos" icone={Zap} valor={eventos.length} carregando={loading}
              detalhe="os mais recentes" />
            <Kpi rotulo="Atuações" icone={ShieldAlert} valor={kpis.atuacoes} carregando={loading}
              tom={kpis.atuacoes > 0 ? 'perigo' : undefined} />
            <Kpi rotulo="Relés" icone={Cpu} valor={kpis.reles} carregando={loading} />
            <Kpi rotulo="Hora duvidosa" icone={Clock} valor={kpis.horaDuvidosa} carregando={loading}
              tom={kpis.horaDuvidosa > 0 ? 'aviso' : undefined}
              detalhe="relógio do relé fora de hora" />
          </KpiFaixa>

          {/* Fila de curadoria: códigos vistos em campo sem nome. Fica recolhida para
              não empurrar a tabela; no desktop a lista tem altura máxima. */}
          {desconhecidos.length > 0 && (
            <div className="mb-4 space-y-2 sm:shrink-0">
              <Aviso
                tom="aviso"
                titulo={`${desconhecidos.length} ${desconhecidos.length === 1 ? 'código sem nome' : 'códigos sem nome'}`}
                acao={
                  <Button variant="outline" size="sm" onClick={() => setVerCodigos((v) => !v)} aria-expanded={verCodigos}>
                    <Tag className="mr-2 h-4 w-4" />
                    {verCodigos ? 'Esconder' : 'Dar nome'}
                  </Button>
                }
              >
                Dê um nome e os eventos antigos com esse código também passam a mostrá-lo.
              </Aviso>
              {verCodigos && (
                <Painel corpoClassName="space-y-2 sm:max-h-48 sm:overflow-y-auto">
                  {desconhecidos.map((c) => {
                    const key = `${c.protocolo}/${c.fun}/${c.inf}`;
                    return (
                      <div key={key} className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono">FUN={c.fun} INF={c.inf}</span>
                        <span className="text-muted-foreground tabular-nums">{c.ocorrencias}×</span>
                        <Input
                          value={nomeando[key] ?? ''}
                          onChange={(e) => setNomeando((p) => ({ ...p, [key]: e.target.value }))}
                          onKeyDown={(e) => e.key === 'Enter' && void salvarCodigo(c)}
                          placeholder="Ex.: Trip 51 fase A"
                          aria-label={`Nome do código FUN ${c.fun} INF ${c.inf}`}
                          className="h-8 w-full sm:w-[220px]"
                        />
                        <Button size="sm" className="h-8" onClick={() => void salvarCodigo(c)}>
                          <Plus className="mr-1 h-3.5 w-3.5" />Salvar
                        </Button>
                      </div>
                    );
                  })}
                </Painel>
              )}
            </div>
          )}

          <div className="sm:flex-1 sm:min-h-64">
            <BaseTable
              data={eventos.slice((atual - 1) * limite, atual * limite)}
              columns={colunas}
              pagination={{ page: atual, limit: limite, total: eventos.length, totalPages: totalPaginas }}
              loading={loading}
              onPageChange={(page) => setFiltros((f) => ({ ...f, page }))}
              onLimitChange={(n) => setFiltros((f) => ({ ...f, limit: n, page: 1 }))}
              error={erro && eventos.length === 0 ? erro : undefined}
              onRetry={() => void carregar()}
              emptyMessage={device.trim() ? `Nenhum evento do relé "${device.trim()}"` : 'Nenhum evento ainda'}
              emptyDescription={
                device.trim()
                  ? 'Confira o nome do relé ou limpe a busca.'
                  : 'Assim que um relé atuar, o evento aparece aqui.'
              }
              emptyAction={device.trim() ? (
                <Button variant="outline" size="sm" onClick={() => setDevice('')}>Limpar busca</Button>
              ) : undefined}
              emptyIcon={<Zap className="h-8 w-8 text-muted-foreground/50" />}
            />
          </div>
        </div>
      </Layout.Main>
    </Layout>
  );
}

export default ReleEventosPage;
