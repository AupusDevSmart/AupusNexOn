import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Briefcase, Factory, KeyRound, Loader2, Mail, MapPin, Phone } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ComDica } from '@/components/ui/com-dica';
import { BotaoAtualizar, Campo, Secao } from '@/core/components/common/padrao';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useUserStore } from '@/store/useUserStore';
import { Layout } from '@/core/components/common/Layout';
import { TitleCard } from '@/core/components/common/title-card';
import { BaseTable, limiteValido, paginaValida, POR_PAGINA_PADRAO } from '@/core/components/common/base-table/BaseTable';
import { BaseFilters } from '@/core/components/common/base-filters/BaseFilters';
import type { TableColumn } from '@/core/types/base';
import { api } from '@/config/api';
import { toast } from '@/core/hooks/use-toast';
import { useFiltrosNaUrl } from '@/hooks/useEstadoLembrado';
import { exibirCpfCnpj, exibirTelefone } from '@/lib/documentos';
import { LinkSenhaDialog } from '@/features/usuarios-conta/components/LinkSenhaDialog';

/**
 * Ativos › Proprietários (NEXON-21): os donos das plantas, com contato e
 * quantas plantas cada um tem. Daqui se vai para as plantas ou para as
 * instalações dele. O cadastro da pessoa continua em Usuários e Permissões.
 */

interface Proprietario {
  id: string;
  nome: string;
  cpf_cnpj?: string;
  tipo?: 'pessoa_fisica' | 'pessoa_juridica';
  email?: string;
  telefone?: string;
  cidade?: string;
  estado?: string;
  endereco?: string;
  cep?: string;
  instagram?: string;
  status?: string;
  role?: string;
  totalPlantas?: number;
}

const inicial = { search: '', page: 1, limit: POR_PAGINA_PADRAO };

const semAcento = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const colunas: TableColumn<Proprietario>[] = [
  {
    key: 'nome',
    label: 'Proprietário',
    render: (p) => (
      <div className="flex items-center gap-2 font-medium text-foreground">
        <Briefcase className="h-4 w-4 shrink-0 text-muted-foreground" />
        <span className="truncate max-w-64" title={p.nome}>{p.nome}</span>
      </div>
    ),
  },
  {
    key: 'cpf_cnpj',
    label: 'CPF/CNPJ',
    render: (p) => <span className="text-sm tabular-nums">{exibirCpfCnpj(p.cpf_cnpj) || '-'}</span>,
  },
  {
    key: 'contato',
    label: 'Contato',
    hideOnTablet: true,
    render: (p) => (
      <div className="min-w-0 text-sm">
        <span className="block truncate max-w-56" title={p.email}>{p.email || '-'}</span>
        {p.telefone && <span className="block text-xs text-muted-foreground">{exibirTelefone(p.telefone)}</span>}
      </div>
    ),
  },
  {
    key: 'cidade',
    label: 'Cidade',
    hideOnTablet: true,
    render: (p) => <span className="text-sm">{p.cidade ? `${p.cidade}${p.estado ? `/${p.estado}` : ''}` : '-'}</span>,
  },
  {
    key: 'plantas',
    label: 'Plantas',
    align: 'right',
    render: (p) => <span className="text-sm tabular-nums">{p.totalPlantas ?? '-'}</span>,
  },
];

/** Ficha do proprietário: o cadastro completo (só leitura) e os atalhos para plantas e instalações. */
function FichaProprietario({ p, onFechar }: { p: Proprietario | null; onFechar: () => void }) {
  const navigate = useNavigate();
  const podeEditar = useUserStore((s) => (s.capacidades?.cadastra?.length ?? 0) > 0);
  const podeReenviarSenha = useUserStore((s) => s.hasPermission('usuarios.manage'));
  const [confirmarSenha, setConfirmarSenha] = useState(false);
  const [enviandoSenha, setEnviandoSenha] = useState(false);
  const [linkSenhaAberto, setLinkSenhaAberto] = useState(false);
  // NEXON-129: gera senha nova e manda por e-mail. A API só troca a senha se o
  // e-mail sair; a anterior para de valer e as sessões abertas caem.
  const reenviarSenha = async () => {
    if (!p) return;
    setEnviandoSenha(true);
    try {
      const res = await api.post(`/usuarios/${p.id.trim()}/reenviar-senha`);
      const email = (res.data as { email?: string })?.email ?? p.email;
      toast({ title: 'Nova senha enviada', description: `Enviamos a nova senha para ${email}.` });
      setConfirmarSenha(false);
    } catch (e) {
      const msg = (e as { response?: { data?: { message?: string | string[] } } })?.response?.data?.message;
      toast({
        title: 'Não foi possível reenviar a senha',
        description: (Array.isArray(msg) ? msg[0] : msg) || 'Tente de novo em instantes.',
        variant: 'destructive',
      });
    } finally {
      setEnviandoSenha(false);
    }
  };
  const ir = (rota: string) => {
    onFechar();
    navigate(rota);
  };
  const cidadeUf = p?.cidade ? `${p.cidade}${p.estado ? `/${p.estado}` : ''}` : p?.estado;
  const doc = p?.cpf_cnpj ? `${p.tipo === 'pessoa_juridica' ? 'CNPJ' : 'CPF'} ${exibirCpfCnpj(p.cpf_cnpj)}` : 'CPF/CNPJ não informado';

  const naoInformado = <span className="text-muted-foreground">Não informado</span>;

  return (
    <Dialog open={!!p} onOpenChange={(aberto) => !aberto && onFechar()}>
      <DialogContent className="sm:max-w-md">
        {p && (
          <>
            <DialogHeader className="pr-6">
              <DialogTitle className="flex min-w-0 items-center gap-2">
                <Briefcase className="h-5 w-5 shrink-0 text-muted-foreground" />
                <span className="truncate">{p.nome}</span>
              </DialogTitle>
              <DialogDescription className="tabular-nums">
                {doc}
                {p.status && p.status !== 'Ativo' ? ` · ${p.status}` : ''}
              </DialogDescription>
            </DialogHeader>

            <div className="flex flex-col gap-6">
              <Secao titulo="Contato">
                <dl className="grid gap-3">
                  <Campo rotulo="E-mail">
                    {p.email ? (
                      <a href={`mailto:${p.email}`} className="inline-flex items-center gap-1.5 hover:underline">
                        <Mail className="h-3.5 w-3.5 shrink-0" />
                        {p.email}
                      </a>
                    ) : (
                      naoInformado
                    )}
                  </Campo>
                  <Campo rotulo="Telefone">
                    {p.telefone ? (
                      <a href={`tel:${p.telefone.replace(/[^\d+]/g, '')}`} className="inline-flex items-center gap-1.5 hover:underline tabular-nums">
                        <Phone className="h-3.5 w-3.5 shrink-0" />
                        {exibirTelefone(p.telefone)}
                      </a>
                    ) : (
                      naoInformado
                    )}
                  </Campo>
                  {p.instagram && <Campo rotulo="Instagram">{p.instagram}</Campo>}
                </dl>
              </Secao>

              {podeReenviarSenha && (
                <Secao titulo="Acesso">
                  <div className="flex flex-wrap gap-2">
                    <ComDica dica={p.email ? 'Ele mesmo cria a senha pelo link' : 'Cadastre um e-mail para mandar o link'} desabilitado={!p.email}>
                      <button className="btn-minimal-outline" disabled={!p.email} onClick={() => setLinkSenhaAberto(true)}>
                        <Mail className="h-4 w-4 mr-2" />
                        Enviar link para criar senha
                      </button>
                    </ComDica>
                    <ComDica dica={p.email ? undefined : 'Cadastre um e-mail para reenviar a senha'} desabilitado={!p.email || enviandoSenha}>
                      <button className="btn-minimal-outline" disabled={!p.email || enviandoSenha} onClick={() => setConfirmarSenha(true)}>
                        <KeyRound className="h-4 w-4 mr-2" />
                        Reenviar senha por e-mail
                      </button>
                    </ComDica>
                  </div>
                </Secao>
              )}

              <Secao titulo="Endereço">
                <dl className="grid gap-3 sm:grid-cols-2">
                  <Campo rotulo="Logradouro" className="sm:col-span-2">{p.endereco || naoInformado}</Campo>
                  <Campo rotulo="Cidade/UF">{cidadeUf || naoInformado}</Campo>
                  <Campo rotulo="CEP">{p.cep ? <span className="tabular-nums">{p.cep}</span> : naoInformado}</Campo>
                </dl>
              </Secao>

              <Secao titulo={`Plantas (${p.totalPlantas ?? 0})`}>
                <div className="flex flex-wrap gap-2">
                  <button className="btn-minimal-outline" onClick={() => ir(`/cadastros/plantas?proprietarioId=${p.id.trim()}`)}>
                    <Factory className="h-4 w-4 mr-2" />
                    Ver plantas
                  </button>
                  <button className="btn-minimal-outline" onClick={() => ir(`/ativos/instalacoes?proprietarioId=${p.id.trim()}`)}>
                    <MapPin className="h-4 w-4 mr-2" />
                    Ver instalações
                  </button>
                </div>
              </Secao>

              {podeEditar && (
                <p className="border-t pt-4 text-xs text-muted-foreground">
                  Para alterar estes dados, edite a pessoa em{' '}
                  <button type="button" className="font-medium text-primary hover:underline" onClick={() => ir('/cadastros/usuarios')}>
                    Usuários e permissões
                  </button>
                  .
                </p>
              )}
            </div>
          </>
        )}
      </DialogContent>
      <AlertDialog open={confirmarSenha} onOpenChange={(v) => !enviandoSenha && setConfirmarSenha(v)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reenviar senha para {p?.nome}?</AlertDialogTitle>
            <AlertDialogDescription>
              Uma senha nova será gerada e enviada para <strong>{p?.email}</strong>. A senha atual deixa de valer e o
              proprietário precisará entrar de novo no site e nos aplicativos.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={enviandoSenha}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={enviandoSenha}
              onClick={(e) => {
                e.preventDefault();
                void reenviarSenha();
              }}
            >
              {enviandoSenha && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Enviar nova senha
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <LinkSenhaDialog
        posicao="centro"
        alvo={linkSenhaAberto && p ? { id: p.id.trim(), nome: p.nome, email: p.email ?? null } : null}
        onFechar={() => setLinkSenhaAberto(false)}
      />
    </Dialog>
  );
}

export default function ProprietariosPage() {
  const navigate = useNavigate();
  const [filtros, setFiltros] = useFiltrosNaUrl('ativos:proprietarios', inicial);
  // Página e itens por página da URL saneados (NEXON-158).
  const limite = limiteValido(filtros.limit, inicial.limit);
  const paginaAtual = paginaValida(filtros.page);
  const [lista, setLista] = useState<Proprietario[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [aberto, setAberto] = useState<Proprietario | null>(null);
  const requisicao = useRef(0);

  const carregar = useCallback(async () => {
    const minha = ++requisicao.current;
    setCarregando(true);
    setErro(null);
    try {
      const res = await api.get('/plantas/proprietarios');
      if (minha !== requisicao.current) return;
      const corpo = res.data as unknown;
      const itens = (Array.isArray(corpo) ? corpo : (corpo as { data?: Proprietario[] })?.data ?? []) as Proprietario[];
      // A lista da API traz também admin e gerente (podem ser donos de planta);
      // aqui ficam só os proprietários de fato e quem tem planta no nome.
      setLista(itens.filter((p) => p.role === 'proprietario' || (p.totalPlantas ?? 0) > 0));
    } catch {
      if (minha === requisicao.current) setErro('Não foi possível carregar os proprietários.');
    } finally {
      if (minha === requisicao.current) setCarregando(false);
    }
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const filtrados = useMemo(() => {
    const termo = semAcento(filtros.search.trim());
    if (!termo) return lista;
    const digitos = termo.replace(/\D/g, '');
    return lista.filter(
      (p) =>
        semAcento(p.nome).includes(termo) ||
        semAcento(p.email ?? '').includes(termo) ||
        semAcento(p.cidade ?? '').includes(termo) ||
        (digitos.length > 0 && (p.cpf_cnpj ?? '').replace(/\D/g, '').includes(digitos)),
    );
  }, [lista, filtros.search]);

  const pagina = filtrados.slice((paginaAtual - 1) * limite, paginaAtual * limite);
  const pagination = {
    page: paginaAtual,
    limit: limite,
    total: filtrados.length,
    totalPages: Math.max(1, Math.ceil(filtrados.length / limite)),
  };

  const filterConfig = useMemo(
    () => [
      {
        key: 'search',
        type: 'search' as const,
        placeholder: 'Buscar por nome, CPF/CNPJ, e-mail ou cidade...',
        className: 'lg:col-span-2',
      },
    ],
    [],
  );

  return (
    <Layout>
      <Layout.Main>
        <div className="flex flex-col w-full sm:h-full">
          <TitleCard
            title="Proprietários"
            icon={Briefcase}
            count={carregando && lista.length === 0 ? undefined : filtrados.length}
            description="Donos das plantas e quantas plantas cada um tem"
          />

          <div className="flex flex-col lg:flex-row gap-3 mb-6 lg:items-start">
            <div className="flex-1">
              <BaseFilters
                filters={filtros}
                config={filterConfig}
                onFilterChange={(novos: Partial<typeof inicial>) => setFiltros((f) => ({ ...f, ...novos, page: 1 }))}
              />
            </div>
            <BotaoAtualizar onClick={() => void carregar()} carregando={carregando} />
          </div>

          <div className="sm:flex-1 sm:min-h-64">
            <BaseTable
              data={pagina}
              columns={colunas}
              pagination={pagination}
              loading={carregando}
              onPageChange={(page) => setFiltros((f) => ({ ...f, page }))}
              onLimitChange={(limit) => setFiltros((f) => ({ ...f, limit, page: 1 }))}
              onView={(p) => setAberto(p)}
              customActions={[
                {
                  key: 'ver_plantas',
                  label: 'Ver plantas',
                  icon: <Factory className="h-4 w-4" />,
                  handler: (p) => navigate(`/cadastros/plantas?proprietarioId=${p.id.trim()}`),
                },
                {
                  key: 'ver_instalacoes',
                  label: 'Ver instalações',
                  icon: <MapPin className="h-4 w-4" />,
                  handler: (p) => navigate(`/ativos/instalacoes?proprietarioId=${p.id.trim()}`),
                },
              ]}
              error={erro && lista.length === 0 ? erro : undefined}
              onRetry={() => void carregar()}
              emptyMessage={
                filtros.search
                  ? `Nenhum proprietário encontrado para "${filtros.search}".`
                  : 'Nenhum proprietário cadastrado.'
              }
              emptyDescription={filtros.search ? undefined : 'O proprietário é cadastrado em Usuários e permissões.'}
              emptyIcon={<Briefcase className="h-8 w-8 text-muted-foreground/50" />}
              emptyAction={
                filtros.search ? (
                  <button type="button" className="btn-minimal-outline" onClick={() => setFiltros((f) => ({ ...f, search: '', page: 1 }))}>
                    Limpar busca
                  </button>
                ) : undefined
              }
            />
          </div>
        </div>
      </Layout.Main>
      <FichaProprietario p={aberto} onFechar={() => setAberto(null)} />
    </Layout>
  );
}
