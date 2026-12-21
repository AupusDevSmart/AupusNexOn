import { StatusBadge } from '@/core/components/common/padrao';
import { FilterConfig, TableColumn } from '@/types/base';
import type { NotificacaoLinha } from '@/services/regras-notificacao.services';
import { CANAIS, EVENTOS, textoCanais } from './constants';
import { resumoDestinatarios } from './selecao';

function Equipamentos({ n }: { n: NotificacaoLinha }) {
  const nomes = n.equipamentos.map((e) => e.nome ?? 'Equipamento removido');
  const plantas = [...new Set(n.equipamentos.map((e) => e.planta).filter(Boolean))];
  if (!nomes.length) return <span className="text-sm text-muted-foreground">Nenhum</span>;
  return (
    <div className="flex flex-col" title={nomes.join(', ')}>
      <span className="text-sm">{nomes.length === 1 ? nomes[0] : `${nomes.length} equipamentos`}</span>
      <span className="text-xs text-muted-foreground">{plantas.length > 2 ? `${plantas.length} plantas` : plantas.join(', ')}</span>
    </div>
  );
}

export const notificacoesColumns: TableColumn<NotificacaoLinha>[] = [
  { key: 'nome', label: 'Notificação', render: (n) => <span className="text-sm font-medium">{n.nome}</span> },
  {
    key: 'eventos',
    label: 'Eventos',
    render: (n) => (
      <div className="flex flex-wrap justify-end gap-1 sm:justify-start">
        {EVENTOS.filter((e) => n.eventos.includes(e.value)).map((e) => (
          <StatusBadge key={e.value} tom={e.tom} ponto>
            {e.label}
          </StatusBadge>
        ))}
      </div>
    ),
  },
  { key: 'equipamentos', label: 'Equipamentos', render: (n) => <Equipamentos n={n} /> },
  {
    key: 'canais',
    label: 'Canais',
    hideOnTablet: true,
    render: (n) => <span className="whitespace-nowrap text-sm text-muted-foreground">{textoCanais(n.canais)}</span>,
  },
  {
    key: 'destinatarios',
    label: 'Quem recebe',
    render: (n) => {
      const nomes = n.usuarios.map((u) => u.nome ?? 'Usuário removido');
      return (
        <span className="text-sm text-muted-foreground" title={[...n.grupos, ...nomes].join(', ')}>
          {resumoDestinatarios(n.papeis, nomes) || '—'}
        </span>
      );
    },
  },
  {
    key: 'ativo',
    label: 'Status',
    render: (n) =>
      n.ativo ? (
        <StatusBadge tom="sucesso" ponto>
          Ativa
        </StatusBadge>
      ) : (
        <StatusBadge tom="neutro">Pausada</StatusBadge>
      ),
  },
];

export const notificacoesFilters: FilterConfig[] = [
  { key: 'search', type: 'search', placeholder: 'Buscar notificação pelo nome...', className: 'lg:col-span-2' },
  {
    key: 'evento',
    type: 'combobox',
    label: 'Evento',
    placeholder: 'Todos os eventos',
    searchPlaceholder: 'Buscar evento...',
    emptyText: 'Nenhum evento',
    options: [{ value: 'all', label: 'Todos os eventos' }, ...EVENTOS.map(({ value, label }) => ({ value, label }))],
  },
  {
    key: 'canal',
    type: 'combobox',
    label: 'Canal',
    placeholder: 'Todos os canais',
    searchPlaceholder: 'Buscar canal...',
    emptyText: 'Nenhum canal',
    options: [{ value: 'all', label: 'Todos os canais' }, ...CANAIS.map(({ value, label }) => ({ value, label }))],
  },
  {
    key: 'ativo',
    type: 'combobox',
    label: 'Status',
    placeholder: 'Todos os status',
    searchPlaceholder: 'Buscar status...',
    emptyText: 'Nenhum status',
    options: [
      { value: 'all', label: 'Todos os status' },
      { value: 'true', label: 'Ativa' },
      { value: 'false', label: 'Pausada' },
    ],
  },
];
