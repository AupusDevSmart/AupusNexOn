import { useMemo, type ReactNode } from 'react';
import { Building2, Users } from 'lucide-react';
import { BotaoAtualizar } from '@/core/components/common/padrao';
import { TitleCard } from '@/core/components/common/TitleCard';
import { BaseFilters } from '@/core/components/common/base-filters/BaseFilters';
import type { FilterConfig } from '@/core/types/base';
import { useFiltrosNaUrl } from '@/hooks/useEstadoLembrado';
import { BaseTable, limiteValido, paginaValida, POR_PAGINA_PADRAO } from '@/core/components/common/base-table/BaseTable';
import type { TableColumn } from '@/core/types/base';
import { useContas } from '../hooks/useContas';
import type { ContaResumo } from '../types';
import { exibirCpfCnpj } from '@/lib/documentos';

/** Busca, página e itens por página na URL (`?search=&page=&limit=`) e lembrados (NEXON-156). */
const FILTROS_INICIAIS = { search: '', page: 1, limit: POR_PAGINA_PADRAO };

const filtrosConfig: FilterConfig[] = [
  { key: 'search', label: 'Buscar', type: 'search', placeholder: 'Buscar por proprietário, CPF/CNPJ ou e-mail...' },
];
const semAcento = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const numero = (n: number) => <span className="text-sm tabular-nums">{n ?? 0}</span>;

const colunas: TableColumn<ContaResumo>[] = [
  {
    key: 'nome',
    label: 'Proprietário',
    primaryOnMobile: true,
    render: (c) => (
      <div className="min-w-0">
        <span className="block truncate max-w-64 font-medium text-foreground" title={c.nome}>
          {c.nome}
          {!c.ativo && <span className="font-normal text-muted-foreground"> (inativa)</span>}
        </span>
        {c.documento && <span className="block text-xs text-muted-foreground tabular-nums">{exibirCpfCnpj(c.documento)}</span>}
      </div>
    ),
  },
  {
    key: 'titular',
    label: 'Acesso',
    render: (c) => (
      <div className="min-w-0 text-sm">
        <span className="block truncate max-w-56" title={c.titular_nome}>{c.titular_nome}</span>
        <span className="block truncate max-w-56 text-xs text-muted-foreground" title={c.titular_email}>{c.titular_email}</span>
      </div>
    ),
  },
  { key: 'plantas', label: 'Plantas', align: 'right', render: (c) => numero(c.plantas) },
  { key: 'admins', label: 'Admins', align: 'right', render: (c) => numero(c.admins) },
  { key: 'operadores', label: 'Operadores', align: 'right', render: (c) => numero(c.operadores) },
  { key: 'moradores', label: 'Moradores', align: 'right', render: (c) => numero(c.moradores) },
];

/** Todas as contas de clientes (visão da equipe Aupus). */
export function ContasLista({ onAbrir, abas }: { onAbrir: (id: string) => void; abas?: ReactNode }) {
  const { contas, carregando, erro, recarregar } = useContas();
  const [filtros, setFiltros] = useFiltrosNaUrl('usuarios:contas', FILTROS_INICIAIS);
  const busca = String(filtros.search ?? '');
  const limite = limiteValido(filtros.limit, FILTROS_INICIAIS.limit);
  const pagina = paginaValida(filtros.page);

  const filtradas = useMemo(() => {
    const termo = semAcento(busca.trim());
    if (!termo) return contas;
    const digitos = termo.replace(/\D/g, '');
    return contas.filter((c) => {
      if (semAcento(`${c.nome} ${c.documento ?? ''} ${c.titular_nome} ${c.titular_email}`).includes(termo)) return true;
      // CPF/CNPJ com ou sem pontuação.
      return digitos.length >= 3 && (c.documento ?? '').replace(/\D/g, '').includes(digitos);
    });
  }, [contas, busca]);

  const totalPaginas = Math.max(1, Math.ceil(filtradas.length / limite));
  // Enquanto carrega, mantém a página pedida (a lista ainda está vazia).
  const atual = carregando && contas.length === 0 ? pagina : Math.min(pagina, totalPaginas);

  return (
    // Desktop: a tela ocupa a altura e só a tabela rola (NEXON-156).
    <div className="flex flex-col w-full sm:h-full">
      <TitleCard
        title="Usuários e permissões"
        icon={Users}
        count={carregando && contas.length === 0 ? undefined : filtradas.length}
        description="Cada cliente (fazenda, condomínio) é um proprietário, com os próprios administradores, operadores e moradores. Quem é cadastrado como proprietário em Todos os usuários aparece aqui."
        actions={abas}
      />
      <div className="flex flex-col lg:flex-row gap-3 mb-6 lg:items-start">
        <div className="flex-1">
          <BaseFilters
            filters={filtros}
            config={filtrosConfig}
            onFilterChange={(m) => setFiltros((f) => ({ ...f, ...m, page: 1 }))}
          />
        </div>
        <BotaoAtualizar onClick={() => void recarregar()} carregando={carregando} />
      </div>
      <div className="sm:flex-1 sm:min-h-64">
      <BaseTable
        data={filtradas.slice((atual - 1) * limite, atual * limite)}
        columns={colunas}
        pagination={{ page: atual, limit: limite, total: filtradas.length, totalPages: totalPaginas }}
        loading={carregando}
        onPageChange={(page) => setFiltros((f) => ({ ...f, page }))}
        onLimitChange={(n) => setFiltros((f) => ({ ...f, limit: n, page: 1 }))}
        onView={(c) => onAbrir(c.id)}
        error={erro && contas.length === 0 ? erro : undefined}
        onRetry={() => void recarregar()}
        emptyMessage={busca ? `Nenhum proprietário encontrado para "${busca}".` : 'Nenhum proprietário cadastrado.'}
        emptyDescription={busca ? undefined : 'Cadastre um proprietário em Todos os usuários.'}
        emptyIcon={<Building2 className="h-8 w-8 text-muted-foreground/50" />}
        emptyAction={
          busca ? (
            <button type="button" className="btn-minimal-outline" onClick={() => setFiltros((f) => ({ ...f, search: '', page: 1 }))}>
              Limpar busca
            </button>
          ) : undefined
        }
      />
      </div>
    </div>
  );
}
