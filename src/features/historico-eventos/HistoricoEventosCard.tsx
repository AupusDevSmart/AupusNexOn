import { memo, useCallback, useId, useMemo, useState } from 'react';
import { Expandir } from '@/components/ui/expandir';
import { Skeleton } from '@/core/components/ui/skeleton';
import { cn } from '@/core/lib/utils';
import type { EventoHistorico } from '@/services/historico-eventos.services';
import { Card } from '@/features/supervisorio/v2/components/sheets/equipUi';
import { NX, IcoChevron } from '@/features/supervisorio/v2/components/sheets/nxMock';
import { DetalheEvento, IconeEvento, MetaEvento, SeloConfirmacao } from './EventoPartes';
import { agruparPorDia, horaCurta } from './historico';
import { useHistoricoEventos } from './useHistoricoEventos';

/** Quantos eventos o card mostra de cada vez. */
const POR_PAGINA_MODAL = 6;

/**
 * Card "Histórico de eventos" dos modais de equipamento (pivô, disjuntor, inversor) — NEXON-203.
 * Não repete o nome do equipamento (o modal já é dele) e agrupa por dia, para a linha trazer só
 * a hora. Recarrega ao abrir, quando `recarga` muda (comando enviado do modal) e a cada 30 s.
 */
export function HistoricoEventosCard({ equipamentoId, recarga }: { equipamentoId: string; recarga?: number }) {
  const { eventos, proximo, erro, carregandoMais, carregar, verMais } = useHistoricoEventos({
    equipamentoId, porPagina: POR_PAGINA_MODAL, recarga,
  });
  // Por id do evento: a linha aberta continua aberta depois da recarga.
  const [abertos, setAbertos] = useState<ReadonlySet<string>>(() => new Set());
  const alternar = useCallback((id: string) => setAbertos((atual) => {
    const novo = new Set(atual);
    if (novo.has(id)) novo.delete(id); else novo.add(id);
    return novo;
  }), []);
  const grupos = useMemo(() => (eventos ? agruparPorDia(eventos) : []), [eventos]);

  return (
    <Card className="overflow-hidden">
      <h3 className="px-4 pb-2 pt-3 text-[15px] font-extrabold">Histórico de eventos</h3>

      {eventos == null && !erro ? (
        <div className="flex flex-col gap-3 px-4 pb-4 pt-1" aria-busy="true" aria-label="Carregando o histórico">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-3">
              <Skeleton className="h-8 w-8 rounded-full" />
              <div className="flex flex-1 flex-col gap-1.5">
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-3 w-1/3" />
              </div>
            </div>
          ))}
        </div>
      ) : eventos == null ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 pb-3 text-sm text-muted-foreground">
          <span>Não foi possível carregar o histórico.</span>
          <button type="button" onClick={() => void carregar()} className="text-[13px] font-bold" style={{ color: NX.acao }}>
            Tentar de novo
          </button>
        </div>
      ) : eventos.length === 0 ? (
        <p className="px-4 pb-4 text-sm text-muted-foreground">Nenhum evento nos últimos 30 dias.</p>
      ) : (
        <>
          {grupos.map((g) => (
            <section key={g.dia} aria-label={g.rotulo}>
              <h4 className="border-t bg-muted/40 px-4 py-1.5 text-xs font-semibold text-muted-foreground">{g.rotulo}</h4>
              <ul>
                {g.eventos.map((e, i) => (
                  <LinhaEvento key={e.id} evento={e} aberto={abertos.has(e.id)} onAlternar={alternar} primeira={i === 0} />
                ))}
              </ul>
            </section>
          ))}
          {proximo && (
            <button type="button" onClick={() => void verMais()} disabled={carregandoMais} className="block w-full border-t">
              <span className="block px-4 py-2.5 text-center text-[13px] font-bold" style={{ color: carregandoMais ? NX.mudo : NX.acao }}>
                {carregandoMais ? 'Carregando…' : 'Ver mais'}
              </span>
            </button>
          )}
        </>
      )}
    </Card>
  );
}

/** Memorizada: a recarga de 30 s só redesenha a linha cujo evento mudou. */
const LinhaEvento = memo(function LinhaEvento({ evento, aberto, onAlternar, primeira }: {
  evento: EventoHistorico; aberto: boolean; onAlternar: (id: string) => void; primeira: boolean;
}) {
  const idDetalhe = useId();
  return (
    <li className={cn(!primeira && 'border-t border-border/60')}>
      {/* O padding mora no span: dentro do modal `.nx-eq button` zera padding e fundo do botão. */}
      <button
        type="button"
        onClick={() => onAlternar(evento.id)}
        aria-expanded={aberto}
        aria-controls={aberto ? idDetalhe : undefined}
        className="group block w-full text-left"
      >
        <span className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 px-4 py-2.5 transition-colors group-hover:bg-muted/40 motion-reduce:transition-none">
          <IconeEvento evento={evento} />
          <span className="flex min-w-0 flex-col gap-1">
            <span className="text-sm font-semibold leading-snug text-foreground">{evento.titulo}</span>
            <MetaEvento evento={evento} />
          </span>
          <span className="flex items-center gap-2 self-start pt-0.5">
            <span className="flex flex-col items-end gap-1">
              <time dateTime={evento.em} className="text-xs tabular-nums text-muted-foreground">{horaCurta(evento.em)}</time>
              <SeloConfirmacao evento={evento} />
            </span>
            <span aria-hidden className={cn('transition-transform duration-200 motion-reduce:transition-none', !aberto && '-rotate-90')}>
              <IcoChevron />
            </span>
          </span>
        </span>
        <span className="sr-only">{aberto ? 'Recolher detalhes' : 'Ver detalhes'}</span>
      </button>
      <Expandir aberto={aberto}>
        <div id={idDetalhe}>
          <DetalheEvento evento={evento} className="pb-4 pl-4 pr-4 pt-1 sm:pl-[3.25rem]" />
        </div>
      </Expandir>
    </li>
  );
});
