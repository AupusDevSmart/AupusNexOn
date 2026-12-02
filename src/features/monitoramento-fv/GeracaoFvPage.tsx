import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Upload, Save, Trash2, Plus, RefreshCw, AlertCircle, CheckCircle2 } from 'lucide-react';
import { api } from '@/config/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { Expandir } from '@/components/ui/expandir';
import { cn } from '@/lib/utils';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { BaseTable, limiteValido, paginaValida, POR_PAGINA_PADRAO } from '@/core/components/common/base-table/BaseTable';
import type { TableColumn } from '@/core/types/base';
import { useFiltrosNaUrl } from '@/hooks/useEstadoLembrado';
import { ComDica } from '@/components/ui/com-dica';

interface Unidade { unidade_id: string; nome: string; provedor: string | null; predicao: number | null }
interface Linha { unidade_id: string; nome: string; data: string; kwh_realizado: number; kwh_previsto: number; origem: string }
/** Um dia da lista: a linha da tabela, que abre para as usinas daquele dia. */
interface Dia { id: string; rows: Linha[]; totalReal: number; manuais: number }

const hoje = () => new Date().toISOString().slice(0, 10);
const diasAtras = (n: number) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
const fmt = (n: number) => (Number.isFinite(n) ? n.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) : '—');

// número tolerante: aceita "1.234,56" (BR) e "1234.56"
function parseNum(v: any): number | null {
  if (v == null || v === '') return null;
  let s = String(v).trim();
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.'); // BR: ponto=milhar, vírgula=decimal
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const badgeOrigem: Record<string, string> = {
  manual: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
  bdo: 'bg-violet-500/15 text-violet-600 dark:text-violet-400',
  ton: 'bg-sky-500/15 text-sky-600 dark:text-sky-400',
  nuvem: 'bg-muted text-muted-foreground',
};

/**
 * Filtros, dia aberto, página e itens por página na URL com prefixo da aba
 * (`?ajusteUsina=&ajusteDe=&ajusteAte=&ajusteDia=&ajustePage=&ajusteLimit=`), NEXON-158.
 * O período e o dia aberto não ficam lembrados: voltar outro dia abre os últimos 30 dias.
 */
const filtrosIniciais = () => ({
  ajusteUsina: 'todas', ajusteDe: diasAtras(30), ajusteAte: hoje(), ajusteDia: '', ajustePage: 1, ajusteLimit: POR_PAGINA_PADRAO,
});

export function GeracaoFvPage() {
  const [unidades, setUnidades] = useState<Unidade[]>([]);
  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [filtros, setFiltros] = useFiltrosNaUrl('monitoramento-fv:ajuste', filtrosIniciais(), {
    naoLembrar: ['ajusteDe', 'ajusteAte', 'ajusteDia'],
  });
  const filtroUnidade = filtros.ajusteUsina || 'todas';
  const de = filtros.ajusteDe;
  const ate = filtros.ajusteAte;
  const limite = limiteValido(filtros.ajusteLimit, POR_PAGINA_PADRAO);
  const pagina = paginaValida(filtros.ajustePage);
  // Trocar filtro volta para a primeira página.
  const mudarFiltro = (patch: Partial<ReturnType<typeof filtrosIniciais>>) =>
    setFiltros((f) => ({ ...f, ...patch, ajustePage: 1 }));
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<{ tipo: 'ok' | 'erro'; msg: string } | null>(null);
  // Edições por linha (chave unidade|data): sobrevivem à troca de página e ao abrir/fechar dia.
  const [edits, setEdits] = useState<Record<string, { real: string; prev: string }>>({});
  const toggleDia = (d: Dia) => setFiltros((f) => ({ ...f, ajusteDia: f.ajusteDia === d.id ? '' : d.id }));
  const fileRef = useRef<HTMLInputElement>(null);

  // novo lançamento
  const [novo, setNovo] = useState({ unidadeId: '', data: hoje(), real: '', prev: '' });
  const [metasAbertas, setMetasAbertas] = useState(false);
  const [metaEdits, setMetaEdits] = useState<Record<string, string>>({});
  const [salvandoMeta, setSalvandoMeta] = useState<string | null>(null);

  // Meta (kWh/dia) da usina = cadastro (unidades.predicao_diaria_kwh). Fonte unica: o cron e
  // as telas leem daqui. Vale para toda usina, inclusive as manuais sem config de sync.
  const salvarMeta = async (u: Unidade) => {
    const raw = metaEdits[u.unidade_id];
    const predicao = raw != null && raw.trim() !== '' ? parseNum(raw) : null;
    if (predicao != null && (predicao < 0 || predicao == null)) { setStatus({ tipo: 'erro', msg: `Meta inválida em ${u.nome}` }); return; }
    setSalvandoMeta(u.unidade_id);
    try {
      await api.put('/monitoramento-fv/geracao/unidades/meta', { unidadeId: u.unidade_id, predicao });
      setUnidades((us) => us.map((x) => (x.unidade_id === u.unidade_id ? { ...x, predicao } : x)));
      setMetaEdits((s) => { const n = { ...s }; delete n[u.unidade_id]; return n; });
      setStatus({ tipo: 'ok', msg: `Meta de ${u.nome} salva: ${predicao ?? '—'} kWh/dia.` });
    } catch (err: any) {
      setStatus({ tipo: 'erro', msg: err?.response?.data?.message || 'Falha ao salvar meta' });
    } finally { setSalvandoMeta(null); }
  };

  const carregarUnidades = useCallback(async () => {
    try {
      const r = await api.get('/monitoramento-fv/geracao/unidades');
      setUnidades((r?.data?.data ?? r?.data ?? []) as Unidade[]);
    } catch { /* 403/erro tratado no gate */ }
  }, []);

  const carregar = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ de, ate });
      if (filtroUnidade !== 'todas') params.set('unidadeId', filtroUnidade);
      const r = await api.get(`/monitoramento-fv/geracao?${params.toString()}`);
      setLinhas((r?.data?.data ?? r?.data ?? []) as Linha[]);
      setEdits({});
    } catch (e: any) {
      setStatus({ tipo: 'erro', msg: e?.response?.data?.message || 'Falha ao carregar' });
    } finally {
      setLoading(false);
    }
  }, [de, ate, filtroUnidade]);

  useEffect(() => { carregarUnidades(); }, [carregarUnidades]);
  useEffect(() => { carregar(); }, [carregar]);

  const chave = (l: Linha) => `${l.unidade_id}|${l.data}`;

  const salvarLinha = async (l: Linha) => {
    const e = edits[chave(l)];
    const real = e ? parseNum(e.real) : l.kwh_realizado;
    const prev = e ? parseNum(e.prev) : l.kwh_previsto;
    if (real == null || real < 0) { setStatus({ tipo: 'erro', msg: `Realizado inválido em ${l.nome}` }); return; }
    try {
      await api.put('/monitoramento-fv/geracao', {
        unidadeId: l.unidade_id, data: l.data, kwhRealizado: real, kwhPrevisto: prev,
      });
      setStatus({ tipo: 'ok', msg: `${l.nome} (${l.data}) salvo como manual.` });
      await carregar();
    } catch (err: any) {
      setStatus({ tipo: 'erro', msg: err?.response?.data?.message || 'Falha ao salvar' });
    }
  };

  const removerManual = async (l: Linha) => {
    if (!confirm(`Remover a correção manual de ${l.nome} em ${l.data}? Volta a ser preenchida pela nuvem.`)) return;
    try {
      await api.delete(`/monitoramento-fv/geracao?unidadeId=${encodeURIComponent(l.unidade_id)}&data=${l.data}`);
      setStatus({ tipo: 'ok', msg: `Correção de ${l.nome} removida.` });
      await carregar();
    } catch (err: any) {
      setStatus({ tipo: 'erro', msg: err?.response?.data?.message || 'Falha ao remover' });
    }
  };

  const salvarNovo = async () => {
    const real = parseNum(novo.real);
    if (!novo.unidadeId) { setStatus({ tipo: 'erro', msg: 'Selecione a usina' }); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(novo.data)) { setStatus({ tipo: 'erro', msg: 'Data inválida' }); return; }
    if (real == null || real < 0) { setStatus({ tipo: 'erro', msg: 'Realizado inválido' }); return; }
    try {
      await api.put('/monitoramento-fv/geracao', {
        unidadeId: novo.unidadeId, data: novo.data, kwhRealizado: real, kwhPrevisto: parseNum(novo.prev),
      });
      setStatus({ tipo: 'ok', msg: 'Lançamento manual salvo.' });
      setNovo({ unidadeId: '', data: hoje(), real: '', prev: '' });
      await carregar();
    } catch (err: any) {
      setStatus({ tipo: 'erro', msg: err?.response?.data?.message || 'Falha ao salvar' });
    }
  };

  // ---- CSV (Excel abre/salva nativo) ----
  const baixarTemplate = () => {
    const head = 'nome;data;kwh_realizado;kwh_previsto';
    const linhasT = unidades.map((u) => `${u.nome};${hoje()};;`);
    const csv = [head, ...linhasT].join('\r\n');
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `geracao-fv-modelo-${hoje()}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const importarArquivo = async (file: File) => {
    setStatus(null);
    const txt = await file.text();
    const linhasTxt = txt.replace(/\r/g, '').split('\n').filter((l) => l.trim());
    if (linhasTxt.length < 2) { setStatus({ tipo: 'erro', msg: 'Arquivo vazio ou só cabeçalho' }); return; }
    const delim = (linhasTxt[0].match(/;/g)?.length ?? 0) >= (linhasTxt[0].match(/,/g)?.length ?? 0) ? ';' : ',';
    const cols = linhasTxt[0].split(delim).map((c) => c.trim().toLowerCase());
    const iNome = cols.findIndex((c) => c.includes('nome') || c.includes('usina'));
    const iData = cols.findIndex((c) => c === 'data' || c.includes('data'));
    const iReal = cols.findIndex((c) => c.includes('realizado') || c.includes('geracao') || c.includes('kwh_real'));
    const iPrev = cols.findIndex((c) => c.includes('previsto') || c.includes('meta'));
    if (iNome < 0 || iData < 0 || iReal < 0) {
      setStatus({ tipo: 'erro', msg: 'Cabeçalho precisa ter: nome, data, kwh_realizado (e opcional kwh_previsto)' });
      return;
    }
    const payload = linhasTxt.slice(1).map((ln) => {
      const c = ln.split(delim);
      const real = parseNum(c[iReal]);
      return {
        nome: (c[iNome] || '').trim(),
        data: (c[iData] || '').trim(),
        kwhRealizado: real ?? 0,
        kwhPrevisto: iPrev >= 0 ? parseNum(c[iPrev]) : null,
        _real: real,
      };
    }).filter((r) => r.nome && r.data && r._real != null).map(({ _real, ...r }) => r);

    if (payload.length === 0) { setStatus({ tipo: 'erro', msg: 'Nenhuma linha válida (verifique nome/data/realizado)' }); return; }
    try {
      const r = await api.post('/monitoramento-fv/geracao/importar', { linhas: payload });
      const res = r?.data?.data ?? r?.data;
      const nErr = res?.erros?.length ?? 0;
      setStatus({
        tipo: nErr > 0 ? 'erro' : 'ok',
        msg: `Importadas ${res?.aplicadas ?? 0} linha(s).${nErr ? ` ${nErr} com erro: ${res.erros.slice(0, 3).map((e: any) => `L${e.linha}: ${e.erro}`).join(' | ')}${nErr > 3 ? '…' : ''}` : ''}`,
      });
      await carregar();
    } catch (err: any) {
      setStatus({ tipo: 'erro', msg: err?.response?.data?.message || 'Falha na importação' });
    }
  };

  // Agrupa por dia (backend já vem em ordem decrescente de data); a página é de dias.
  const dias = useMemo(() => {
    const lista: Dia[] = [];
    const idx = new Map<string, number>();
    for (const l of linhas) {
      if (!idx.has(l.data)) { idx.set(l.data, lista.length); lista.push({ id: l.data, rows: [], totalReal: 0, manuais: 0 }); }
      const g = lista[idx.get(l.data)!];
      g.rows.push(l);
      g.totalReal += Number(l.kwh_realizado) || 0;
      if (l.origem === 'manual') g.manuais += 1;
    }
    return lista;
  }, [linhas]);
  const totalPages = Math.max(1, Math.ceil(dias.length / limite));
  // Enquanto carrega, mantém a página pedida (a lista ainda está vazia).
  const atual = loading && linhas.length === 0 ? pagina : Math.min(pagina, totalPages);

  const colunas: TableColumn<Dia>[] = [
    { key: 'data', label: 'Dia', primaryOnMobile: true, render: (g) => <span className="font-medium tabular-nums">{g.id}</span> },
    { key: 'usinas', label: 'Usinas', className: 'text-right', render: (g) => <span className="tabular-nums">{g.rows.length}</span> },
    {
      key: 'realizado',
      label: 'Realizado (kWh)',
      className: 'text-right',
      render: (g) => <span className="tabular-nums">{g.totalReal.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}</span>,
    },
    {
      key: 'manuais',
      label: 'Manuais',
      className: 'text-right',
      render: (g) => <span className="tabular-nums text-muted-foreground">{g.manuais || '—'}</span>,
    },
  ];

  // Usinas do dia, com Realizado e Meta editáveis direto na linha.
  const GRADE = 'sm:grid-cols-[minmax(0,1fr)_8rem_8rem_6rem_6rem]';
  const renderDia = (g: Dia) => (
    <div className="divide-y">
      <div className={cn('hidden sm:grid gap-3 px-4 py-2 sm:pl-14 text-xs text-muted-foreground', GRADE)}>
        <span>Usina</span><span className="text-right">Realizado (kWh)</span><span className="text-right">Meta (kWh)</span>
        <span>Origem</span><span className="text-right">Ações</span>
      </div>
      {g.rows.map((l) => {
        const k = chave(l);
        const e = edits[k];
        return (
          <div key={k} className={cn('grid grid-cols-2 items-center gap-x-3 gap-y-2 px-3 py-2 sm:px-4 sm:pl-14', GRADE, l.origem === 'manual' && 'bg-emerald-500/5')}>
            <span className="col-span-2 sm:col-span-1 truncate text-sm font-medium" title={l.nome}>{l.nome}</span>
            <label className="flex flex-col gap-1 sm:block">
              <span className="text-xs text-muted-foreground sm:hidden">Realizado (kWh)</span>
              <Input className="h-8 w-full sm:w-28 sm:ml-auto text-right" inputMode="decimal"
                value={e ? e.real : String(l.kwh_realizado)}
                onChange={(ev) => setEdits((s) => ({ ...s, [k]: { real: ev.target.value, prev: (s[k]?.prev ?? String(l.kwh_previsto)) } }))} />
            </label>
            <label className="flex flex-col gap-1 sm:block">
              <span className="text-xs text-muted-foreground sm:hidden">Meta (kWh)</span>
              <Input className="h-8 w-full sm:w-28 sm:ml-auto text-right" inputMode="decimal"
                value={e ? e.prev : String(l.kwh_previsto)}
                onChange={(ev) => setEdits((s) => ({ ...s, [k]: { prev: ev.target.value, real: (s[k]?.real ?? String(l.kwh_realizado)) } }))} />
            </label>
            <span><span className={`text-xs px-2 py-0.5 rounded ${badgeOrigem[l.origem] ?? badgeOrigem.nuvem}`}>{l.origem}</span></span>
            <div className="flex justify-end whitespace-nowrap">
              <ComDica dica="Salvar como manual">
                <Button aria-label="Salvar como manual" size="sm" variant="ghost" onClick={() => salvarLinha(l)}><Save className="h-4 w-4" /></Button>
              </ComDica>
              {l.origem === 'manual' && (
                <ComDica dica="Remover correção manual">
                  <Button aria-label="Remover correção manual" size="sm" variant="ghost" onClick={() => removerManual(l)}><Trash2 className="h-4 w-4 text-red-500" /></Button>
                </ComDica>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );

  return (
    // Desktop: a aba ocupa a altura e só a tabela rola (NEXON-158).
    <div className="space-y-4 sm:flex sm:h-full sm:flex-col sm:space-y-0 sm:gap-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <p className="text-sm text-muted-foreground">Lançamento e correção manual. Valores <b>manuais têm precedência</b> — o sync de nuvem não os sobrescreve.</p>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={baixarTemplate}><Download className="h-4 w-4 mr-1" />Modelo (CSV)</Button>
          <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()}><Upload className="h-4 w-4 mr-1" />Importar</Button>
          <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) importarArquivo(f); e.currentTarget.value = ''; }} />
        </div>
      </div>

      {status && (
        <div className={`flex items-start gap-2 rounded-md border p-3 text-sm ${status.tipo === 'ok' ? 'border-emerald-500/40 text-emerald-600 dark:text-emerald-400' : 'border-red-500/40 text-red-600 dark:text-red-400'}`}>
          {status.tipo === 'ok' ? <CheckCircle2 className="h-4 w-4 mt-0.5" /> : <AlertCircle className="h-4 w-4 mt-0.5" />}
          <span>{status.msg}</span>
        </div>
      )}

      {/* Novo lançamento */}
      <Card><CardContent className="p-4">
        <div className="grid grid-cols-1 md:grid-cols-5 gap-2 items-end">
          <div className="md:col-span-2">
            <label className="text-xs text-muted-foreground">Usina</label>
            <Select value={novo.unidadeId} onValueChange={(v) => setNovo((s) => ({ ...s, unidadeId: v }))}>
              <SelectTrigger><SelectValue placeholder="Selecionar usina…" /></SelectTrigger>
              <SelectContent>
                {unidades.map((u) => <SelectItem key={u.unidade_id} value={u.unidade_id}>{u.nome}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div><label className="text-xs text-muted-foreground">Data</label><Input type="date" value={novo.data} onChange={(e) => setNovo((s) => ({ ...s, data: e.target.value }))} /></div>
          <div><label className="text-xs text-muted-foreground">Realizado (kWh)</label><Input inputMode="decimal" value={novo.real} onChange={(e) => setNovo((s) => ({ ...s, real: e.target.value }))} placeholder="0" /></div>
          <div className="flex gap-2 items-end">
            <div className="flex-1"><label className="text-xs text-muted-foreground">Meta (kWh)</label><Input inputMode="decimal" value={novo.prev} onChange={(e) => setNovo((s) => ({ ...s, prev: e.target.value }))} placeholder="opcional" /></div>
            <Button size="sm" onClick={salvarNovo}><Plus className="h-4 w-4 mr-1" />Lançar</Button>
          </div>
        </div>
      </CardContent></Card>

      {/* Metas das usinas (cadastro) — meta fixa kWh/dia por usina, a fonte do "% da meta" */}
      <Card>
        <CardContent className="p-3 sm:p-4">
          <button type="button" onClick={() => setMetasAbertas((v) => !v)}
            className="flex items-center gap-2 text-sm font-medium">
            <span className={`transition-transform ${metasAbertas ? 'rotate-90' : ''}`}>▸</span>
            Metas das usinas (kWh/dia)
            <span className="text-xs text-muted-foreground font-normal">— meta fixa do cadastro; vale p/ todas, inclusive as manuais</span>
          </button>
          <Expandir aberto={metasAbertas}>
            <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1">
              {unidades.map((u) => {
                const edit = metaEdits[u.unidade_id];
                const val = edit != null ? edit : (u.predicao != null ? String(u.predicao) : '');
                const dirty = edit != null && edit !== (u.predicao != null ? String(u.predicao) : '');
                return (
                  <div key={u.unidade_id} className="flex items-center gap-2 py-0.5">
                    <span className="flex-1 text-sm truncate" title={u.nome}>{u.nome}</span>
                    {(u.predicao == null || u.predicao === 0) && <span className="text-[11px] text-amber-500">sem meta</span>}
                    <Input inputMode="decimal" value={val} placeholder="kWh/dia" className="h-7 w-28 text-right"
                      onChange={(e) => setMetaEdits((s) => ({ ...s, [u.unidade_id]: e.target.value }))}
                      onKeyDown={(e) => e.key === 'Enter' && salvarMeta(u)} />
                    <ComDica dica="Salvar meta" desabilitado={salvandoMeta === u.unidade_id}>
                      <Button aria-label="Salvar meta" size="sm" variant={dirty ? 'default' : 'outline'} className="h-7"
                        disabled={salvandoMeta === u.unidade_id} onClick={() => salvarMeta(u)}>
                        <Save className="h-3.5 w-3.5" />
                      </Button>
                    </ComDica>
                  </div>
                );
              })}
            </div>
          </Expandir>
        </CardContent>
      </Card>

      {/* Filtros */}
      <div className="flex flex-wrap gap-2 items-end">
        <div className="min-w-56">
          <label className="text-xs text-muted-foreground">Usina</label>
          <Select value={filtroUnidade} onValueChange={(v) => mudarFiltro({ ajusteUsina: v })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="todas">Todas</SelectItem>
              {unidades.map((u) => <SelectItem key={u.unidade_id} value={u.unidade_id}>{u.nome}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div><label className="text-xs text-muted-foreground">De</label><Input type="date" value={de} onChange={(e) => mudarFiltro({ ajusteDe: e.target.value })} /></div>
        <div><label className="text-xs text-muted-foreground">Até</label><Input type="date" value={ate} onChange={(e) => mudarFiltro({ ajusteAte: e.target.value })} /></div>
        <Button variant="outline" size="sm" onClick={carregar} disabled={loading}><RefreshCw className={`h-4 w-4 mr-1 ${loading ? 'animate-spin' : ''}`} />Atualizar</Button>
      </div>

      {/* Desktop: só a tabela rola, com a paginação sempre à vista (NEXON-158). */}
      <div className="sm:flex-1 sm:min-h-64">
        <BaseTable
          data={dias.slice((atual - 1) * limite, atual * limite)}
          columns={colunas}
          pagination={{ page: atual, limit: limite, total: dias.length, totalPages }}
          loading={loading && linhas.length === 0}
          onPageChange={(ajustePage) => setFiltros((f) => ({ ...f, ajustePage }))}
          onLimitChange={(ajusteLimit) => setFiltros((f) => ({ ...f, ajusteLimit, ajustePage: 1 }))}
          renderExpandedRow={renderDia}
          expandedRowId={filtros.ajusteDia || null}
          onRowToggle={toggleDia}
          emptyMessage="Nenhum registro no período."
        />
      </div>
    </div>
  );
}

export default GeracaoFvPage;
