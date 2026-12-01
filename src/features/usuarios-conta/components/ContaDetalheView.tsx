import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Pencil, Plus, RefreshCw } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { TitleCard } from '@/core/components/common/title-card';
import { AcessoOperadorSheet, type OperadorBasico } from '@/core/features/usuarios/components/acesso-operador/AcessoOperadorSheet';
import { toast } from '@/core/hooks/use-toast';
import { useUserStore } from '@/store/useUserStore';
import { useContaDetalhe } from '../hooks/useContas';
import type { MembroDaConta, PapelNovoMembro } from '../types';
import { MembrosTabela, PARAMS_MEMBROS } from './MembrosTabela';
import { NovoUsuarioDialog } from './NovoUsuarioDialog';
import { EditarContaDialog, PlantasAdminDialog, RemoverMembroDialog } from './DialogosConta';
import { LinkSenhaDialog } from './LinkSenhaDialog';

type Aba = PapelNovoMembro;
const ABAS: { aba: Aba; rotulo: string }[] = [
  { aba: 'admin', rotulo: 'Administradores' },
  { aba: 'operador', rotulo: 'Operadores' },
  { aba: 'morador', rotulo: 'Moradores' },
];

interface Props {
  contaId: string;
  /** Equipe Aupus: volta para a lista de contas. */
  onVoltar?: () => void;
}

/** Uma conta: quem é você nela e os administradores, operadores e moradores (ADR 0008). */
export function ContaDetalheView({ contaId, onVoltar }: Props) {
  const meuId = useUserStore((s) => s.user?.id?.trim());
  const { detalhe, setDetalhe, carregando, erro, recarregar } = useContaDetalhe(contaId);
  const [params, setParams] = useSearchParams();

  const [novoAberto, setNovoAberto] = useState(false);
  const [editando, setEditando] = useState(false);
  const [plantasDe, setPlantasDe] = useState<MembroDaConta | null>(null);
  const [removendo, setRemovendo] = useState<MembroDaConta | null>(null);
  const [linkSenha, setLinkSenha] = useState<MembroDaConta | null>(null);
  const [acesso, setAcesso] = useState<{ operador: OperadorBasico; novo: boolean } | null>(null);

  // Titular e equipe Aupus podem tudo na conta; o Administrador, só operadores e moradores.
  const comoTitular = !!detalhe && detalhe.meu_papel !== 'admin_conta';
  const temCarregador = !!detalhe?.plantas.some((p) => p.carregador);

  const abas = useMemo(
    () =>
      ABAS.filter(({ aba }) => {
        if (aba === 'admin') return comoTitular;
        if (aba === 'morador') return temCarregador || !!detalhe?.membros.some((m) => m.papel === 'morador');
        return true;
      }),
    [comoTitular, temCarregador, detalhe],
  );

  const pedida = params.get('membros') as Aba | null;
  const aba: Aba = abas.some((a) => a.aba === pedida) ? (pedida as Aba) : 'operador';
  const irPara = (nova: Aba) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        // Cada aba volta para a busca e a página que tinha da última vez.
        if (nova !== aba) PARAMS_MEMBROS.forEach((k) => n.delete(k));
        if (nova === 'operador') n.delete('membros');
        else n.set('membros', nova);
        return n;
      },
      { replace: true },
    );

  const porPapel = (papel: Aba) => detalhe?.membros.filter((m) => m.papel === papel) ?? [];
  const titular = detalhe?.membros.find((m) => m.papel === 'titular');

  const descricao = !detalhe
    ? ''
    : detalhe.meu_papel === 'proprietario'
      ? 'Você é o Super usuário desta conta'
      : detalhe.meu_papel === 'admin_conta'
        ? `Você é Administrador desta conta, em ${detalhe.plantas.length} ${detalhe.plantas.length === 1 ? 'planta' : 'plantas'}`
        : `Super usuário: ${titular?.nome ?? 'não encontrado'} · ${detalhe.plantas.length} ${detalhe.plantas.length === 1 ? 'planta' : 'plantas'}`;

  const voltar = onVoltar && (
    <button type="button" onClick={onVoltar} className="mb-2 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="h-4 w-4" />
      Contas
    </button>
  );

  if (erro && !detalhe) {
    return (
      <div className="flex flex-col w-full">
        {voltar}
        <div className="flex flex-col items-center gap-3 rounded-md border border-border p-8 text-center">
          <AlertTriangle className="h-8 w-8 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">{erro}</p>
          <button type="button" className="btn-minimal-outline" onClick={() => void recarregar()}>
            <RefreshCw className="h-4 w-4 mr-2" />
            Tentar de novo
          </button>
        </div>
      </div>
    );
  }

  // Desktop: a tela ocupa a altura e só a tabela da aba rola (NEXON-156).
  return (
    <div className="flex flex-col w-full sm:h-full">
      {voltar}
      <TitleCard
        title={detalhe?.conta.nome || (carregando ? 'Carregando conta...' : 'Conta')}
        description={descricao}
        actions={
          <>
            <button type="button" className="btn-minimal-outline" onClick={() => void recarregar()} disabled={carregando} title="Atualizar">
              <RefreshCw className={`h-4 w-4 ${carregando ? 'animate-spin' : ''}`} />
            </button>
            {comoTitular && (
              <button type="button" className="btn-minimal-outline" onClick={() => setEditando(true)}>
                <Pencil className="h-4 w-4 mr-2" />
                Editar
              </button>
            )}
            {!!detalhe?.pode_cadastrar.length && (
              <button type="button" className="btn-minimal-primary flex-1 sm:flex-none" onClick={() => setNovoAberto(true)}>
                <Plus className="h-4 w-4 mr-2" />
                Novo usuário
              </button>
            )}
          </>
        }
      />

      <Tabs value={aba} onValueChange={(v) => irPara(v as Aba)} className="w-full sm:flex sm:min-h-0 sm:flex-1 sm:flex-col">
        <TabsList className="mb-4">
          {abas.map(({ aba: a, rotulo }) => (
            <TabsTrigger key={a} value={a}>
              {rotulo}
              {detalhe && <span className="ml-1.5 tabular-nums text-muted-foreground">{porPapel(a).length}</span>}
            </TabsTrigger>
          ))}
        </TabsList>
        {abas.map(({ aba: a }) => (
          <TabsContent key={a} value={a} className="mt-0 sm:min-h-0 sm:flex-1">
            <MembrosTabela
              papel={a}
              membros={porPapel(a)}
              plantas={detalhe?.plantas ?? []}
              carregando={carregando && !detalhe}
              podeAlocarAdmin={comoTitular}
              meuId={meuId}
              onPlantas={setPlantasDe}
              onAcesso={(m) => setAcesso({ operador: { id: m.id, nome: m.nome, email: m.email }, novo: false })}
              onRemover={setRemovendo}
              onLinkSenha={setLinkSenha}
            />
          </TabsContent>
        ))}
      </Tabs>

      {detalhe && (
        <>
          <NovoUsuarioDialog
            aberto={novoAberto}
            contaId={detalhe.conta.id}
            podeCadastrar={detalhe.pode_cadastrar}
            plantas={detalhe.plantas}
            papelInicial={aba}
            onFechar={() => setNovoAberto(false)}
            onCriado={(r) => {
              setNovoAberto(false);
              if (r.existente) {
                toast({ title: 'Usuário já existia; foi incluído nesta conta', description: r.email });
              } else {
                toast({ title: 'Usuário cadastrado', description: `A senha foi enviada para ${r.email}.` });
              }
              irPara(r.papel);
              void recarregar();
              if (r.papel === 'operador') setAcesso({ operador: { id: r.id, nome: r.nome, email: r.email }, novo: true });
            }}
          />
          <EditarContaDialog
            conta={editando ? detalhe.conta : null}
            onFechar={() => setEditando(false)}
            onSalvo={(d) => {
              setEditando(false);
              if (d?.conta) setDetalhe(d);
              else void recarregar();
            }}
          />
          <PlantasAdminDialog
            contaId={detalhe.conta.id}
            membro={plantasDe}
            plantas={detalhe.plantas}
            onFechar={() => setPlantasDe(null)}
            onSalvo={() => {
              setPlantasDe(null);
              void recarregar();
            }}
          />
          <LinkSenhaDialog alvo={linkSenha} onFechar={() => setLinkSenha(null)} />
          <RemoverMembroDialog
            contaId={detalhe.conta.id}
            membro={removendo}
            onFechar={() => setRemovendo(null)}
            onRemovido={(d) => {
              setRemovendo(null);
              if (d?.membros) setDetalhe(d);
              else void recarregar();
            }}
          />
        </>
      )}

      <AcessoOperadorSheet
        isOpen={!!acesso}
        operador={acesso?.operador ?? null}
        novo={acesso?.novo}
        onClose={() => {
          setAcesso(null);
          void recarregar();
        }}
      />
    </div>
  );
}
