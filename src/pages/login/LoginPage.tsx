import { LoginForm } from '@/features/login/components/LoginForm/LoginForm';
import { LoginLayout } from '@/features/login/components/LoginBanner/LoginBanner';
import { useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { useUserStore } from '@/store/useUserStore';

/**
 * Página de Login, no mesmo layout do Smart Nexus: painel da marca à
 * esquerda (desktop) e formulário sobre o azul NexON.
 */
export function LoginPage() {
  const [searchParams] = useSearchParams();
  const redirectTo = searchParams.get('redirectTo') || '/dashboard';
  // Só quem JÁ chega logado é mandado direto para o app. O login feito aqui
  // navega pelo useLogin (com cross-fade); reagir ao usuário recém-gravado
  // disparava uma segunda navegação, seca, que fazia a tela piscar.
  const [jaLogado] = useState(() => Boolean(useUserStore.getState().user?.id));
  if (jaLogado) return <Navigate to={redirectTo} replace />;

  return (
    <LoginLayout>
      <LoginForm redirectTo={redirectTo} />
    </LoginLayout>
  );
}
