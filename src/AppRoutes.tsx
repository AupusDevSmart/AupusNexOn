import { FeatureWrapper } from "@/components/common/FeatureWrapper";
import { AppTemplate } from "@/pages/AppTemplate";
import { Settings } from "@/pages/settings";
import { createBrowserRouter, Navigate, useLocation, type RouteObject } from "react-router-dom";
import { ErroDeRota } from "@/components/erro-de-rota";
import { DashboardPage } from "./pages/dashboard";
import { LoginPage } from "@/pages/login/LoginPage";
import { EsqueciSenhaPage } from "@/pages/esqueci-senha/EsqueciSenhaPage";
import { RedefinirSenhaPage } from "@/pages/redefinir-senha/RedefinirSenhaPage";
import { useUserStore } from "@/store/useUserStore";

// Paginas do nucleo (src/core, antes o pacote @aupus/shared-pages)
import {
  EquipamentosPage,
  PlantasPage,
  ConcessionariasPage,
} from "@/core";

// Lazy load para evitar problemas de import
import { lazy, Suspense } from "react";
import { SinopticoSkeleton } from "@/features/supervisorio/sinoptico/components/SinopticoSkeleton";
import { PaginaSkeleton } from "@/components/common/PaginaSkeleton";

function RedirecionaEventos() {
  const { search, state } = useLocation();
  return <Navigate to={`/eventos${search}`} state={state} replace />;
}

/**
 * Componente de rota protegida
 * Verifica se o usuário está autenticado antes de renderizar
 */
function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user } = useUserStore();

  if (!user?.id) {
    const currentPath = window.location.pathname;
    return <Navigate to={`/login?redirectTo=${currentPath}`} replace />;
  }

  return <>{children}</>;
}

/**
 * Guarda de rota por permission Spatie.
 * Bloqueia acesso direto via URL a quem nao possui a permission (o menu ja
 * esconde o link via useFilteredNavigationLinks, mas a URL precisa ser barrada).
 * Subscreve `acessivel` para reavaliar quando as permissions mudam.
 */
function RequirePermission({
  permission,
  children,
}: {
  permission: string;
  children: React.ReactNode;
}) {
  const acessivel = useUserStore((state) => state.acessivel);
  const allowed = Array.isArray(acessivel) && acessivel.includes(permission);

  if (!allowed) {
    return <Navigate to="/dashboard" replace />;
  }

  return <>{children}</>;
}

/**
 * Barra rotas de gestão para o CLIENTE (proprietário), que por ora só monitora.
 * Esconder o menu não basta — a URL precisa redirecionar. Ajuste part-by-part.
 */
function RequireNotCliente({ children }: { children: React.ReactNode }) {
  // NEXON-20: proprietário e operador (papéis não globais) só monitoram.
  const isCliente = useUserStore((state) => !state.capacidades?.global);
  if (isCliente) {
    return <Navigate to="/dashboard" replace />;
  }
  return <>{children}</>;
}

/**
 * Tela de usuários: quem cadastra alguém (NEXON-20, seção 3). O proprietário
 * entra para cadastrar e dar acesso aos operadores dele (PER-10); o operador não.
 */
function RequireCadastraUsuario({ children }: { children: React.ReactNode }) {
  const podeCadastrar = useUserStore((state) => state.capacidades?.cadastra?.length > 0);
  if (!podeCadastrar) {
    return <Navigate to="/dashboard" replace />;
  }
  return <>{children}</>;
}

const CadastroUnidadesPage = lazy(() =>
  import("@/pages/supervisorio/cadastro-unidades").then((module) => ({
    default: module.CadastroUnidadesPage,
  }))
);

// ✅ Lazy load para Logs de Eventos
const LogsEventosPage = lazy(() =>
  import("@/pages/logs-eventos").then((module) => ({
    default: module.LogsEventosPage,
  }))
);

const DemoMqttPage = lazy(() =>
  import("@/pages/supervisorio/demo-mqtt").then((module) => ({
    default: module.default,
  }))
);

const SinopticoPage = lazy(() =>
  import("@/pages/supervisorio/sinoptico-ativo").then((module) => ({
    default: module.SinopticoAtivoPage,
  }))
);

const SelecionarUnidadePage = lazy(() =>
  import("@/pages/supervisorio/selecionar-unidade").then((module) => ({
    default: module.SelecionarUnidadePage,
  }))
);

// Histórico de eventos (NEXON-203): comandos, paradas e alarmes de todos os equipamentos
const HistoricoEventosPage = lazy(() =>
  import("@/features/historico-eventos/HistoricoEventosPage").then((module) => ({
    default: module.HistoricoEventosPage,
  }))
);

// NEXON-219: análise do trip (oscilografia do relé)
const AnaliseTripPage = lazy(() => import("@/features/oscilografias/AnaliseTripPage"));

const RelatoriosPage = lazy(() => import("@/features/relatorios/RelatoriosPage"));
// NEXON-33: folhas A4 do relatório de operação, sem o layout do app, para "Salvar como PDF".
const ImprimirRelatorioOperacaoPage = lazy(() => import("@/features/relatorios/operacao/ImprimirRelatorioOperacaoPage"));
const ChamadosPage = lazy(() => import("@/features/chamados/ChamadosPage"));
// NEXON-21: Ativos › Proprietários e Ativos › Instalações
const ProprietariosPage = lazy(() => import("@/features/ativos/ProprietariosPage"));
const ContaUsuariosPage = lazy(() => import("@/features/usuarios-conta/ContaUsuariosPage"));
const InstalacoesPage = lazy(() => import("@/features/ativos/InstalacoesPage"));


// Paginas do nucleo, importadas no topo do arquivo

const CadastroRegrasLogsPage = lazy(() =>
  import("@/pages/cadastros/regras-logs")
);
const ConfiguracoesNotificacoesPage = lazy(() => import("@/pages/configuracoes/notificacoes"));
const ConfiguracoesAparelhosPage = lazy(() => import("@/pages/configuracoes/aparelhos"));

const CadastroIotCatalogPage = lazy(() =>
  import("@/pages/cadastros/iot-catalog")
);

const CadastroTonsPage = lazy(() =>
  import("@/pages/cadastros/tons")
);

const CadastroGeracaoFvPage = lazy(() =>
  import("@/pages/cadastros/geracao-fv")
);

const LogsMqttPage = lazy(() =>
  import("@/pages/logs/logs-mqtt")
);

// ✅ Lazy load para Design System Test Page
const DesignSystemTestPage = lazy(() =>
  import("@/pages/DesignSystemTest").then((module) => ({
    default: module.DesignSystemTest,
  }))
);

// NEXON-41: toda rota de topo ganha errorElement, para nenhum erro cair na tela crua do React Router.
const comErroDeRota = (rotas: RouteObject[]): RouteObject[] =>
  rotas.map((r) => ({ errorElement: <ErroDeRota />, ...r }) as RouteObject);

export const appRoutes = createBrowserRouter(comErroDeRota([
  // ✅ Rota pública de login
  {
    path: "/login",
    element: <LoginPage />,
  },

  // ✅ Rotas públicas de redefinição de senha
  {
    path: "/esqueci-senha",
    element: <EsqueciSenhaPage />,
  },
  {
    path: "/redefinir-senha",
    element: <RedefinirSenhaPage />,
  },

  {
    path: "/relatorios/operacao/imprimir",
    element: (
      <ProtectedRoute>
        <RequirePermission permission="Monitoramento">
          <Suspense fallback={<PaginaSkeleton />}>
            <ImprimirRelatorioOperacaoPage />
          </Suspense>
        </RequirePermission>
      </ProtectedRoute>
    ),
  },

  // ✅ Rotas protegidas
  {
    path: "/",
    element: (
      <ProtectedRoute>
        <AppTemplate />
      </ProtectedRoute>
    ),
    children: [
      {
        index: true,
        element: <Navigate to="/dashboard" replace />,
      },
      {
        path: "dashboard",
        element: (
          <FeatureWrapper feature="Dashboard">
            <DashboardPage />
          </FeatureWrapper>
        ),
      },
      // {
      //   path: "scada",
      //   element: (
      //     <FeatureWrapper feature="SCADA">
      //       <ScadaPage />
      //     </FeatureWrapper>
      //   ),
      // },
      {
        path: "configuracoes/perfil",
        index: true,
        element: (
          <FeatureWrapper feature="Configuracoes">
            <Settings />
          </FeatureWrapper>
        ),
      },
      // {
      //   path: "financeiro/contas-a-pagar",
      //   index: true,
      //   element: (
      //     <FeatureWrapper feature="Financeiro">
      //       <ContasAPagarPage />
      //     </FeatureWrapper>
      //   ),
      // },
      // {
      //   path: "financeiro/contas-a-receber",
      //   index: true,
      //   element: (
      //     <FeatureWrapper feature="Financeiro">
      //       <ContasAReceberPage />
      //     </FeatureWrapper>
      //   ),
      // },
      // {
      //   path: "financeiro/cadastrar-despesa",
      //   index: true,
      //   element: (
      //     <FeatureWrapper feature="Financeiro">
      //       <CadastrarDespesaPage />
      //     </FeatureWrapper>
      //   ),
      // },
      // {
      //   path: "financeiro/cadastrar-receita",
      //   index: true,
      //   element: (
      //     <FeatureWrapper feature="Financeiro">
      //       <CadastrarReceitaPage />
      //     </FeatureWrapper>
      //   ),
      // },
      // {
      //   path: "financeiro/fluxo-caixa",
      //   index: true,
      //   element: (
      //     <FeatureWrapper feature="Financeiro">
      //       <FluxoDeCaixaPage />
      //     </FeatureWrapper>
      //   ),
      // },
      // {
      //   path: "financeiro/centros-custo",
      //   index: true,
      //   element: (
      //     <FeatureWrapper feature="Financeiro">
      //       <CentrosCustoPage />
      //     </FeatureWrapper>
      //   ),
      // },
      // {
      //   path: "supervisorio/cadastro-unidades",
      //   element: (
      //     <FeatureWrapper feature="supervisorio">
      //       <Suspense fallback={<PaginaSkeleton />}>
      //         <CadastroUnidadesPage />
      //       </Suspense>
      //     </FeatureWrapper>
      //   ),
      // },
      // {
      //   path: "supervisorio/logs-eventos",
      //   element: (
      //     <FeatureWrapper feature="supervisorio">
      //       <Suspense fallback={<PaginaSkeleton />}>
      //         <LogsEventosPage />
      //       </Suspense>
      //     </FeatureWrapper>
      //   ),
      // },
      {
        path: "supervisorio/sinoptico",
        element: (
          <FeatureWrapper feature="supervisorio">
            <Suspense fallback={<PaginaSkeleton />}>
              <SelecionarUnidadePage />
            </Suspense>
          </FeatureWrapper>
        ),
      },
      {
        path: "supervisorio/sinoptico-ativo",
        element: (
          <FeatureWrapper feature="supervisorio">
            <Suspense fallback={<PaginaSkeleton />}>
              <SelecionarUnidadePage />
            </Suspense>
          </FeatureWrapper>
        ),
      },
      {
        path: "supervisorio/sinoptico-ativo/:ativoId",
        element: (
          <FeatureWrapper feature="supervisorio">
            <Suspense fallback={<SinopticoSkeleton />}>
              <SinopticoPage />
            </Suspense>
          </FeatureWrapper>
        ),
      },
      {
        path: "supervisorio/analise-trip/:id",
        element: (
          <FeatureWrapper feature="supervisorio">
            <Suspense fallback={<PaginaSkeleton />}>
              <AnaliseTripPage />
            </Suspense>
          </FeatureWrapper>
        ),
      },
      // Rota antiga sem tela: leva ao sinóptico (NEXON-168).
      {
        path: "supervisorio/iot",
        element: <Navigate to="/supervisorio/sinoptico" replace />,
      },
      // {
      //   path: "supervisorio/demo-mqtt",
      //   element: (
      //     <FeatureWrapper feature="supervisorio">
      //       <Suspense fallback={<PaginaSkeleton />}>
      //         <DemoMqttPage />
      //       </Suspense>
      //     </FeatureWrapper>
      //   ),
      // },
      // ✅ Rotas de Cadastros
      {
        path: "cadastros/usuarios",
        element: (
          <RequireCadastraUsuario>
            <FeatureWrapper feature="Usuarios">
              {/* NEXON-152: gestor vê a conta dele; equipe Aupus, Contas + Todos os usuários */}
              <Suspense fallback={<PaginaSkeleton />}>
                <ContaUsuariosPage />
              </Suspense>
            </FeatureWrapper>
          </RequireCadastraUsuario>
        ),
      },
      {
        path: "ativos/proprietarios",
        element: (
          <RequireNotCliente>
            <RequirePermission permission="plantas.view">
              <Suspense fallback={<PaginaSkeleton />}>
                <ProprietariosPage />
              </Suspense>
            </RequirePermission>
          </RequireNotCliente>
        ),
      },
      {
        path: "ativos/instalacoes",
        element: (
          <RequireNotCliente>
            <RequirePermission permission="unidades.view">
              <Suspense fallback={<PaginaSkeleton />}>
                <InstalacoesPage />
              </Suspense>
            </RequirePermission>
          </RequireNotCliente>
        ),
      },
      {
        path: "cadastros/plantas",
        element: (
          <RequireNotCliente>
            <FeatureWrapper feature="Plantas">
            {/* Subgrupo, demandas e checkboxes de perfil sao detalhe de
                faturamento: o supervisorio precisa deles, o Service nao. */}
            <PlantasPage mostrarTarifacao />
          </FeatureWrapper>
          </RequireNotCliente>
        ),
      },
      {
        path: "cadastros/equipamentos",
        element: (
          <RequireNotCliente>
            <FeatureWrapper feature="Equipamentos">
            <EquipamentosPage mostrarSupervisorio />
          </FeatureWrapper>
          </RequireNotCliente>
        ),
      },
      {
        path: "cadastros/concessionarias",
        element: (
          <RequireNotCliente>
            <FeatureWrapper feature="Concessionarias">
            <ConcessionariasPage />
          </FeatureWrapper>
          </RequireNotCliente>
        ),
      },
      {
        path: "configuracoes/aparelhos",
        element: (
          <Suspense fallback={<PaginaSkeleton />}>
            <ConfiguracoesAparelhosPage />
          </Suspense>
        ),
      },
      {
        path: "configuracoes/notificacoes",
        element: (
          <RequirePermission permission="usuarios.manage">
            <Suspense fallback={<PaginaSkeleton />}>
              <ConfiguracoesNotificacoesPage />
            </Suspense>
          </RequirePermission>
        ),
      },
      {
        path: "cadastros/regras-logs",
        element: (
          <RequirePermission permission="supervisorio.iot_view">
            <Suspense fallback={<PaginaSkeleton />}>
              <CadastroRegrasLogsPage />
            </Suspense>
          </RequirePermission>
        ),
      },
      {
        path: "cadastros/tons",
        element: (
          <RequirePermission permission="equipamentos.iot_catalog">
            <Suspense fallback={<PaginaSkeleton />}>
              <CadastroTonsPage />
            </Suspense>
          </RequirePermission>
        ),
      },
      {
        path: "cadastros/iot-catalog",
        element: (
          <RequirePermission permission="equipamentos.iot_catalog">
            <Suspense fallback={<PaginaSkeleton />}>
              <CadastroIotCatalogPage />
            </Suspense>
          </RequirePermission>
        ),
      },
      {
        path: "supervisorio/eventos-protecao",
        element: (
          <RequirePermission permission="supervisorio.iot_view">
            <Suspense fallback={<PaginaSkeleton />}>
              <HistoricoEventosPage />
            </Suspense>
          </RequirePermission>
        ),
      },
      {
        path: "supervisorio/bdo-ufvs",
        element: (
          <RequirePermission permission="Monitoramento">
            <Suspense fallback={<PaginaSkeleton />}>
              <CadastroGeracaoFvPage />
            </Suspense>
          </RequirePermission>
        ),
      },
      {
        path: "relatorios",
        element: (
          <RequirePermission permission="Monitoramento">
            <Suspense fallback={<PaginaSkeleton />}>
              <RelatoriosPage />
            </Suspense>
          </RequirePermission>
        ),
      },
      {
        path: "chamados",
        element: (
          <Suspense fallback={<PaginaSkeleton />}>
            <ChamadosPage />
          </Suspense>
        ),
      },
      {
        // NEXON-197: a tela "Logs MQTT" virou "Eventos".
        path: "eventos",
        element: (
          <RequirePermission permission="supervisorio.iot_view">
            <Suspense fallback={<PaginaSkeleton />}>
              <LogsMqttPage />
            </Suspense>
          </RequirePermission>
        ),
      },
      {
        // Endereço antigo (favoritos, links salvos): vai para /eventos mantendo filtro e estado.
        path: "logs/logs-mqtt",
        element: <RedirecionaEventos />,
      },
      // ✅ Design System Test Page (Para visualizar componentes minimalistas)
      // {
      //   path: "design-system-test",
      //   element: (
      //     <Suspense fallback={<PaginaSkeleton />}>
      //       <DesignSystemTestPage />
      //     </Suspense>
      //   ),
      // },
    ],
  },

  // ✅ Rota 404 - Redireciona para login
  {
    path: "*",
    element: <Navigate to="/login" replace />,
  },
]));
