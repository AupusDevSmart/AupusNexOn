import { memo, type ReactNode } from 'react';
import {
  CheckCheck, Droplets, Hand, OctagonX, Power, RotateCw, SlidersHorizontal, Ticket, TriangleAlert, WifiOff, ZapOff,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/core/lib/utils';
import { classeTom, type Tom } from '@/core/components/common/padrao';
import type { EventoHistorico } from '@/services/historico-eventos.services';
import {
  chaveDia, criticidadeDe, diaBrasilia, horaBrasilia, seloDe, textoChamado, tomDaEtiqueta, tomDoEvento, tomDoPasso,
} from './historico';

/**
 * Peças de uma linha do Histórico de eventos (NEXON-203), usadas no card dos modais e na
 * tabela da tela geral. Cor só por tom (`nx-tom-*`), nunca hex solto.
 */

/** Ícone pelo tipo de ocorrência; comando de pivô diz se é irrigação ou movimento a seco. */
function iconeDe(e: EventoHistorico): LucideIcon {
  switch (e.categoria) {
    case 'parada_automatica': return OctagonX;
    case 'alarme': return TriangleAlert;
    case 'energia': return ZapOff;
    case 'painel': return Hand;
    case 'comunicacao': return WifiOff;
    default:
      if (e.equipamento.tipo === 'pivo') return e.titulo.startsWith('Irrigação') ? Droplets : e.titulo.startsWith('Movendo') ? RotateCw : Power;
      if (e.equipamento.tipo === 'inversor') return SlidersHorizontal;
      return Power;
  }
}

/** Círculo com o ícone do evento, na cor do resultado. */
export const IconeEvento = memo(function IconeEvento({ evento, className }: { evento: EventoHistorico; className?: string }) {
  const Icone = iconeDe(evento);
  return (
    <span
      aria-hidden
      className={cn('nx-tom-fundo inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border', classeTom(tomDoEvento(evento)), className)}
    >
      <Icone className="h-4 w-4" strokeWidth={2} />
    </span>
  );
});

/** Bolinha da cor do `tom` + texto em cor normal: sem fundo nem borda colorida (NEXON-205). */
function PontoTexto({ tom, children }: { tom: Tom; children: ReactNode }) {
  return (
    <span className={cn('inline-flex max-w-full items-center gap-1.5 text-xs font-medium text-foreground', classeTom(tom))}>
      <span className="nx-tom-ponto h-2 w-2 shrink-0 rounded-full" aria-hidden />
      <span className="truncate">{children}</span>
    </span>
  );
}

/** Etiqueta (bolinha pelo `tom`) e, quando houver, a criticidade ao lado. O motivo fica na linha do tempo. */
export function EtiquetaEvento({ evento, className }: { evento: EventoHistorico; className?: string }) {
  const crit = criticidadeDe(evento.criticidade);
  if (!evento.etiqueta && !crit) return null;
  return (
    <span className={cn('inline-flex max-w-full flex-wrap items-center gap-x-3 gap-y-1', className)}>
      {evento.etiqueta && <PontoTexto tom={tomDaEtiqueta(evento.etiqueta.tom)}>{evento.etiqueta.texto}</PontoTexto>}
      {crit && <PontoTexto tom={crit.tom}>{crit.texto}</PontoTexto>}
    </span>
  );
}

/**
 * Selo de confirmação. Confirmado no tempo é o caso comum e fica só no ícone (texto na dica e
 * para leitor de tela); atrasado e sem confirmação mostram o texto, que é o que pede atenção.
 */
export function SeloConfirmacao({ evento, className }: { evento: EventoHistorico; className?: string }) {
  const selo = seloDe(evento.confirmacao);
  if (!selo) return null;
  const Icone = selo.icone === 'confirmado' ? CheckCheck : TriangleAlert;
  return (
    <span
      className={cn('nx-tom-texto inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium', classeTom(selo.tom), className)}
      title={selo.soIcone ? selo.texto : undefined}
    >
      <Icone className="h-4 w-4 shrink-0" aria-hidden />
      <span className={selo.soIcone ? 'sr-only' : undefined}>{selo.texto}</span>
    </span>
  );
}

/** Etiqueta e origem numa linha só, abaixo do título. */
export function MetaEvento({ evento, className }: { evento: EventoHistorico; className?: string }) {
  return (
    <span className={cn('flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1', className)}>
      <EtiquetaEvento evento={evento} />
      <span className="truncate text-xs text-muted-foreground">{evento.origem}</span>
    </span>
  );
}

/** O que abre na seta: linha do tempo, resumo e chamado. */
export const DetalheEvento = memo(function DetalheEvento({ evento, className }: { evento: EventoHistorico; className?: string }) {
  const dia = chaveDia(evento.em);
  const passos = evento.linha_do_tempo;
  const temResumo = !!evento.resumo?.length;
  if (!passos.length && !temResumo && !evento.chamado) {
    return <p className={cn('text-sm text-muted-foreground', className)}>Sem detalhes deste evento.</p>;
  }
  return (
    <div className={cn('flex flex-col gap-4 text-sm', className)}>
      {passos.length > 0 && (
        <ol aria-label="Linha do tempo">
          {passos.map((p, i) => {
            const tom = tomDoPasso(p.tom);
            const ultimo = i === passos.length - 1;
            return (
              <li key={`${p.em}-${i}`} className={cn('grid grid-cols-[4.25rem_0.75rem_minmax(0,1fr)] gap-x-2.5', tom && classeTom(tom))}>
                <time dateTime={p.em} className="pt-px text-right text-xs tabular-nums text-muted-foreground">
                  {chaveDia(p.em) !== dia && <span className="block">{diaBrasilia(p.em)}</span>}
                  {horaBrasilia(p.em)}
                </time>
                <span aria-hidden className="flex flex-col items-center">
                  <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', tom ? 'nx-tom-ponto' : 'bg-muted-foreground/40')} />
                  {!ultimo && <span className="w-px flex-1 bg-border" />}
                </span>
                <span className={cn('min-w-0', !ultimo && 'pb-2.5', tom ? 'nx-tom-texto font-medium' : 'text-foreground')}>
                  {p.texto}
                  {p.quem && <span className="font-normal text-muted-foreground"> · {p.quem}</span>}
                </span>
              </li>
            );
          })}
        </ol>
      )}
      {temResumo && (
        <dl className="grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-x-4 gap-y-3 border-t pt-3">
          {evento.resumo!.map((r, i) => (
            <div key={`${r.rotulo}-${i}`} className="flex min-w-0 flex-col gap-0.5">
              <dt className="text-xs text-muted-foreground">{r.rotulo}</dt>
              <dd className="font-semibold tabular-nums text-foreground">{r.valor}</dd>
            </div>
          ))}
        </dl>
      )}
      {evento.chamado && (
        <p className="flex items-center gap-2 text-sm">
          <Ticket className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="font-medium text-foreground">{textoChamado(evento.chamado.numero)}</span>
          {evento.chamado.titulo && <span className="min-w-0 truncate text-muted-foreground">{evento.chamado.titulo}</span>}
        </p>
      )}
    </div>
  );
});
