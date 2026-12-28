import { memo, useCallback, useId, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity } from 'lucide-react';
import { Expandir } from '@/components/ui/expandir';
import { Skeleton } from '@/core/components/ui/skeleton';
import { cn } from '@/core/lib/utils';
import { classeTom } from '@/core/components/common/padrao';
import type { EventoHistorico } from '@/services/historico-eventos.services';
import { Card } from '@/features/supervisorio/v2/components/sheets/equipUi';
import { NX, NX_MONO, IcoChevron } from '@/features/supervisorio/v2/components/sheets/nxMock';
import { DetalheEvento, IconeEvento, MetaEvento, SeloConfirmacao } from './EventoPartes';
import { agruparPorDia, chaveDia, criticidadeDe, diaBrasilia, estadoAtual, horaBrasilia, horaCurta, tomDoMarcador } from './historico';
import { useHistoricoEventos } from './useHistoricoEventos';

/** Quantos eventos o card mostra de cada vez. */
const POR_PAGINA_MODAL = 6;

/**
 * `padrao`: ícone, etiqueta, origem e selo na linha (pivô, inversor).
 * `compacta` (modal do DJ, NEXON-219, mockup web-modal): cabeçalho com relógio verde e seta de
 * recolher; cada linha = data/hora em mono · bolinha pelo `marcador` + título + origem · seta.
 * `estado` (modal do pivô, NEXON-257): a compacta com a bolinha no estado atual («Normalizado · 30 min»,
 * «Ativo · há 12 min») e a criticidade em texto cinza, sem outra bolinha na linha.
 * A seta abre a linha do tempo recuada (hora em mono + texto, protocolo da concessionária em
 * negrito) e o atalho para a análise do trip.
 */
export type VarianteHistorico = 'padrao' | 'compacta' | 'estado';

/**
 * Card "Histórico de eventos" dos modais de equipamento (pivô, disjuntor, inversor) — NEXON-203.
 * Não repete o nome do equipamento (o modal já é dele) e agrupa por dia, para a linha trazer só
 * a hora. Recarrega ao abrir, quando `recarga` muda (comando enviado do modal) e a cada 30 s.
 */
export function HistoricoEventosCard({ equipamentoId, recarga, variante = 'padrao', verTodos }: {
  equipamentoId: string; recarga?: number; variante?: VarianteHistorico;
  /** Compacta: no lugar de «Ver mais», «Ver todos ›» abre o Histórico filtrado pelo equipamento. */
  verTodos?: boolean;
}) {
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

  if (variante !== 'padrao') {
    return (
      <HistoricoCompacto comEstado={variante === 'estado'} eventos={eventos} erro={!!erro} proximo={!!proximo} carregandoMais={carregandoMais}
        onTentar={() => void carregar()} onVerMais={() => void verMais()} abertos={abertos} onAlternar={alternar}
        verTodosUrl={verTodos ? `/supervisorio/eventos-protecao?equipamentoId=${encodeURIComponent(equipamentoId.trim())}` : undefined} />
    );
  }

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

/** "13/12/2026" em Brasília (coluna de data da variante compacta). */
const dataLonga = (iso: string) => {
  const k = chaveDia(iso);
  return k ? k.split('-').reverse().join('/') : '—';
};

/** Variante compacta (modal do DJ): cartão próprio, sem agrupar por dia (a data vai na linha). */
function HistoricoCompacto({ comEstado, eventos, erro, proximo, carregandoMais, onTentar, onVerMais, abertos, onAlternar, verTodosUrl }: {
  comEstado: boolean; eventos: EventoHistorico[] | null; erro: boolean; proximo: boolean; carregandoMais: boolean;
  onTentar: () => void; onVerMais: () => void; abertos: ReadonlySet<string>; onAlternar: (id: string) => void; verTodosUrl?: string;
}) {
  const [recolhido, setRecolhido] = useState(false);
  const minuto = Math.floor(Date.now() / 60_000);
  const idLista = useId();
  return (
    <section aria-label="Histórico de eventos" className="rounded-[14px] border px-4 py-4 sm:px-5" style={{ background: NX.card, borderColor: NX.borda }}>
      <div className="flex items-center gap-3">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={NX.ok} strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" />
        </svg>
        <h3 className="m-0 flex-1 text-base font-extrabold">Histórico de eventos</h3>
        <button type="button" onClick={() => setRecolhido((v) => !v)} aria-expanded={!recolhido} aria-controls={idLista}
          aria-label={recolhido ? 'Mostrar o histórico' : 'Recolher o histórico'}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg">
          <span aria-hidden className={cn('inline-flex transition-transform duration-200 motion-reduce:transition-none', !recolhido && 'rotate-180')}><IcoChevron size={16} /></span>
        </button>
      </div>
      {!recolhido && (
        <div id={idLista} className="mt-2">
          {eventos == null && !erro ? (
            <div className="flex flex-col gap-3 pt-2" aria-busy="true" aria-label="Carregando o histórico">
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex items-center gap-3">
                  <Skeleton className="h-8 w-24" />
                  <div className="flex flex-1 flex-col gap-1.5">
                    <Skeleton className="h-4 w-3/4" />
                    <Skeleton className="h-3 w-1/3" />
                  </div>
                </div>
              ))}
            </div>
          ) : eventos == null ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-2 text-sm" style={{ color: NX.mudo }}>
              <span>Não foi possível carregar o histórico.</span>
              <button type="button" onClick={onTentar} className="text-[13px] font-bold" style={{ color: NX.acao }}>Tentar de novo</button>
            </div>
          ) : eventos.length === 0 ? (
            <p className="m-0 pt-2 text-sm" style={{ color: NX.mudo }}>Nenhum evento nos últimos 30 dias.</p>
          ) : (
            <>
              <ul className="m-0 list-none p-0">
                {eventos.map((e) => (
                  <LinhaCompacta key={e.id} comEstado={comEstado} minuto={comEstado ? minuto : 0} evento={e} aberto={abertos.has(e.id)} onAlternar={onAlternar} />
                ))}
              </ul>
              {verTodosUrl ? (
                <Link to={verTodosUrl} className="flex min-h-11 items-center justify-center text-[13px] font-bold" style={{ borderTop: `1px solid ${NX.linha}`, color: NX.acao }}>
                  Ver todos ›
                </Link>
              ) : proximo && (
                <button type="button" onClick={onVerMais} disabled={carregandoMais} className="block w-full" style={{ borderTop: `1px solid ${NX.linha}` }}>
                  <span className="block py-2.5 text-center text-[13px] font-bold" style={{ color: carregandoMais ? NX.mudo : NX.acao }}>
                    {carregandoMais ? 'Carregando…' : 'Ver mais'}
                  </span>
                </button>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}

/** Texto do passo com o protocolo da concessionária em negrito. */
function TextoPasso({ texto, protocolo }: { texto: string; protocolo?: string | null }) {
  const i = protocolo ? texto.indexOf(protocolo) : -1;
  if (!protocolo || i < 0) return <>{texto}</>;
  return <>{texto.slice(0, i)}<b className="font-bold" style={{ color: NX.texto }}>{protocolo}</b>{texto.slice(i + protocolo.length)}</>;
}

/** Linha da variante compacta (modal do DJ). */
const LinhaCompacta = memo(function LinhaCompacta({ evento, aberto, onAlternar, comEstado }: {
  /** Só para a linha memorizada redesenhar a cada minuto: o «há 12 min» precisa andar. */
  comEstado: boolean; minuto: number; evento: EventoHistorico; aberto: boolean; onAlternar: (id: string) => void;
}) {
  const idDetalhe = useId();
  const estado = estadoAtual(evento);
  const protocolo = evento.chamado?.protocolo?.trim() || null;
  const passos = evento.linha_do_tempo;
  const dia = chaveDia(evento.em);
  const protocoloNosPassos = !!protocolo && passos.some((p) => p.texto.includes(protocolo));
  const resumo = evento.resumo?.length ? evento.resumo.map((r) => `${r.rotulo} ${r.valor}`).join(' · ') : null;
  return (
    <li style={{ borderTop: `1px solid ${NX.linha}` }}>
      <div className="flex items-center gap-3 py-3 sm:gap-3.5">
        <div className="w-[92px] shrink-0 sm:w-32" style={{ fontFamily: NX_MONO }}>
          <time dateTime={evento.em} className="block text-[13px]">{dataLonga(evento.em)}</time>
          <span className="block text-xs" style={{ color: NX.mudo }}>{horaBrasilia(evento.em)}</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-[15px] font-extrabold leading-snug">
            {!comEstado && <span aria-hidden className={cn('nx-tom-ponto h-2 w-2 shrink-0 rounded-full', classeTom(tomDoMarcador(evento)))} />}
            <span className="min-w-0">{evento.titulo}</span>
          </div>
          {comEstado ? (
            <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1.5 text-[13px]" style={{ color: NX.mudo }}>
              <span aria-hidden className={cn('nx-tom-ponto h-2 w-2 shrink-0 rounded-full', classeTom(estado.tom))} />
              {estado.texto && <span style={{ color: NX.texto }}>{estado.texto}</span>}
              <span className="min-w-0">{[estado.texto && '', criticidadeDe(evento.criticidade)?.texto, evento.origem].filter((x) => x != null).join(' · ').trim()}</span>
              <SeloConfirmacao evento={evento} />
            </div>
          ) : (evento.origem || evento.confirmacao) && (
            <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 pl-4 text-[13px]" style={{ color: NX.mudo }}>
              {evento.origem && <span className="min-w-0 truncate">{evento.origem}</span>}
              <SeloConfirmacao evento={evento} />
            </div>
          )}
        </div>
        <button type="button" onClick={() => onAlternar(evento.id)} aria-expanded={aberto} aria-controls={aberto ? idDetalhe : undefined}
          aria-label={aberto ? 'Recolher detalhes do evento' : 'Ver detalhes do evento'}
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center">
          <span aria-hidden className={cn('inline-flex transition-transform duration-200 motion-reduce:transition-none', aberto && 'rotate-180')}><IcoChevron /></span>
        </button>
      </div>
      <Expandir aberto={aberto}>
        <div id={idDetalhe} className="mb-3 ml-1 flex flex-col gap-1 pl-3.5 sm:ml-[142px]" style={{ borderLeft: `2px solid ${NX.borda}` }}>
          {passos.length === 0 && !resumo && !protocolo && <p className="m-0 py-1 text-[13px]" style={{ color: NX.mudo }}>Sem detalhes deste evento.</p>}
          {passos.map((p, i) => (
            <div key={`${p.em}-${i}`} className="flex gap-3 py-[5px] text-[13px]">
              <time dateTime={p.em} className="min-w-16 shrink-0 whitespace-nowrap" style={{ fontFamily: NX_MONO, color: NX.mudo }}>
                {chaveDia(p.em) !== dia && `${diaBrasilia(p.em)} `}{horaBrasilia(p.em)}
              </time>
              <span className="min-w-0 flex-1">
                <TextoPasso texto={p.texto} protocolo={protocolo} />
                {p.quem && <span style={{ color: NX.mudo }}> · {p.quem}</span>}
              </span>
            </div>
          ))}
          {protocolo && !protocoloNosPassos && (
            <div className="flex gap-3 py-[5px] text-[13px]">
              <span className="min-w-16 shrink-0" aria-hidden />
              <span className="min-w-0 flex-1">Protocolo na concessionária · <b className="font-bold" style={{ color: NX.texto }}>{protocolo}</b></span>
            </div>
          )}
          {resumo && <p className="m-0 py-[5px] text-xs" style={{ color: NX.mudo }}>{resumo}</p>}
          {evento.oscilografia_id && (
            <Link
              to={`/supervisorio/analise-trip/${encodeURIComponent(evento.oscilografia_id)}`}
              className="mt-1 inline-flex min-h-8 w-fit items-center gap-1.5 text-[13px] font-bold"
              style={{ color: NX.acao }}
            >
              <Activity className="h-4 w-4" aria-hidden />
              Abrir análise do trip
            </Link>
          )}
        </div>
      </Expandir>
    </li>
  );
});
