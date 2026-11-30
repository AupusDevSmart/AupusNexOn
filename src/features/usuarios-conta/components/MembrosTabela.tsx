import { useMemo, useState } from 'react';
import { Factory, KeyRound, Mail, Search, UserMinus, Users } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { BaseTable } from '@/core/components/common/base-table/BaseTable';
import type { CustomAction, TableColumn } from '@/core/types/base';
import type { MembroDaConta, PapelNaConta, PlantaDaConta } from '../types';

const POR_PAGINA = 15;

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
    <span className="inline-flex items-center gap-1.5 text-sm">
      <span className={`h-2 w-2 rounded-full ${ativo ? 'bg-emerald-500' : 'bg-muted-foreground/40'}`} />
      <span className={ativo ? 'text-foreground' : 'text-muted-foreground'}>{status ?? 'Ativo'}</span>
    </span>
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
          className="inline-flex max-w-40 items-center rounded-full border border-border bg-muted/40 px-2 py-0.5 text-xs"
          title={nomes.get(id) ?? 'Planta fora do seu acesso'}
        >
          <span className="truncate">{nomes.get(id) ?? 'Outra planta'}</span>
        </span>
      ))}
      {ids.length > visiveis.length && (
        <span
          className="inline-flex items-center rounded-full px-1.5 py-0.5 text-xs text-muted-foreground"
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
  const [busca, setBusca] = useState('');
  const [pagina, setPagina] = useState(1);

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
          render: (m) => (
            <span className={`text-sm tabular-nums ${m.equipamentos === 0 ? 'text-amber-600 dark:text-amber-400' : ''}`}>
              {m.equipamentos === 0 ? 'Nenhum liberado' : m.equipamentos}
            </span>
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
  const paginaAtual = Math.min(pagina, Math.max(1, Math.ceil(total / POR_PAGINA)));

  return (
    <div className="flex flex-col gap-3">
      <div className="relative w-full sm:max-w-sm">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={busca}
          onChange={(e) => {
            setBusca(e.target.value);
            setPagina(1);
          }}
          placeholder={papel === 'morador' ? 'Buscar por nome, e-mail ou apartamento...' : 'Buscar por nome, e-mail ou planta...'}
          className="pl-9"
          aria-label="Buscar"
        />
      </div>
      <BaseTable
        data={filtrados.slice((paginaAtual - 1) * POR_PAGINA, paginaAtual * POR_PAGINA)}
        columns={colunas}
        pagination={{ page: paginaAtual, limit: POR_PAGINA, total, totalPages: Math.max(1, Math.ceil(total / POR_PAGINA)) }}
        loading={carregando}
        onPageChange={setPagina}
        customActions={acoes}
        emptyMessage={busca ? `Ninguém encontrado para "${busca}".` : VAZIO[papel]}
        emptyIcon={<Users className="h-8 w-8 text-muted-foreground/50" />}
      />
    </div>
  );
}
