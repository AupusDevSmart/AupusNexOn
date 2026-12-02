import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AuthService } from '@/services/auth.service';
import { useUserStore } from '@/store/useUserStore';
import { LoginDto } from '@/types/dtos/auth-dto';
import { toast } from 'sonner';
import { sairDaEntrada } from '../components/animacao';

/**
 * Hook para gerenciar o processo de login
 * Encapsula a lógica de autenticação, navegação e atualização do store
 */
export function useLogin() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Sobe a cada falha: o form usa como gatilho do shake, mesmo com a mesma mensagem. */
  const [falhas, setFalhas] = useState(0);
  const navigate = useNavigate();
  const { setUser } = useUserStore();

  /**
   * Realiza login
   * @param credentials Credenciais de login (email e senha)
   * @param redirectTo URL para redirecionar após login (padrão: /dashboard)
   */
  const login = async (credentials: LoginDto, redirectTo: string = '/dashboard') => {
    setIsLoading(true);
    setError(null);

    try {
      // console.log('🔐 [USE LOGIN] Iniciando login...');

      // Chama o serviço de autenticação
      const response = await AuthService.login(credentials);

      // console.log('✅ [USE LOGIN] Login bem-sucedido');
      // console.log('📦 [USE LOGIN] Resposta completa:', response);
      // console.log('📦 [USE LOGIN] response.user:', response.user);
      // console.log('🔐 [USE LOGIN] response.user.roles:', response.user?.roles);
      // console.log('🔐 [USE LOGIN] Tipo de roles:', typeof response.user?.roles, Array.isArray(response.user?.roles) ? 'é array' : 'não é array');
      // console.log('📜 [USE LOGIN] response.user.all_permissions:', response.user?.all_permissions);

      // Verifica se recebeu os dados do usuário
      if (!response.user) {
        throw new Error('Dados do usuário não foram retornados pelo servidor');
      }

      // Extrai permissões (all_permissions pode ser array ou undefined)
      const permissoes = Array.isArray(response.user.all_permissions)
        ? response.user.all_permissions.map((p) => p.name)
        : [];

      // console.log('📜 [USE LOGIN] Permissões extraídas:', permissoes);

      // Atualiza o store com dados do usuário e permissões
      setUser({
        ...response.user,
        acessivel: permissoes,
      } as unknown as Parameters<typeof setUser>[0]);

      // console.log('💾 [USE LOGIN] Usuário salvo no store com roles:', response.user.roles);

      // Exibe mensagem de sucesso
      toast.success('Login realizado com sucesso!', {
        description: `Bem-vindo(a), ${response.user.nome || 'Usuário'}!`,
      });

      // Redireciona sem flash: cross-fade (View Transitions) ou fade de saída.
      // O botão segue carregando até a troca de tela, sem voltar a "Entrar".
      await sairDaEntrada();
      navigate(redirectTo, { replace: true, viewTransition: true });
    } catch (e: unknown) {
      const err = e as { response?: { data?: { error?: { message?: string }; message?: string } }; message?: string };
      console.error('❌ [USE LOGIN] Erro ao fazer login:', err);

      // Extrai mensagem de erro da resposta do backend
      const errorMessage =
        err.response?.data?.error?.message ||  // Formato padrão do backend
        err.response?.data?.message ||          // Formato alternativo
        err.message ||                          // Mensagem do erro
        'Erro ao fazer login. Tente novamente.';

      setError(errorMessage);
      setFalhas((n) => n + 1);
      setIsLoading(false);

      // Exibe toast de erro com a mensagem
      toast.error('Erro ao fazer login', {
        description: errorMessage,
      });
    }
  };

  return {
    login,
    isLoading,
    error,
    falhas,
  };
}
