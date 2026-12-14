import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Factory, KeyRound, Pencil, Plus, ShieldCheck, UserCog, Users, Home } from 'lucide-react';
import { BotaoAtualizar, EstadoErro, Kpi, KpiFaixa } from '@/core/components/common/padrao';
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
      ? 'Você é o proprietário'
      : detalhe.meu_papel === 'admin_conta'
        ? `Você é Administrador em ${detalhe.plantas.length} ${detalhe.plantas.length === 1 ? 'planta' : 'plantas'}`
        : `Acesso: ${titular?.email ?? titular?.nome ?? 'não encontrado'} · ${detalhe.plantas.length} ${detalhe.plantas.length === 1 ? 'planta' : 'plantas'}`;

  // Esqueleto em <span>: o título fica dentro de <h1>/<span>, onde <div> não pode entrar.
  const esqueleto = (largura: string, altura: string) => (
    <span aria-hidden className={`inline-block max-w-full animate-pulse rounded-md bg-primary/10 align-middle ${altura} ${largura}`} />
  );
  const titulo = detalhe?.conta.nome || (carregando ? esqueleto('w-56', 'h-7') : 'Proprietário');
  const icone = onVoltar ? undefined : Users;

  if (erro && !detalhe) {
    return (
      <div className="flex flex-col w-full">
        <TitleCard title="Proprietário" icon={icone} onBack={onVoltar} backLabel="Voltar para proprietários" />
        <div className="rounded-md border bg-card">
          <EstadoErro mensagem="Não foi possível carregar o proprietário." detalhe={erro} onTentarDeNovo={() => void recarregar()} />
        </div>
      </div>
    );
  }

  const semEquipamento = porPapel('operador').filter((m) => m.equipamentos === 0).length;
  const temAba = (a: Aba) => abas.some((x) => x.aba === a);

  // Desktop: a tela ocupa a altura e só a tabela da aba rola (NEXON-156).
  return (
    <div className="flex flex-col w-full sm:h-full">
      <TitleCard
        title={titulo}
        icon={icone}
        onBack={onVoltar}
        backLabel="Voltar para proprietários"
        description={carregando && !detalhe ? esqueleto('w-72', 'h-4') : descricao}
        actions={
          <>
            <BotaoAtualizar onClick={() => void recarregar()} carregando={carregando} />
            {comoTitular && (
              <button type="button" className="btn-minimal-outline" onClick={() => setEditando(true)}>
                <Pencil className="h-4 w-4 mr-2" />
                Editar
              </button>
            )}
            {!!detalhe?.pode_cadastrar.length && (
              <button type="button" className="btn-minimal-primary flex-1 sm:flex-none" onClick={() => setNovoAberto(true)}>
                <Plus className="h-4 w-4 mr-2" />
                Adicionar usuário
              </button>
            )}
          </>
        }
      />

      <KpiFaixa colunas={temAba('morador') ? 5 : 4}>
        <Kpi rotulo="Plantas" icone={Factory} valor={detalhe?.plantas.length} carregando={!detalhe && carregando} />
        {temAba('admin') ? (
          <Kpi
            rotulo="Administradores"
            icone={ShieldCheck}
            valor={porPapel('admin').length}
            carregando={!detalhe && carregando}
            onClick={() => irPara('admin')}
            ativo={aba === 'admin'}
          />
        ) : null}
        <Kpi
          rotulo="Operadores"
          icone={UserCog}
          valor={porPapel('operador').length}
          carregando={!detalhe && carregando}
          onClick={() => irPara('operador')}
          ativo={aba === 'operador'}
        />
        {temAba('morador') ? (
          <Kpi
            rotulo="Moradores"
            icone={Home}
            valor={porPapel('morador').length}
            carregando={!detalhe && carregando}
            onClick={() => irPara('morador')}
            ativo={aba === 'morador'}
          />
        ) : null}
        <Kpi
          rotulo="Operadores sem equipamento"
          icone={KeyRound}
          valor={semEquipamento}
          tom={semEquipamento > 0 ? 'aviso' : undefined}
          detalhe={semEquipamento > 0 ? 'Libere o acesso na aba Operadores' : 'Todos com acesso liberado'}
          carregando={!detalhe && carregando}
        />
      </KpiFaixa>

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
                toast({ title: `${r.nome} agora também está neste proprietário`, description: 'Continua entrando com o mesmo e-mail e senha.' });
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
