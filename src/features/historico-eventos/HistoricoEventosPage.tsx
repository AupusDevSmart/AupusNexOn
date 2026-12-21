import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Activity, History, OctagonX, TriangleAlert, WifiOff, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Layout } from '@/components/common/Layout';
import { TitleCard } from '@/components/common/title-card';
import { BaseTable } from '@/core/components/common/base-table/BaseTable';
import { Kpi, KpiFaixa } from '@/core/components/common/padrao';
import type { TableColumn } from '@/core/types/base';
import type { EventoHistorico } from '@/services/historico-eventos.services';
import { DetalheEvento, EtiquetaEvento, IconeEvento, SeloConfirmacao } from './EventoPartes';
import { dataHoraCurta } from './historico';
import { useHistoricoEventos, useResumoEventos } from './useHistoricoEventos';

/** Eventos por leitura ("Carregar mais" traz mais esse tanto). */
const POR_PAGINA = 50;

const colunas: TableColumn<EventoHistorico>[] = [
  {
    key: 'em',
    label: 'Data/hora',
    className: 'w-[120px]',
    render: (e) => (
      <time dateTime={e.em} className="whitespace-nowrap text-sm tabular-nums text-muted-foreground">{dataHoraCurta(e.em)}</time>
    ),
  },
  {
    key: 'equipamento',
    label: 'Equipamento',
    render: (e) => (
      <div className="min-w-0">
        <div className="font-medium text-foreground">{e.equipamento.nome}</div>
        {e.equipamento.local && <div className="truncate text-xs text-muted-foreground">{e.equipamento.local}</div>}
      </div>
    ),
  },
  {
    key: 'titulo',
    label: 'Evento',
    primaryOnMobile: true,
    render: (e) => (
      <div className="flex min-w-0 items-center gap-3">
        <IconeEvento evento={e} />
        <div className="flex min-w-0 flex-col items-start gap-1">
          <span className="font-semibold leading-snug text-foreground">{e.titulo}</span>
          <EtiquetaEvento evento={e} />
        </div>
      </div>
    ),
  },
  {
    key: 'origem',
    label: 'Origem',
    render: (e) => <span className="text-sm text-muted-foreground">{e.origem}</span>,
  },
  {
    key: 'confirmacao',
    label: 'Confirmação',
    className: 'w-[170px]',
    render: (e) => <SeloConfirmacao evento={e} />,
  },
];

/**
 * Histórico de eventos (NEXON-203): o que aconteceu em todos os equipamentos que a pessoa vê,
 * já em linguagem do operador (a API manda o texto pronto). A seta da linha abre a linha do
 * tempo, o resumo e o chamado. Recarrega sozinha a cada 30 s; "Carregar mais" segue o cursor.
 */
export function HistoricoEventosPage() {
  // "Ver todos" dos modais abre a tela já filtrada pelo equipamento.
  const [params, setParams] = useSearchParams();
  const filtro = params.get('equipamentoId')?.trim() || undefined;
  const { eventos, proximo, erro, carregandoMais, carregar, verMais } = useHistoricoEventos({ equipamentoId: filtro, porPagina: POR_PAGINA });
  const { resumo, erro: erroResumo } = useResumoEventos();
  // Por id do evento: a linha aberta continua aberta depois da recarga.
  const [aberto, setAberto] = useState<string | null>(null);

  const carregandoResumo = resumo == null && !erroResumo;
  const n = (v: number | undefined) => v ?? '—';

  return (
    <Layout>
      <Layout.Main>
        <div className="flex w-full flex-col sm:h-full">
          <TitleCard
            title="Histórico de eventos"
            description="Comandos, paradas e alarmes dos equipamentos, do mais recente para o mais antigo."
            icon={History}
          />

          <KpiFaixa colunas={4}>
            <Kpi rotulo="Eventos hoje" icone={Activity} valor={n(resumo?.eventos_hoje)} carregando={carregandoResumo} />
            <Kpi
              rotulo="Paradas automáticas hoje"
              icone={OctagonX}
              valor={n(resumo?.paradas_automaticas_hoje)}
              carregando={carregandoResumo}
              tom={resumo?.paradas_automaticas_hoje ? 'perigo' : undefined}
            />
            <Kpi
              rotulo="Comandos sem confirmação"
              icone={TriangleAlert}
              valor={n(resumo?.comandos_sem_confirmacao_hoje)}
              carregando={carregandoResumo}
              tom={resumo?.comandos_sem_confirmacao_hoje ? 'aviso' : undefined}
              detalhe="hoje"
            />
            <Kpi
              rotulo="Sem comunicação agora"
              icone={WifiOff}
              valor={n(resumo?.sem_comunicacao_agora)}
              carregando={carregandoResumo}
              tom={resumo?.sem_comunicacao_agora ? 'perigo' : undefined}
            />
          </KpiFaixa>

          <div className="flex flex-col gap-3 sm:min-h-64 sm:flex-1">
            {filtro && (
              <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground sm:shrink-0">
                <span>Mostrando só <b className="text-foreground">{eventos?.[0]?.equipamento.nome ?? 'um equipamento'}</b></span>
                <Button type="button" variant="outline" size="sm" onClick={() => setParams({}, { replace: true })}>
                  <X className="mr-1 h-4 w-4" aria-hidden /> Ver todos os equipamentos
                </Button>
              </div>
            )}
            <div className="sm:min-h-0 sm:flex-1">
              <BaseTable
                data={eventos ?? []}
                columns={colunas}
                // Sem paginação numerada: a lista cresce com "Carregar mais".
                pagination={{ page: 1, limit: eventos?.length ?? 0, total: eventos?.length ?? 0, totalPages: 1 }}
                onPageChange={() => undefined}
                loading={eventos == null && !erro}
                error={eventos == null && erro ? 'Não foi possível carregar o histórico.' : undefined}
                onRetry={() => void carregar()}
                renderExpandedRow={(e) => <DetalheEvento evento={e} className="max-w-3xl px-4 py-3" />}
                expandedRowId={aberto}
                onRowToggle={(e) => setAberto((atual) => (atual === e.id ? null : e.id))}
                expandIconAtEnd
                emptyMessage="Nenhum evento recente"
                emptyDescription="Quando um equipamento receber comando, parar ou der alarme, aparece aqui."
                emptyIcon={<History className="h-8 w-8 text-muted-foreground/50" />}
              />
            </div>
            {/* Sem nada na janela recente ainda dá para buscar mais para trás. */}
            {eventos && proximo && (
              <div className="flex justify-center sm:shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void verMais()}
                  disabled={carregandoMais}
                  className="w-full sm:w-auto"
                >
                  {carregandoMais ? 'Carregando…' : 'Carregar mais'}
                </Button>
              </div>
            )}
          </div>
        </div>
      </Layout.Main>
    </Layout>
  );
}

export default HistoricoEventosPage;
