import { useMemo } from 'react';
import { Factory, KeyRound, Mail, UserMinus, Users } from 'lucide-react';
import { BaseFilters } from '@/core/components/common/base-filters/BaseFilters';
import { BaseTable, limiteValido, paginaValida, POR_PAGINA_PADRAO } from '@/core/components/common/base-table/BaseTable';
import type { CustomAction, FilterConfig, TableColumn } from '@/core/types/base';
import { useFiltrosNaUrl } from '@/hooks/useEstadoLembrado';
import { StatusBadge } from '@/core/components/common/padrao';
import type { MembroDaConta, PapelNaConta, PlantaDaConta } from '../types';

/**
 * Busca, página e itens por página da aba na URL (`?mbusca=&mpagina=&mlimite=`,
 * com `m` para não cruzar com os da lista de contas, que ficam para a volta) e
 * lembrados por aba (NEXON-156). A troca de aba limpa estes parâmetros.
 */
const FILTROS_INICIAIS = { mbusca: '', mpagina: 1, mlimite: POR_PAGINA_PADRAO };
export const PARAMS_MEMBROS = Object.keys(FILTROS_INICIAIS);

const semAcento = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** 'YYYY-MM-DD' → 'dd/mm/aaaa'. */
const dataBR = (iso: string | null | undefined) => {
  if (!iso) return '';
  const [a, m, d] = iso.slice(0, 10).split('-');
  return a && m && d ? `${d}/${m}/${a}` : iso;
};

const hojeSP = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

function Status({ status }: { status: string | null }) {
  const ativo = (status ?? 'Ativo') === 'Ativo';
  return (
    <StatusBadge ponto tom={ativo ? 'sucesso' : 'neutro'}>
      {status ?? 'Ativo'}
    </StatusBadge>
  );
}

function Validade({ data }: { data: string | null }) {
  if (!data) return <span className="text-sm text-muted-foreground">Sem prazo</span>;
  const vencida = data.slice(0, 10) < hojeSP();
  return (
    <span className={`text-sm tabular-nums ${vencida ? 'text-destructive' : ''}`}>
      {dataBR(data)}
      {vencida ? ' (vencida)' : ''}
    </span>
  );
}

function ChipsPlantas({ ids, nomes }: { ids: string[]; nomes: Map<string, string> }) {
  if (ids.length === 0) return <span className="text-sm text-muted-foreground">Nenhuma</span>;
  const visiveis = ids.slice(0, 3);
  return (
    <div className="flex flex-wrap gap-1">
      {visiveis.map((id) => (
        <span
          key={id}
          className="inline-flex max-w-40 items-center rounded-md border bg-muted/40 px-2 py-0.5 text-xs"
          title={nomes.get(id) ?? 'Planta fora do seu acesso'}
        >
          <span className="truncate">{nomes.get(id) ?? 'Outra planta'}</span>
        </span>
      ))}
      {ids.length > visiveis.length && (
        <span
          className="inline-flex items-center rounded-md px-1.5 py-0.5 text-xs text-muted-foreground"
          title={ids.slice(3).map((id) => nomes.get(id) ?? 'Outra planta').join(', ')}
        >
          +{ids.length - visiveis.length}
        </span>
      )}
    </div>
  );
}

interface Props {
  papel: Exclude<PapelNaConta, 'titular'>;
  membros: MembroDaConta[];
  plantas: PlantaDaConta[];
  carregando: boolean;
  /** Quem vê pode alocar plantas de administrador (titular ou equipe Aupus). */
  podeAlocarAdmin: boolean;
  meuId?: string;
  onPlantas: (m: MembroDaConta) => void;
  onAcesso: (m: MembroDaConta) => void;
  onRemover: (m: MembroDaConta) => void;
  /** NEXON-151: manda (de novo) o link para criar a senha. */
  onLinkSenha: (m: MembroDaConta) => void;
}

const VAZIO: Record<Props['papel'], string> = {
  admin: 'Nenhum administrador nesta conta.',
  operador: 'Nenhum operador nesta conta.',
  morador: 'Nenhum morador nesta conta.',
};

/** Lista de membros de um papel da conta, com busca e as ações da linha. */
export function MembrosTabela({ papel, membros, plantas, carregando, podeAlocarAdmin, meuId, onPlantas, onAcesso, onRemover, onLinkSenha }: Props) {
  const [filtros, setFiltros] = useFiltrosNaUrl(`usuarios:membros:${papel}`, FILTROS_INICIAIS);
  const busca = String(filtros.mbusca ?? '');
  const pagina = paginaValida(filtros.mpagina);
  const porPagina = limiteValido(filtros.mlimite, FILTROS_INICIAIS.mlimite);
  const filtrosConfig = useMemo<FilterConfig[]>(
    () => [
      {
        key: 'search',
        label: 'Buscar',
        type: 'search',
        placeholder: papel === 'morador' ? 'Buscar por nome, e-mail, telefone ou apartamento...' : 'Buscar por nome, e-mail, telefone ou planta...',
      },
    ],
    [papel],
  );

  const nomesPlanta = useMemo(() => new Map(plantas.map((p) => [p.id, p.nome])), [plantas]);
  const nomesUnidade = useMemo(
    () => new Map(plantas.flatMap((p) => p.unidades.map((u) => [u.id, u.nome] as const))),
    [plantas],
  );

  const filtrados = useMemo(() => {
    const termo = semAcento(busca.trim());
    if (!termo) return membros;
    return membros.filter((m) => {
      const apartamentos = m.moradias.map((x) => x.apartamento ?? '').join(' ');
      const plantasNomes = m.plantas.map((id) => nomesPlanta.get(id) ?? '').join(' ');
      return semAcento(`${m.nome} ${m.email} ${m.telefone ?? ''} ${apartamentos} ${plantasNomes}`).includes(termo);
    });
  }, [membros, busca, nomesPlanta]);

  const colunas = useMemo<TableColumn<MembroDaConta>[]>(() => {
    const nome: TableColumn<MembroDaConta> = {
      key: 'nome',
      label: 'Nome',
      primaryOnMobile: true,
      render: (m) => (
        <div className="min-w-0">
          <span className="block truncate max-w-64 font-medium text-foreground" title={m.nome}>
            {m.nome}
            {m.id === meuId ? <span className="font-normal text-muted-foreground"> (você)</span> : null}
          </span>
          <span className="block truncate max-w-64 text-xs text-muted-foreground" title={m.email}>
            {m.email}
          </span>
        </div>
      ),
    };
    const status: TableColumn<MembroDaConta> = { key: 'status', label: 'Status', render: (m) => <Status status={m.status} /> };
    const plantasCol: TableColumn<MembroDaConta> = {
      key: 'plantas',
      label: 'Plantas',
      render: (m) => <ChipsPlantas ids={m.plantas} nomes={nomesPlanta} />,
    };
    if (papel === 'admin') {
      return [nome, plantasCol, status, { key: 'criado_por', label: 'Criado por', hideOnTablet: true, render: (m) => <span className="text-sm">{m.criado_por ?? '-'}</span> }];
    }
    if (papel === 'operador') {
      return [
        nome,
        plantasCol,
        {
          key: 'equipamentos',
          label: 'Equipamentos',
          align: 'right',
          render: (m) =>
            m.equipamentos === 0 ? (
              <StatusBadge tom="aviso">Nenhum liberado</StatusBadge>
            ) : (
              <span className="text-sm tabular-nums">{m.equipamentos}</span>
            ),
        },
        { key: 'validade', label: 'Validade', hideOnTablet: true, render: (m) => <Validade data={m.validade} /> },
        status,
      ];
    }
    return [
      nome,
      {
        key: 'moradia',
        label: 'Moradia',
        render: (m) => {
          const x = m.moradias[0];
          if (!x) return <span className="text-sm text-muted-foreground">-</span>;
          const partes = [
            nomesPlanta.get(x.planta_id),
            x.unidade_id ? nomesUnidade.get(x.unidade_id) : null,
            x.apartamento ? `Apto ${x.apartamento}` : null,
          ].filter(Boolean);
          return (
            <span className="text-sm">
              {partes.join(' · ') || '-'}
              {m.moradias.length > 1 && <span className="text-muted-foreground"> +{m.moradias.length - 1}</span>}
            </span>
          );
        },
      },
      { key: 'validade', label: 'Validade', render: (m) => <Validade data={m.validade} /> },
      status,
    ];
  }, [papel, nomesPlanta, nomesUnidade, meuId]);

  const acoes: CustomAction<MembroDaConta>[] = [
    {
      key: 'plantas',
      label: 'Plantas',
      icon: <Factory className="h-4 w-4" />,
      condition: (m) => m.papel === 'admin' && podeAlocarAdmin,
      handler: onPlantas,
    },
    {
      key: 'acesso',
      label: 'Acesso aos equipamentos',
      icon: <KeyRound className="h-4 w-4" />,
      condition: (m) => m.papel === 'operador',
      handler: onAcesso,
    },
    {
      key: 'link-senha',
      label: 'Enviar link para criar senha',
      icon: <Mail className="h-4 w-4" />,
      condition: (m) => m.id !== meuId && !!m.email,
      handler: onLinkSenha,
    },
    {
      key: 'remover',
      label: 'Remover da conta',
      icon: <UserMinus className="h-4 w-4 text-destructive" />,
      condition: (m) => m.papel !== 'titular' && m.id !== meuId,
      handler: onRemover,
    },
  ];

  const total = filtrados.length;
  const totalPaginas = Math.max(1, Math.ceil(total / porPagina));
  // Enquanto carrega, mantém a página pedida (a lista ainda está vazia).
  const paginaAtual = carregando && membros.length === 0 ? pagina : Math.min(pagina, totalPaginas);

  return (
    <div className="flex flex-col sm:h-full">
      <div className="flex flex-col lg:flex-row gap-3 mb-6 lg:items-start">
        <div className="flex-1">
          <BaseFilters
            filters={{ search: busca }}
            config={filtrosConfig}
            onFilterChange={(m) => setFiltros((f) => ({ ...f, mbusca: m.search ?? '', mpagina: 1 }))}
          />
        </div>
      </div>
      <div className="sm:flex-1 sm:min-h-64">
      <BaseTable
        data={filtrados.slice((paginaAtual - 1) * porPagina, paginaAtual * porPagina)}
        columns={colunas}
        pagination={{ page: paginaAtual, limit: porPagina, total, totalPages: totalPaginas }}
        loading={carregando}
        onPageChange={(p) => setFiltros((f) => ({ ...f, mpagina: p }))}
        onLimitChange={(n) => setFiltros((f) => ({ ...f, mlimite: n, mpagina: 1 }))}
        customActions={acoes}
        emptyMessage={busca ? `Ninguém encontrado para "${busca}".` : VAZIO[papel]}
        emptyIcon={<Users className="h-8 w-8 text-muted-foreground/50" />}
        emptyAction={
          busca ? (
            <button type="button" className="btn-minimal-outline" onClick={() => setFiltros((f) => ({ ...f, mbusca: '', mpagina: 1 }))}>
              Limpar busca
            </button>
          ) : undefined
        }
      />
      </div>
    </div>
  );
}
