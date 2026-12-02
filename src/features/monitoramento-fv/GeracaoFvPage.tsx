import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Download, Upload, Save, Trash2, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/config/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { BotaoAtualizar, Painel, StatusBadge, type Tom } from '@/core/components/common/padrao';
import { CampoForm, msgErro, useConfirmar } from './envio-compartilhado';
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

/** De onde veio o número do dia. Manual vence o sync, por isso ganha o tom de sucesso. */
const ORIGEM: Record<string, { tom: Tom; rotulo: string }> = {
  manual: { tom: 'sucesso', rotulo: 'Manual' },
  bdo: { tom: 'info', rotulo: 'BDO' },
  ton: { tom: 'info', rotulo: 'TON' },
  nuvem: { tom: 'neutro', rotulo: 'Nuvem' },
};
const origem = (o: string) => ORIGEM[o] ?? { tom: 'neutro' as Tom, rotulo: o };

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
  const [erro, setErro] = useState<string | null>(null);
  const [confirmar, dialogo] = useConfirmar();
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
    if (predicao != null && (predicao < 0 || predicao == null)) { toast.error(`Meta inválida em ${u.nome}`); return; }
    setSalvandoMeta(u.unidade_id);
    try {
      await api.put('/monitoramento-fv/geracao/unidades/meta', { unidadeId: u.unidade_id, predicao });
      setUnidades((us) => us.map((x) => (x.unidade_id === u.unidade_id ? { ...x, predicao } : x)));
      setMetaEdits((s) => { const n = { ...s }; delete n[u.unidade_id]; return n; });
      toast.success(`Meta de ${u.nome}: ${predicao ?? '—'} kWh por dia`);
    } catch (err: any) {
      toast.error(msgErro(err, 'Não foi possível salvar a meta'));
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
    setErro(null);
    try {
      const params = new URLSearchParams({ de, ate });
      if (filtroUnidade !== 'todas') params.set('unidadeId', filtroUnidade);
      const r = await api.get(`/monitoramento-fv/geracao?${params.toString()}`);
      setLinhas((r?.data?.data ?? r?.data ?? []) as Linha[]);
      setEdits({});
    } catch (e: any) {
      setErro(msgErro(e, 'Não foi possível carregar a geração do período.'));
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
    if (real == null || real < 0) { toast.error(`Realizado inválido em ${l.nome}`); return; }
    try {
      await api.put('/monitoramento-fv/geracao', {
        unidadeId: l.unidade_id, data: l.data, kwhRealizado: real, kwhPrevisto: prev,
      });
      toast.success(`${l.nome} em ${l.data} salvo como manual`);
      await carregar();
    } catch (err: any) {
      toast.error(msgErro(err, 'Não foi possível salvar'));
    }
  };

  const removerManual = async (l: Linha) => {
    const ok = await confirmar({
      titulo: 'Desfazer a correção manual?',
      descricao: `${l.nome} em ${l.data} volta a ser preenchida pela nuvem.`,
      confirmar: 'Desfazer correção',
      perigo: true,
    });
    if (!ok) return;
    try {
      await api.delete(`/monitoramento-fv/geracao?unidadeId=${encodeURIComponent(l.unidade_id)}&data=${l.data}`);
      toast.success(`Correção de ${l.nome} desfeita`);
      await carregar();
    } catch (err: any) {
      toast.error(msgErro(err, 'Não foi possível desfazer'));
    }
  };

  const salvarNovo = async () => {
    const real = parseNum(novo.real);
    if (!novo.unidadeId) { toast.error('Escolha a usina'); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(novo.data)) { toast.error('Data inválida'); return; }
    if (real == null || real < 0) { toast.error('Realizado inválido'); return; }
    try {
      await api.put('/monitoramento-fv/geracao', {
        unidadeId: novo.unidadeId, data: novo.data, kwhRealizado: real, kwhPrevisto: parseNum(novo.prev),
      });
      toast.success('Dia lançado');
      setNovo({ unidadeId: '', data: hoje(), real: '', prev: '' });
      await carregar();
    } catch (err: any) {
      toast.error(msgErro(err, 'Não foi possível lançar'));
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
    const txt = await file.text();
    const linhasTxt = txt.replace(/\r/g, '').split('\n').filter((l) => l.trim());
    if (linhasTxt.length < 2) { toast.error('Arquivo vazio ou só com o cabeçalho'); return; }
    const delim = (linhasTxt[0].match(/;/g)?.length ?? 0) >= (linhasTxt[0].match(/,/g)?.length ?? 0) ? ';' : ',';
    const cols = linhasTxt[0].split(delim).map((c) => c.trim().toLowerCase());
    const iNome = cols.findIndex((c) => c.includes('nome') || c.includes('usina'));
    const iData = cols.findIndex((c) => c === 'data' || c.includes('data'));
    const iReal = cols.findIndex((c) => c.includes('realizado') || c.includes('geracao') || c.includes('kwh_real'));
    const iPrev = cols.findIndex((c) => c.includes('previsto') || c.includes('meta'));
    if (iNome < 0 || iData < 0 || iReal < 0) {
      toast.error('Cabeçalho incompleto', { description: 'Precisa ter nome, data e kwh_realizado (kwh_previsto é opcional).' });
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

    if (payload.length === 0) { toast.error('Nenhuma linha válida', { description: 'Confira nome, data e realizado.' }); return; }
    try {
      const r = await api.post('/monitoramento-fv/geracao/importar', { linhas: payload });
      const res = r?.data?.data ?? r?.data;
      const nErr = res?.erros?.length ?? 0;
      const titulo = `${res?.aplicadas ?? 0} linha(s) importada(s)`;
      if (nErr > 0) {
        toast.warning(`${titulo}, ${nErr} com erro`, {
          description: `${res.erros.slice(0, 3).map((e: any) => `Linha ${e.linha}: ${e.erro}`).join(' · ')}${nErr > 3 ? '…' : ''}`,
          duration: 10_000,
        });
      } else {
        toast.success(titulo);
      }
      await carregar();
    } catch (err: any) {
      toast.error(msgErro(err, 'Não foi possível importar'));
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
          <div key={k} className={cn('grid grid-cols-2 items-center gap-x-3 gap-y-2 px-3 py-2 sm:px-4 sm:pl-14', GRADE, l.origem === 'manual' && 'bg-muted/40')}>
            <span className="col-span-2 sm:col-span-1 truncate text-sm font-medium">{l.nome}</span>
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
            <span><StatusBadge tom={origem(l.origem).tom}>{origem(l.origem).rotulo}</StatusBadge></span>
            <div className="flex justify-end whitespace-nowrap">
              <ComDica dica="Salvar como manual">
                <Button aria-label="Salvar como manual" size="sm" variant="ghost" onClick={() => salvarLinha(l)}><Save className="h-4 w-4" /></Button>
              </ComDica>
              {l.origem === 'manual' && (
                <ComDica dica="Desfazer correção manual">
                  <Button aria-label="Desfazer correção manual" size="sm" variant="ghost" onClick={() => removerManual(l)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
                </ComDica>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );

  const semMeta = unidades.filter((u) => u.predicao == null || u.predicao === 0).length;
  const filtroMexido = filtroUnidade !== 'todas' || de !== diasAtras(30) || ate !== hoje();
  const limparFiltros = () => setFiltros((f) => ({ ...filtrosIniciais(), ajusteLimit: f.ajusteLimit }));

  return (
    // Desktop: a aba ocupa a altura e só a tabela rola (NEXON-158).
    <div className="space-y-6 sm:flex sm:h-full sm:flex-col sm:space-y-0 sm:gap-6">
      {dialogo}
      <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) importarArquivo(f); e.currentTarget.value = ''; }} />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Painel
          titulo="Lançar dia à mão"
          descricao="O que é lançado ou corrigido aqui vale mais que a nuvem: o sync não sobrescreve."
          acoes={
            <>
              <Button variant="outline" size="sm" onClick={baixarTemplate}><Download className="mr-2 h-4 w-4" />Modelo CSV</Button>
              <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()}><Upload className="mr-2 h-4 w-4" />Importar CSV</Button>
            </>
          }
        >
          <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2">
            <CampoForm rotulo="Usina" className="sm:col-span-2">
              <Select value={novo.unidadeId} onValueChange={(v) => setNovo((s) => ({ ...s, unidadeId: v }))}>
                <SelectTrigger><SelectValue placeholder="Selecionar usina" /></SelectTrigger>
                <SelectContent>
                  {unidades.map((u) => <SelectItem key={u.unidade_id} value={u.unidade_id}>{u.nome}</SelectItem>)}
                </SelectContent>
              </Select>
            </CampoForm>
            <CampoForm rotulo="Dia"><Input type="date" value={novo.data} onChange={(e) => setNovo((s) => ({ ...s, data: e.target.value }))} /></CampoForm>
            <CampoForm rotulo="Realizado (kWh)"><Input inputMode="decimal" value={novo.real} onChange={(e) => setNovo((s) => ({ ...s, real: e.target.value }))} placeholder="0" /></CampoForm>
            <CampoForm rotulo="Meta (kWh)"><Input inputMode="decimal" value={novo.prev} onChange={(e) => setNovo((s) => ({ ...s, prev: e.target.value }))} placeholder="Opcional" /></CampoForm>
            <Button onClick={salvarNovo}><Plus className="mr-2 h-4 w-4" />Lançar</Button>
          </div>
        </Painel>

        {/* Metas das usinas (cadastro): meta fixa kWh/dia por usina, a base do "% da meta". */}
        <Painel
          titulo="Metas das usinas"
          descricao="Meta fixa em kWh por dia, do cadastro. Vale para todas, inclusive as lançadas à mão."
          acoes={
            <Button variant="ghost" size="sm" onClick={() => setMetasAbertas((v) => !v)} aria-expanded={metasAbertas}>
              {metasAbertas ? 'Esconder' : 'Editar metas'}
              <ChevronDown className={cn('ml-1 h-4 w-4 transition-transform', metasAbertas && 'rotate-180')} />
            </Button>
          }
        >
          {!metasAbertas ? (
            <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <span>{unidades.length} usina{unidades.length === 1 ? '' : 's'}</span>
              {semMeta > 0
                ? <StatusBadge tom="aviso">{semMeta} sem meta</StatusBadge>
                : unidades.length > 0 && <StatusBadge tom="sucesso">Todas com meta</StatusBadge>}
            </div>
          ) : null}
          <Expandir aberto={metasAbertas}>
            <div className="grid max-h-80 grid-cols-1 gap-x-6 gap-y-1 overflow-y-auto sm:grid-cols-2">
              {unidades.map((u) => {
                const edit = metaEdits[u.unidade_id];
                const val = edit != null ? edit : (u.predicao != null ? String(u.predicao) : '');
                const dirty = edit != null && edit !== (u.predicao != null ? String(u.predicao) : '');
                return (
                  <div key={u.unidade_id} className="flex items-center gap-2 py-1">
                    <span className="min-w-0 flex-1 truncate text-sm">{u.nome}</span>
                    {(u.predicao == null || u.predicao === 0) && <StatusBadge tom="aviso">Sem meta</StatusBadge>}
                    <Input inputMode="decimal" value={val} placeholder="kWh/dia" className="h-8 w-24 text-right" aria-label={`Meta de ${u.nome} em kWh por dia`}
                      onChange={(e) => setMetaEdits((s) => ({ ...s, [u.unidade_id]: e.target.value }))}
                      onKeyDown={(e) => e.key === 'Enter' && salvarMeta(u)} />
                    <ComDica dica="Salvar meta" desabilitado={salvandoMeta === u.unidade_id}>
                      <Button aria-label="Salvar meta" size="icon" variant={dirty ? 'default' : 'outline'} className="h-8 w-8 shrink-0"
                        disabled={salvandoMeta === u.unidade_id} onClick={() => salvarMeta(u)}>
                        <Save className="h-3.5 w-3.5" />
                      </Button>
                    </ComDica>
                  </div>
                );
              })}
            </div>
          </Expandir>
        </Painel>
      </div>

      {/* Filtros + tabela de dias. Desktop: só a tabela rola, com a paginação sempre à vista (NEXON-158). */}
      <section className="sm:flex sm:min-h-64 sm:flex-1 sm:flex-col">
        <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-end">
          <CampoForm rotulo="Usina" className="lg:w-72">
            <Select value={filtroUnidade} onValueChange={(v) => mudarFiltro({ ajusteUsina: v })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="todas">Todas as usinas</SelectItem>
                {unidades.map((u) => <SelectItem key={u.unidade_id} value={u.unidade_id}>{u.nome}</SelectItem>)}
              </SelectContent>
            </Select>
          </CampoForm>
          <div className="grid grid-cols-2 gap-3 lg:flex">
            <CampoForm rotulo="De"><Input type="date" value={de} onChange={(e) => mudarFiltro({ ajusteDe: e.target.value })} /></CampoForm>
            <CampoForm rotulo="Até"><Input type="date" value={ate} onChange={(e) => mudarFiltro({ ajusteAte: e.target.value })} /></CampoForm>
          </div>
          <div className="flex items-center gap-2">
            <BotaoAtualizar onClick={carregar} carregando={loading} />
            {filtroMexido && <Button variant="ghost" onClick={limparFiltros}>Limpar filtros</Button>}
          </div>
        </div>
        <div className="sm:min-h-0 sm:flex-1">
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
            error={erro}
            onRetry={carregar}
            emptyMessage="Nenhum dia com geração no período"
            emptyDescription={filtroMexido ? 'Troque a usina ou o período.' : 'Lance um dia à mão acima ou importe um CSV.'}
            emptyAction={filtroMexido ? <Button variant="outline" size="sm" onClick={limparFiltros}>Limpar filtros</Button> : undefined}
          />
        </div>
      </section>
    </div>
  );
}

export default GeracaoFvPage;
