import { CalendarCheck } from 'lucide-react';
import { Layout } from '@/components/common/Layout';
import { TitleCard } from '@/components/common/title-card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PainelFv } from '@/features/coa/components/painel-fv';
import { ControleSyncFvPage } from './ControleSyncFvPage';
import { GeracaoFvPage } from './GeracaoFvPage';
import { EnvioFvPage } from './EnvioFvPage';
import { useFiltrosNaUrl } from '@/hooks/useEstadoLembrado';
import { cn } from '@/lib/utils';

/**
 * Boletim Diário (BDO) — tela do monitoramento FV no NexON: Painel + Controle de sync + Curadoria, em abas
 * no cabeçalho padrão da tela (título à esquerda, abas à direita, sem gastar uma linha só pras abas).
 * Acesso gateado pela ROTA (RequirePermission="Monitoramento") + BACKEND (assertEditor).
 */
export function MonitoramentoFvPage() {
  // Aba aberta na URL (?aba=) e lembrada para a próxima visita.
  const [tela, setTela] = useFiltrosNaUrl('monitoramento-fv', { aba: 'painel' });
  // Desktop: nas abas com tabela a tela ocupa a altura e só a tabela rola (NEXON-158).
  // Cada aba guarda filtros/página na URL com prefixo próprio (sync*, ajuste*, envio*).
  // O Painel segue com a rolagem da página.
  const alturaAmarrada = tela.aba !== 'painel';
  const conteudo = 'sm:min-h-0 sm:flex-1';
  return (
    <Layout>
      <Layout.Main>
        <Tabs className={cn('w-full', alturaAmarrada && 'sm:flex sm:min-h-0 sm:flex-1 sm:flex-col')} value={tela.aba} onValueChange={(aba) => setTela({ aba })}>
          <TitleCard
            title="Boletim diário (BDO)"
            icon={CalendarCheck}
            description="Geração das usinas, sincronização com as nuvens e envio do boletim"
            actions={
              <TabsList className="w-full min-w-0 max-w-full overflow-x-auto scrollbar-minimal sm:w-auto">
                <TabsTrigger value="painel">Painel</TabsTrigger>
                <TabsTrigger value="controle">Controle de sync</TabsTrigger>
                <TabsTrigger value="curadoria">Ajuste de dados</TabsTrigger>
                <TabsTrigger value="envio">Envio</TabsTrigger>
              </TabsList>
            }
          />
          <TabsContent value="painel"><PainelFv onIrParaSync={() => setTela({ aba: 'controle' })} /></TabsContent>
          <TabsContent value="controle" className={conteudo}><ControleSyncFvPage /></TabsContent>
          <TabsContent value="curadoria" className={conteudo}><GeracaoFvPage /></TabsContent>
          <TabsContent value="envio" className={conteudo}><EnvioFvPage /></TabsContent>
        </Tabs>
      </Layout.Main>
    </Layout>
  );
}

export default MonitoramentoFvPage;
