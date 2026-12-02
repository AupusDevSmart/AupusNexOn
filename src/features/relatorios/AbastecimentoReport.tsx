import { useEffect, useMemo, useState } from 'react';
import { Fuel } from 'lucide-react';
import { api } from '@/config/api';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { BaseTable, limiteValido, paginaValida, POR_PAGINA_PADRAO } from '@/core/components/common/base-table/BaseTable';
import type { TableColumn } from '@/core/types/base';
import { useFiltrosNaUrl } from '@/hooks/useEstadoLembrado';
import { Button } from '@/components/ui/button';
import { BotaoAtualizar, EstadoVazio, Kpi, KpiFaixa, Painel, StatusBadge } from '@/core/components/common/padrao';
import { BarraRelatorio, Parametro } from './molde';

const unwrap = (r: any) => r?.data?.data ?? r?.data;

/** Campos de uma transação que a tabela mostra. */
interface Abastecimento {
  id: string;
  equipamento_id?: string | number;
  inicio?: string | null;
  created_at?: string;
  fim?: string | null;
  maquina_nome?: string | null;
  uid?: string | null;
  operador_nome?: string | null;
  matricula?: string | null;
  litros?: number | string | null;
  nivel_antes?: number | string | null;
  nivel_depois?: number | string | null;
  fim_motivo?: string;
  status?: string;
  validacao?: string | null;
}

interface Bomba { id: string; nome: string; unidade_id: string; unidade_nome?: string }

const MOTIVOS: Record<string, string> = {
  concluido: 'Concluído', fluxo_parado: 'Fluxo parado', emergencia: 'Emergência', timeout: 'Tempo máximo',
  limite: 'Limite de litros', nivel_baixo: 'Nível baixo', manual: 'Manual', contator_colado: 'Contator colado',
  contator_caiu: 'Contator caiu', queda_energia: 'Queda de energia', rejeitado: 'Rejeitado',
};
const motivo = (m?: string) => (m ? (MOTIVOS[m] ?? m) : '—');

/**
 * Unidade, página e itens por página na URL e lembrados (NEXON-158). Prefixo `ab`
 * porque a tela de relatórios divide o endereço com as outras abas.
 */
const FILTROS_INICIAIS = { abunidade: '', abpagina: 1, ablimite: POR_PAGINA_PADRAO };
/** Acima disto a lista de transações ganha altura fixa no desktop e rola por dentro. */
const LINHAS_SEM_ROLAGEM = 12;

/**
 * Relatório de abastecimento POR UNIDADE — todas as bombas da unidade.
 * Agrega litros por MÁQUINA (tag) e por OPERADOR (matrícula), separa o consumo em modo
 * manual (chave do painel) e lista as transações com motivo de fim e validação.
 */
export function AbastecimentoReport() {
  const [bombas, setBombas] = useState<Bomba[]>([]);
  const [filtros, setFiltros] = useFiltrosNaUrl('relatorios:abastecimento', FILTROS_INICIAIS);
  const unidadeId = String(filtros.abunidade ?? '');
  const setUnidadeId = (id: string) => setFiltros((f) => ({ ...f, abunidade: id, abpagina: 1 }));
  const [linhas, setLinhas] = useState<any[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => { api.get('/bomba-combustivel/bombas').then((r) => setBombas(unwrap(r) ?? [])).catch(() => setBombas([])); }, [tentativa]);
  useEffect(() => {
    setCarregando(true);
    setErro(null);
    api.get('/bomba-combustivel/abastecimentos?limite=1000')
      .then((r) => setLinhas(unwrap(r) ?? []))
      .catch((e) => { setLinhas([]); setErro(e?.response?.data?.message || 'Não foi possível carregar os abastecimentos.'); })
      .finally(() => setCarregando(false));
  }, [tentativa]);

  const unidades = useMemo(() => {
    const m = new Map<string, string>();
    for (const b of bombas) if (b.unidade_id) m.set(b.unidade_id, b.unidade_nome || b.unidade_id);
    return [...m.entries()].map(([id, nome]) => ({ id, nome }));
  }, [bombas]);

  const bombasDaUnidade = useMemo(
    () => bombas.filter((b) => !unidadeId || b.unidade_id === unidadeId),
    [bombas, unidadeId],
  );
  const idsBomba = useMemo(() => new Set(bombasDaUnidade.map((b) => b.id)), [bombasDaUnidade]);
  const nomeBomba = useMemo(() => {
    const m = new Map<string, string>();
    for (const b of bombas) m.set(b.id, b.nome);
    return m;
  }, [bombas]);

  const linhasUnidade = useMemo(
    () => linhas.filter((a) => idsBomba.has(String(a.equipamento_id))),
    [linhas, idsBomba],
  );
  const validas = useMemo(() => linhasUnidade.filter((a) => a.status !== 'rejeitado' && Number(a.litros) > 0), [linhasUnidade]);

  const agrupar = (chave: (a: any) => string) => {
    const m = new Map<string, { litros: number; abastecimentos: number }>();
    for (const a of validas) {
      const k = chave(a);
      const cur = m.get(k) ?? { litros: 0, abastecimentos: 0 };
      cur.litros += Number(a.litros) || 0;
      cur.abastecimentos += 1;
      m.set(k, cur);
    }
    return [...m.entries()].map(([nome, v]) => ({ nome, ...v })).sort((a, b) => b.litros - a.litros);
  };
  const porMaquina = useMemo(() => agrupar((a) => (a.validacao === 'manual' ? 'Modo manual (painel)' : a.maquina_nome || a.uid || '—')), [validas]);
  const porOperador = useMemo(() => agrupar((a) => (a.validacao === 'manual' ? 'Modo manual (painel)' : a.operador_nome || a.matricula || '—')), [validas]);
  const totalLitros = porMaquina.reduce((s, x) => s + x.litros, 0);
  const litrosManual = porMaquina.find((x) => x.nome === 'Modo manual (painel)')?.litros ?? 0;

  // Transações: paginação no cliente sobre as até 1000 linhas carregadas.
  const limite = limiteValido(filtros.ablimite, FILTROS_INICIAIS.ablimite);
  const pedida = paginaValida(filtros.abpagina);
  const totalPaginas = Math.max(1, Math.ceil(linhasUnidade.length / limite));
  // Enquanto carrega, mantém a página pedida (a lista ainda está vazia).
  const pagina = carregando && linhasUnidade.length === 0 ? pedida : Math.min(pedida, totalPaginas);
  const linhasPagina = linhasUnidade.slice((pagina - 1) * limite, pagina * limite);

  const colunas: TableColumn<Abastecimento>[] = [
    { key: 'inicio', label: 'Início', render: (a) => <span className="text-xs tabular-nums">{a.inicio ?? a.created_at}</span> },
    { key: 'fim', label: 'Fim', render: (a) => <span className="text-xs tabular-nums">{a.fim ?? '—'}</span> },
    { key: 'bomba', label: 'Bomba', primaryOnMobile: true, render: (a) => nomeBomba.get(String(a.equipamento_id)) ?? '—' },
    {
      key: 'maquina',
      label: 'Máquina',
      render: (a) => (a.validacao === 'manual' ? <StatusBadge tom="aviso">Modo manual</StatusBadge> : (a.maquina_nome ?? a.uid ?? '—')),
    },
    { key: 'operador', label: 'Operador', render: (a) => a.operador_nome ?? a.matricula ?? '—' },
    { key: 'litros', label: 'Litros', className: 'text-right', render: (a) => <span className="tabular-nums">{a.litros != null ? Number(a.litros).toFixed(1) : '—'}</span> },
    {
      key: 'nivel',
      label: 'Nível',
      render: (a) => (
        <span className="text-xs tabular-nums">
          {a.nivel_antes != null && Number(a.nivel_antes) >= 0 ? `${Number(a.nivel_antes).toFixed(0)}→${Number(a.nivel_depois ?? 0).toFixed(0)}%` : '—'}
        </span>
      ),
    },
    { key: 'fim_motivo', label: 'Encerrado por', render: (a) => <span className="text-xs">{motivo(a.fim_motivo ?? a.status)}</span> },
    { key: 'validacao', label: 'Validação', render: (a) => <span className="text-xs">{a.validacao ?? '—'}</span> },
  ];

  const Agregado = ({ titulo, dados, col }: { titulo: string; dados: typeof porMaquina; col: string }) => (
    <Painel titulo={titulo} semPadding carregando={carregando} corpoClassName={carregando ? 'p-4' : undefined}>
      {dados.length === 0 ? (
        <EstadoVazio icone={Fuel} titulo="Sem abastecimentos" descricao={unidadeId ? 'Nenhum abastecimento nas bombas desta unidade.' : undefined} />
      ) : (
        <div className="overflow-x-auto">
          <Table className="table-minimal min-w-full">
            <TableHeader><TableRow><TableHead>{col}</TableHead><TableHead className="text-right">Abastecimentos</TableHead><TableHead className="text-right">Litros</TableHead></TableRow></TableHeader>
            <TableBody>
              {dados.map((x) => (
                <TableRow key={x.nome}>
                  <TableCell>{x.nome}</TableCell>
                  <TableCell className="text-right tabular-nums">{x.abastecimentos}</TableCell>
                  <TableCell className="text-right tabular-nums">{x.litros.toFixed(1)}</TableCell>
                </TableRow>
              ))}
              <TableRow className="font-medium">
                <TableCell>Total</TableCell><TableCell />
                <TableCell className="text-right tabular-nums">{dados.reduce((s, x) => s + x.litros, 0).toFixed(1)}</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </div>
      )}
    </Painel>
  );

  const TODAS = '__todas__';

  return (
    <div>
      <BarraRelatorio
        parametros={
          <Parametro rotulo="Unidade" largura="lg:w-80">
            <Select value={unidadeId || TODAS} onValueChange={(v) => setUnidadeId(v === TODAS ? '' : v)}>
              <SelectTrigger><SelectValue placeholder="Todas as unidades" /></SelectTrigger>
              <SelectContent>
                <SelectItem value={TODAS}>Todas as unidades</SelectItem>
                {unidades.map((u) => <SelectItem key={u.id} value={u.id}>{u.nome}</SelectItem>)}
              </SelectContent>
            </Select>
          </Parametro>
        }
        acoes={<BotaoAtualizar onClick={() => setTentativa((n) => n + 1)} carregando={carregando} />}
      />

      <KpiFaixa colunas={4}>
        <Kpi rotulo="Litros abastecidos" valor={totalLitros.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} unidade="L" carregando={carregando} />
        <Kpi rotulo="Abastecimentos" valor={validas.length.toLocaleString('pt-BR')} carregando={carregando} />
        <Kpi rotulo="Bombas" valor={bombasDaUnidade.length} detalhe={unidadeId ? 'nesta unidade' : 'em todas as unidades'} carregando={carregando} />
        <Kpi
          rotulo="Em modo manual"
          valor={litrosManual.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}
          unidade="L"
          detalhe="pela chave do painel"
          tom={litrosManual > 0 ? 'aviso' : undefined}
          carregando={carregando}
        />
      </KpiFaixa>

      <div className="space-y-6">
        <div className="grid gap-4 md:grid-cols-2">
          <Agregado titulo={`Consumo por máquina${unidadeId ? ' (todas as bombas da unidade)' : ''}`} dados={porMaquina} col="Máquina" />
          <Agregado titulo="Consumo por operador" dados={porOperador} col="Operador" />
        </div>

        <section>
          <h2 className="mb-3 text-sm font-semibold">Transações</h2>
          {/* A aba de relatórios não prende a altura da tela; com muitas linhas a
              tabela ganha altura própria no desktop e rola por dentro (NEXON-158). */}
          <div className={linhasPagina.length > LINHAS_SEM_ROLAGEM ? 'sm:h-[70vh] sm:min-h-64' : ''}>
            <BaseTable
              data={linhasPagina}
              columns={colunas}
              pagination={{ page: pagina, limit: limite, total: linhasUnidade.length, totalPages: totalPaginas }}
              loading={carregando}
              onPageChange={(abpagina) => setFiltros((f) => ({ ...f, abpagina }))}
              onLimitChange={(n) => setFiltros((f) => ({ ...f, ablimite: n, abpagina: 1 }))}
              error={erro}
              onRetry={() => setTentativa((n) => n + 1)}
              emptyMessage="Nenhum abastecimento"
              emptyDescription={unidadeId ? 'As bombas desta unidade ainda não registraram abastecimento.' : 'Nenhuma bomba registrou abastecimento ainda.'}
              emptyAction={unidadeId ? <Button variant="outline" size="sm" onClick={() => setUnidadeId('')}>Ver todas as unidades</Button> : undefined}
              emptyIcon={<Fuel className="h-8 w-8 text-muted-foreground/50" />}
            />
          </div>
        </section>
      </div>
    </div>
  );
}

export default AbastecimentoReport;
