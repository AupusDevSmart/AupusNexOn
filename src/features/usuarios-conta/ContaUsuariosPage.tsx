import { Building2, Loader2 } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Layout } from '@/core/components/common/Layout';
import { UsuariosPage } from '@/core/features/usuarios/components/UsuariosPage';
import { isGlobal } from '@/store/papeis';
import { useContaDoUsuario, usePapel } from '@/store/useUserStore';
import { ContaDetalheView } from './components/ContaDetalheView';
import { ContasLista } from './components/ContasLista';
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
          <div className="flex w-full justify-center p-10">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div className="flex w-full flex-col items-center gap-3 rounded-md border border-border p-10 text-center">
            <Building2 className="h-8 w-8 text-muted-foreground/60" />
            <p className="text-sm text-muted-foreground">Sua conta ainda não foi criada. Fale com a Aupus.</p>
          </div>
        )}
      </Layout.Main>
    </Layout>
  );
}

function VisaoAupus() {
  const [params, setParams] = useSearchParams();
  const aba = params.get('aba') === 'todos' ? 'todos' : 'contas';
  const contaId = params.get('conta');

  const trocarAba = (nova: string) => setParams(nova === 'todos' ? { aba: 'todos' } : {}, { replace: true });
  const abrirConta = (id: string | null) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        n.delete('membros');
        if (id) n.set('conta', id.trim());
        else n.delete('conta');
        return n;
      },
    );

  return (
    <div className="flex h-full w-full min-w-0 flex-col bg-secondary">
      <div className="px-3 pt-3 sm:px-6">
        <Tabs value={aba} onValueChange={trocarAba}>
          <TabsList>
            <TabsTrigger value="contas">Contas</TabsTrigger>
            <TabsTrigger value="todos">Todos os usuários</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
      <div className="min-h-0 flex-1">
        {aba === 'todos' ? (
          <UsuariosPage />
        ) : (
          <Layout>
            <Layout.Main>
              {contaId ? (
                <ContaDetalheView key={contaId} contaId={contaId} onVoltar={() => abrirConta(null)} />
              ) : (
                <ContasLista onAbrir={abrirConta} />
              )}
            </Layout.Main>
          </Layout>
        )}
      </div>
    </div>
  );
}
