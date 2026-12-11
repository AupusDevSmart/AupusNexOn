import { useId, useState } from 'react';
import { Expandir } from '@/components/ui/expandir';
import { Skeleton } from '@/core/components/ui/skeleton';
import { cn } from '@/core/lib/utils';
import type { EventoHistorico } from '@/services/historico-eventos.services';
import { Card } from '@/features/supervisorio/v2/components/sheets/equipUi';
import { NX, IcoChevron } from '@/features/supervisorio/v2/components/sheets/nxMock';
import { DetalheEvento, EtiquetaEvento, HoraEvento, SeloConfirmacao } from './EventoPartes';
import { useHistoricoEventos } from './useHistoricoEventos';

/** Quantos eventos o card mostra de cada vez. */
const POR_PAGINA_MODAL = 6;

/**
 * Card "Histórico de eventos" dos modais de equipamento (pivô, disjuntor, inversor) — NEXON-203.
 * Não repete o nome do equipamento (o modal já é dele). Recarrega ao abrir, quando `recarga`
 * muda (comando enviado do modal) e a cada 30 s enquanto o modal está aberto.
 */
export function HistoricoEventosCard({ equipamentoId, recarga }: { equipamentoId: string; recarga?: number }) {
  const { eventos, proximo, erro, carregandoMais, carregar, verMais } = useHistoricoEventos({
    equipamentoId, porPagina: POR_PAGINA_MODAL, recarga,
  });
  // Por id do evento: a linha aberta continua aberta depois da recarga.
  const [abertos, setAbertos] = useState<ReadonlySet<string>>(() => new Set());
  const alternar = (id: string) => setAbertos((atual) => {
    const novo = new Set(atual);
    if (novo.has(id)) novo.delete(id); else novo.add(id);
    return novo;
  });

  return (
    <Card className="overflow-hidden">
      <div className="px-4 py-3">
        <h3 className="text-[15px] font-extrabold">Histórico de eventos</h3>
      </div>

      {eventos == null && !erro ? (
        <div className="flex flex-col gap-3 border-t px-4 py-3" aria-busy="true" aria-label="Carregando o histórico">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-start gap-3">
              <Skeleton className="h-4 w-20" />
              <div className="flex flex-1 flex-col gap-1.5">
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-3 w-1/3" />
              </div>
            </div>
          ))}
        </div>
      ) : eventos == null ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t px-4 py-3 text-sm text-muted-foreground">
          <span>Não foi possível carregar o histórico.</span>
          <button type="button" onClick={() => void carregar()} className="text-[13px] font-bold" style={{ color: NX.acao }}>
            Tentar de novo
          </button>
        </div>
      ) : eventos.length === 0 ? (
        <p className="border-t px-4 py-3 text-sm text-muted-foreground">Nenhum evento nos últimos 30 dias</p>
      ) : (
        <>
          <ul>
            {eventos.map((e) => (
              <LinhaEvento key={e.id} evento={e} aberto={abertos.has(e.id)} onAlternar={() => alternar(e.id)} />
            ))}
          </ul>
          {proximo && (
            <div className="border-t">
              <button
                type="button"
                onClick={() => void verMais()}
                disabled={carregandoMais}
                className="block w-full"
              >
                <span className="block px-4 py-2.5 text-center text-[13px] font-bold" style={{ color: carregandoMais ? NX.mudo : NX.acao }}>
                  {carregandoMais ? 'Carregando…' : 'Ver mais'}
                </span>
              </button>
            </div>
          )}
        </>
      )}
    </Card>
  );
}

function LinhaEvento({ evento, aberto, onAlternar }: { evento: EventoHistorico; aberto: boolean; onAlternar: () => void }) {
  const idDetalhe = useId();
  return (
    <li className="border-t">
      {/* O padding mora no span: dentro do modal `.nx-eq button` zera padding e fundo do botão. */}
      <button
        type="button"
        onClick={onAlternar}
        aria-expanded={aberto}
        aria-controls={aberto ? idDetalhe : undefined}
        className="group block w-full"
      >
        <span className="grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-start gap-x-3 px-4 py-2.5 transition-colors group-hover:bg-muted/40 motion-reduce:transition-none">
          <HoraEvento evento={evento} className="pt-0.5 text-xs" />
          <span className="flex min-w-0 flex-col gap-1">
            <span className="text-sm font-semibold text-foreground">{evento.titulo}</span>
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <EtiquetaEvento evento={evento} />
              <span className="text-xs text-muted-foreground">{evento.origem}</span>
            </span>
          </span>
          <SeloConfirmacao evento={evento} compacto className="pt-0.5" />
          <span
            aria-hidden
            className={cn('pt-1 transition-transform duration-200 motion-reduce:transition-none', !aberto && '-rotate-90')}
          >
            <IcoChevron />
          </span>
        </span>
        <span className="sr-only">{aberto ? 'Recolher detalhes' : 'Ver detalhes'}</span>
      </button>
      <Expandir aberto={aberto}>
        <div id={idDetalhe}>
          <DetalheEvento evento={evento} className="px-4 pb-3 pt-1" />
        </div>
      </Expandir>
    </li>
  );
}
