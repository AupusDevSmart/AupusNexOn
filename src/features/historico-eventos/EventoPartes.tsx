import { CheckCheck, TriangleAlert } from 'lucide-react';
import { cn } from '@/core/lib/utils';
import { StatusBadge, classeTom } from '@/core/components/common/padrao';
import type { EventoHistorico } from '@/services/historico-eventos.services';
import {
  criticidadeDe, dataHoraBrasilia, diaBrasilia, horaBrasilia, seloDe, textoChamado, tomDaEtiqueta, tomDoPasso,
} from './historico';

/**
 * Peças de uma linha do Histórico de eventos (NEXON-203), usadas no card dos modais e na
 * tabela da tela geral. Cor só por tom (`nx-tom-*`), nunca hex solto.
 */

/** Etiqueta (cor pelo `tom`) e, quando houver, a criticidade ao lado. */
export function EtiquetaEvento({ evento, className }: { evento: EventoHistorico; className?: string }) {
  const crit = criticidadeDe(evento.criticidade);
  if (!evento.etiqueta && !crit) return null;
  return (
    <span className={cn('inline-flex max-w-full flex-wrap items-center gap-1.5', className)}>
      {evento.etiqueta && <StatusBadge tom={tomDaEtiqueta(evento.etiqueta.tom)}>{evento.etiqueta.texto}</StatusBadge>}
      {crit && <StatusBadge tom={crit.tom}>{crit.texto}</StatusBadge>}
    </span>
  );
}

/**
 * Selo de confirmação. `compacto` mostra só o ícone (o texto fica para leitor de tela e dica),
 * para caber no modal em tela estreita.
 */
export function SeloConfirmacao({ evento, compacto, className }: { evento: EventoHistorico; compacto?: boolean; className?: string }) {
  const selo = seloDe(evento.confirmacao);
  if (!selo) return null;
  const Icone = selo.icone === 'confirmado' ? CheckCheck : TriangleAlert;
  return (
    <span
      className={cn('nx-tom-texto inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium', classeTom(selo.tom), className)}
      title={compacto ? selo.texto : undefined}
    >
      <Icone className="h-4 w-4 shrink-0" aria-hidden />
      <span className={compacto ? 'sr-only sm:not-sr-only' : undefined}>{selo.texto}</span>
    </span>
  );
}

/** Hora do início do evento, "dd/MM HH:mm" em Brasília. */
export function HoraEvento({ evento, className }: { evento: EventoHistorico; className?: string }) {
  return (
    <time dateTime={evento.em} className={cn('whitespace-nowrap tabular-nums text-muted-foreground', className)}>
      {dataHoraBrasilia(evento.em)}
    </time>
  );
}

/** O que abre na seta: linha do tempo, resumo e chamado. */
export function DetalheEvento({ evento, className }: { evento: EventoHistorico; className?: string }) {
  const dia = diaBrasilia(evento.em);
  const temResumo = !!evento.resumo?.length;
  if (!evento.linha_do_tempo.length && !temResumo && !evento.chamado) {
    return <p className={cn('text-sm text-muted-foreground', className)}>Sem detalhes deste evento.</p>;
  }
  return (
    <div className={cn('flex flex-col gap-3 text-sm', className)}>
      {evento.linha_do_tempo.length > 0 && (
        <ol className="flex flex-col gap-1.5" aria-label="Linha do tempo">
          {evento.linha_do_tempo.map((p, i) => {
            const tom = tomDoPasso(p.tom);
            const outroDia = diaBrasilia(p.em) !== dia;
            return (
              <li key={`${p.em}-${i}`} className={cn('grid grid-cols-[auto_auto_1fr] items-baseline gap-x-2', tom && classeTom(tom))}>
                <time dateTime={p.em} className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">
                  {outroDia && `${diaBrasilia(p.em)} `}{horaBrasilia(p.em)}
                </time>
                <span
                  aria-hidden
                  className={cn('h-1.5 w-1.5 self-center rounded-full', tom ? 'nx-tom-ponto' : 'bg-muted-foreground/40')}
                />
                <span className={cn('min-w-0', tom ? 'nx-tom-texto font-medium' : 'text-foreground')}>
                  {p.texto}
                  {p.quem && <span className="font-normal text-muted-foreground"> · por {p.quem}</span>}
                </span>
              </li>
            );
          })}
        </ol>
      )}
      {temResumo && (
        <dl className="flex flex-wrap gap-x-6 gap-y-1.5">
          {evento.resumo!.map((r, i) => (
            <div key={`${r.rotulo}-${i}`} className="flex items-baseline gap-1.5">
              <dt className="text-xs text-muted-foreground">{r.rotulo}:</dt>
              <dd className="font-medium tabular-nums text-foreground">{r.valor}</dd>
            </div>
          ))}
        </dl>
      )}
      {evento.chamado && (
        <p className="text-sm">
          <span className="font-medium text-foreground">{textoChamado(evento.chamado.numero)}</span>
          {evento.chamado.titulo && <span className="text-muted-foreground"> · {evento.chamado.titulo}</span>}
        </p>
      )}
    </div>
  );
}
