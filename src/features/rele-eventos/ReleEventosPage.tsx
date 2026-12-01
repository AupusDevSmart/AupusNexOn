import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, AlertTriangle, Clock, CheckCircle2, AlertCircle, Plus, Search, Zap } from 'lucide-react';
import { api } from '@/config/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Layout } from '@/components/common/Layout';
import { TitleCard } from '@/components/common/title-card';
import { BaseTable, limiteValido, paginaValida, POR_PAGINA_PADRAO } from '@/core/components/common/base-table/BaseTable';
import type { TableColumn } from '@/core/types/base';
import { useFiltrosNaUrl } from '@/hooks/useEstadoLembrado';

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
          <span title="Relógio do relé não estava setado — hora não confiável">
            <AlertTriangle className="h-3 w-3 text-amber-500 shrink-0" />
          </span>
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
        {e.equipamento_nome && <div className="text-[11px] text-muted-foreground">{e.equipamento_nome}</div>}
      </div>
    ),
  },
  {
    key: 'evento',
    label: 'Evento',
    primaryOnMobile: true,
    render: (e) => (
      <span className="text-xs">
        {e.evento ?? <span className="text-muted-foreground font-mono">FUN={e.fun} INF={e.inf} <span className="text-amber-600">(sem tradução)</span></span>}
      </span>
    ),
  },
  {
    key: 'estado',
    label: 'Estado',
    className: 'w-[70px]',
    render: (e) =>
      e.estado ? (
        <span className={`text-[11px] px-1.5 py-0.5 rounded ${e.estado === 'on' ? 'bg-red-500/15 text-red-600' : 'bg-muted text-muted-foreground'}`}>
          {e.estado.toUpperCase()}
        </span>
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
  const [status, setStatus] = useState<{ tipo: 'ok' | 'erro'; msg: string } | null>(null);
  const [nomeando, setNomeando] = useState<Record<string, string>>({});
  const [auto, setAuto] = useState(true);

  const carregar = useCallback(async () => {
    try {
      const [e, d] = await Promise.all([
        api.get(`/rele-eventos?limit=200${device.trim() ? `&device=${encodeURIComponent(device.trim())}` : ''}`),
        api.get('/rele-eventos/codigos/desconhecidos'),
      ]);
      setEventos(unwrap(e) ?? []);
      setDesconhecidos(unwrap(d) ?? []);
    } catch (err: any) {
      setStatus({ tipo: 'erro', msg: err?.response?.data?.message || 'Falha ao carregar eventos' });
    } finally { setLoading(false); }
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
    if (!nome) { setStatus({ tipo: 'erro', msg: 'Dê um nome ao evento' }); return; }
    try {
      const r = await api.post('/rele-eventos/codigos', { protocolo: c.protocolo, fun: c.fun, inf: c.inf, evento: nome });
      const n = unwrap(r)?.reprocessados ?? 0;
      setStatus({ tipo: 'ok', msg: `"${nome}" salvo — ${n} evento(s) do histórico reprocessado(s).` });
      setNomeando((p) => ({ ...p, [key]: '' }));
      await carregar();
    } catch (err: any) {
      setStatus({ tipo: 'erro', msg: err?.response?.data?.message || 'Falha ao salvar código' });
    }
  };

  // Paginação no cliente sobre os 200 eventos mais recentes que a API devolve.
  const limite = limiteValido(filtros.limit, FILTROS_INICIAIS.limit);
  const pagina = paginaValida(filtros.page);
  const totalPaginas = Math.max(1, Math.ceil(eventos.length / limite));
  // Enquanto carrega, mantém a página pedida (a lista ainda está vazia).
  const atual = loading && eventos.length === 0 ? pagina : Math.min(pagina, totalPaginas);

  return (
    <Layout>
      <Layout.Main>
        {/* Desktop: a tela ocupa a altura e só a tabela rola (NEXON-158). */}
        <div className="flex flex-col w-full sm:h-full">
          <TitleCard
            title="Alarmes e Eventos"
            description="Hora carimbada pelo próprio relé (ms). Ordenado pela hora da fonte, não a de chegada."
          />

          <div className="flex flex-col lg:flex-row gap-3 mb-6 lg:items-start">
            <div className="relative flex-1 lg:max-w-sm">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input value={device} onChange={(e) => setDevice(e.target.value)} placeholder="Filtrar por relé…" className="pl-9" />
            </div>
            <div className="flex flex-row gap-2 w-full lg:w-auto lg:ml-auto">
              <button
                className={`${auto ? 'btn-minimal-primary' : 'btn-minimal-outline'} flex-1 lg:flex-none whitespace-nowrap`}
                onClick={() => setAuto((a) => !a)}
              >
                {auto ? 'Auto 10s' : 'Auto off'}
              </button>
              <button className="btn-minimal-outline flex-1 lg:flex-none whitespace-nowrap" onClick={() => void carregar()}>
                <RefreshCw className="h-4 w-4 mr-2" />Atualizar
              </button>
            </div>
          </div>

          {status && (
            <div className={`mb-4 flex items-start gap-2 rounded-md border p-2 text-sm ${status.tipo === 'ok' ? 'border-emerald-500/40 text-emerald-600 dark:text-emerald-400' : 'border-red-500/40 text-red-600 dark:text-red-400'}`}>
              {status.tipo === 'ok' ? <CheckCircle2 className="h-4 w-4 mt-0.5" /> : <AlertCircle className="h-4 w-4 mt-0.5" />}<span>{status.msg}</span>
            </div>
          )}

          {/* Fila de curadoria: códigos vistos em campo sem tradução. No desktop
              tem altura máxima para não empurrar a tabela para fora da tela. */}
          {desconhecidos.length > 0 && (
            <div className="mb-4 rounded-md border border-amber-500/40 bg-card p-3 space-y-2 sm:max-h-48 sm:overflow-y-auto sm:shrink-0">
              <p className="text-xs text-amber-600 dark:text-amber-500 flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5" />
                <span><b>{desconhecidos.length} código(s) sem tradução.</b> Nomeie e o histórico é reprocessado — nada se perde.</span>
              </p>
              {desconhecidos.map((c) => {
                const key = `${c.protocolo}/${c.fun}/${c.inf}`;
                return (
                  <div key={key} className="flex items-center gap-2 flex-wrap text-xs">
                    <span className="font-mono">FUN={c.fun} INF={c.inf}</span>
                    <span className="text-muted-foreground">({c.ocorrencias}×)</span>
                    <Input
                      value={nomeando[key] ?? ''}
                      onChange={(e) => setNomeando((p) => ({ ...p, [key]: e.target.value }))}
                      onKeyDown={(e) => e.key === 'Enter' && void salvarCodigo(c)}
                      placeholder="ex: Trip 51 Fase A" className="h-7 w-full sm:w-[200px]"
                    />
                    <Button size="sm" className="h-7" onClick={() => void salvarCodigo(c)}>
                      <Plus className="h-3.5 w-3.5 mr-1" />Nomear
                    </Button>
                  </div>
                );
              })}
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
              emptyMessage={
                device.trim()
                  ? `Nenhum evento do relé "${device.trim()}".`
                  : 'Nenhum evento ainda. A TON drena o buffer do relé e publica aqui assim que houver trip/pickup.'
              }
              emptyIcon={<Zap className="h-8 w-8 text-muted-foreground/50" />}
            />
          </div>
        </div>
      </Layout.Main>
    </Layout>
  );
}

export default ReleEventosPage;
