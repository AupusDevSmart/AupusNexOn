import { FileChartColumn } from 'lucide-react';
import { Layout } from '@/components/common/Layout';
import { TitleCard } from '@/components/common/title-card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { BoletimSemanalFvPage } from '@/features/monitoramento-fv/BoletimSemanalFvPage';
import { ConsumoReportPreview } from './consumo/ConsumoReportPreview';
import { ConsumoEnvioConfig } from './consumo/ConsumoEnvioConfig';
import { AbastecimentoReport } from './AbastecimentoReport';
import { RelatorioOperacaoTab } from './operacao/RelatorioOperacaoTab';
import { NotificacoesTab } from './notificacoes/NotificacoesTab';
import { useFiltrosNaUrl } from '@/hooks/useEstadoLembrado';
import { useUserStore } from '@/store/useUserStore';
import { isGlobal } from '@/store/papeis';

/**
 * Área de Relatórios (top-level): Geração (usinas) e Consumo (unidades medidas).
 * NEXON-168: toda aba segue o molde de `molde.tsx` — parâmetros e ações numa barra, prévia
 * num Painel e, quando existe, um Painel separado "Envio automático".
 * Operação (NEXON-33): relatórios mensais A4 de irrigação, geração, consumo e recargas.
 * Geração reusa a página de boletim semanal; Consumo renderiza o componente React
 * de gestão de energia.
 */
export function RelatoriosPage() {
  // Aba aberta na URL (?aba=) e lembrada para a próxima visita.
  const [tela, setTela] = useFiltrosNaUrl('relatorios', { aba: 'geracao' });
  // NEXON-213: Notificações só para admin e analistas (a API também recusa os outros).
  const podeNotificacoes = isGlobal(useUserStore((u) => u.papel));
  const aba = tela.aba === 'notificacoes' && !podeNotificacoes ? 'geracao' : tela.aba;
  return (
    <Layout>
      <Layout.Main>
        <Tabs className="w-full" value={aba} onValueChange={(aba) => setTela({ aba })}>
          <TitleCard
            title="Relatórios"
            icon={FileChartColumn}
            description="Boletins de geração, consumo, abastecimento e operação, em PDF"
            actions={
              <TabsList className="w-full min-w-0 max-w-full overflow-x-auto scrollbar-minimal sm:w-auto">
                <TabsTrigger value="geracao">Geração</TabsTrigger>
                <TabsTrigger value="consumo">Consumo</TabsTrigger>
                <TabsTrigger value="abastecimento">Abastecimento</TabsTrigger>
                <TabsTrigger value="operacao">Operação</TabsTrigger>
                {podeNotificacoes && <TabsTrigger value="notificacoes">Notificações</TabsTrigger>}
              </TabsList>
            }
          />
          <TabsContent value="geracao"><BoletimSemanalFvPage /></TabsContent>
          <TabsContent value="consumo">
            <div className="space-y-6">
              <ConsumoReportPreview />
              <ConsumoEnvioConfig />
            </div>
          </TabsContent>
          <TabsContent value="abastecimento"><AbastecimentoReport /></TabsContent>
          <TabsContent value="operacao"><RelatorioOperacaoTab /></TabsContent>
          {podeNotificacoes && <TabsContent value="notificacoes"><NotificacoesTab /></TabsContent>}
        </Tabs>
      </Layout.Main>
    </Layout>
  );
}

export default RelatoriosPage;
