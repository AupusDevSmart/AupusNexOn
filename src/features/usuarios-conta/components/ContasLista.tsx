import { useMemo, useState } from 'react';
import { Building2, RefreshCw, Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { TitleCard } from '@/core/components/common/title-card';
import { BaseTable } from '@/core/components/common/base-table/BaseTable';
import type { TableColumn } from '@/core/types/base';
import { useContas } from '../hooks/useContas';
import type { ContaResumo } from '../types';
import { exibirCpfCnpj } from '@/lib/documentos';

const POR_PAGINA = 15;
const semAcento = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const numero = (n: number) => <span className="text-sm tabular-nums">{n ?? 0}</span>;

const colunas: TableColumn<ContaResumo>[] = [
  {
    key: 'nome',
    label: 'Conta',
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
    label: 'Super usuário',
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
export function ContasLista({ onAbrir }: { onAbrir: (id: string) => void }) {
  const { contas, carregando, recarregar } = useContas();
  const [busca, setBusca] = useState('');
  const [pagina, setPagina] = useState(1);

  const filtradas = useMemo(() => {
    const termo = semAcento(busca.trim());
    if (!termo) return contas;
    return contas.filter((c) => semAcento(`${c.nome} ${c.documento ?? ''} ${c.titular_nome} ${c.titular_email}`).includes(termo));
  }, [contas, busca]);

  const totalPaginas = Math.max(1, Math.ceil(filtradas.length / POR_PAGINA));
  const atual = Math.min(pagina, totalPaginas);

  return (
    <div className="flex flex-col w-full">
      <TitleCard
        title="Contas"
        description="Cada cliente (fazenda, condomínio) é uma conta. Cadastrar um proprietário em Todos os usuários cria a conta dele."
      />
      <div className="mb-4 flex gap-2">
        <div className="relative flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={busca}
            onChange={(e) => {
              setBusca(e.target.value);
              setPagina(1);
            }}
            placeholder="Buscar por conta ou super usuário..."
            className="pl-9"
            aria-label="Buscar conta"
          />
        </div>
        <button type="button" className="btn-minimal-outline" onClick={() => void recarregar()} disabled={carregando} title="Atualizar">
          <RefreshCw className={`h-4 w-4 ${carregando ? 'animate-spin' : ''}`} />
        </button>
      </div>
      <BaseTable
        data={filtradas.slice((atual - 1) * POR_PAGINA, atual * POR_PAGINA)}
        columns={colunas}
        pagination={{ page: atual, limit: POR_PAGINA, total: filtradas.length, totalPages: totalPaginas }}
        loading={carregando}
        onPageChange={setPagina}
        onView={(c) => onAbrir(c.id)}
        emptyMessage={busca ? `Nenhuma conta encontrada para "${busca}".` : 'Nenhuma conta cadastrada.'}
        emptyIcon={<Building2 className="h-8 w-8 text-muted-foreground/50" />}
      />
    </div>
  );
}
