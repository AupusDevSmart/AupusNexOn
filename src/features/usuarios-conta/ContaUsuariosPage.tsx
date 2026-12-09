import { Building2 } from 'lucide-react';
import { EstadoVazio } from '@/core/components/common/padrao';
import { Skeleton } from '@/core/components/ui/skeleton';
import { useSearchParams } from 'react-router-dom';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Layout } from '@/core/components/common/Layout';
import { UsuariosPage } from '@/core/features/usuarios/components/UsuariosPage';
import { isGlobal } from '@/store/papeis';
import { useContaDoUsuario, usePapel } from '@/store/useUserStore';
import { ContaDetalheView } from './components/ContaDetalheView';
import { ContasLista } from './components/ContasLista';
import { PARAMS_MEMBROS } from './components/MembrosTabela';
import { useContas } from './hooks/useContas';

/**
 * Cadastros › Usuários (NEXON-152, ADR 0008).
 *
 * - Gestor da conta (proprietário = super usuário, ou Administrador): abre
 *   direto a conta dele, com administradores, operadores e moradores.
 * - Equipe Aupus: aba Contas (todas, abre uma no mesmo lugar com `?conta=`) e
 *   aba Todos os usuários (a tela antiga, onde se cadastram proprietários e
 *   analistas).
 */
export default function ContaUsuariosPage() {
  const papel = usePapel();
  return isGlobal(papel) ? <VisaoAupus /> : <VisaoGestor />;
}

function VisaoGestor() {
  const conta = useContaDoUsuario();
  // Sessão salva antes da conta existir no /auth/me: acha pela lista (só vem a dele).
  const { contas, carregando } = useContas(!conta);
  const contaId = conta?.id ?? contas[0]?.id ?? null;

  return (
    <Layout>
      <Layout.Main>
        {contaId ? (
          <ContaDetalheView contaId={contaId} />
        ) : carregando ? (
          <div className="flex w-full flex-col gap-4" aria-busy="true">
            <Skeleton className="h-8 w-64" />
            <Skeleton className="h-4 w-80 max-w-full" />
            <Skeleton className="h-9 w-72 max-w-full" />
            <Skeleton className="h-64 w-full" />
          </div>
        ) : (
          <EstadoVazio
            variante="pagina"
            icone={Building2}
            titulo="O cadastro de usuários ainda não foi liberado"
            descricao="Fale com a Aupus para liberar o cadastro dos seus usuários."
            className="w-full"
          />
        )}
      </Layout.Main>
    </Layout>
  );
}

function VisaoAupus() {
  const [params, setParams] = useSearchParams();
  const aba = params.get('aba') === 'todos' ? 'todos' : 'contas';
  const contaId = params.get('conta');

  // Trocar de aba limpa a URL; cada aba volta com a busca e a página que tinha (NEXON-156).
  const trocarAba = (nova: string) => setParams(nova === 'todos' ? { aba: 'todos' } : {}, { replace: true });
  // Abrir uma conta mantém busca e página da lista no endereço: o "voltar" (botão ou
  // navegador) cai no mesmo lugar.
  const abrirConta = (id: string | null) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        n.delete('membros');
        PARAMS_MEMBROS.forEach((k) => n.delete(k));
        if (id) n.set('conta', id.trim());
        else n.delete('conta');
        return n;
      },
    );

  const abas = (
    <TabsList>
      <TabsTrigger value="contas">Proprietários</TabsTrigger>
      <TabsTrigger value="todos">Todos os usuários</TabsTrigger>
    </TabsList>
  );

  // Padrão de tela: com abas, o <Tabs> envolve o cabeçalho e as abas vão nas ações do TitleCard.
  return (
    <Tabs value={aba} onValueChange={trocarAba} className="h-full w-full">
      {aba === 'todos' ? (
        <UsuariosPage abas={abas} />
      ) : (
        <Layout>
          <Layout.Main>
            {contaId ? (
              <ContaDetalheView key={contaId} contaId={contaId} onVoltar={() => abrirConta(null)} />
            ) : (
              <ContasLista onAbrir={abrirConta} abas={abas} />
            )}
          </Layout.Main>
        </Layout>
      )}
    </Tabs>
  );
}
