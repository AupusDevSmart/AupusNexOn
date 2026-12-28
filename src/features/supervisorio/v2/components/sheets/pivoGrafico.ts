import { numOuNull, type PontoFluxo } from '../disjuntor/fluxo';
import { semPicos } from '../disjuntor/medicao';

/** Medidor que manda de 15 em 15 min não é falta de leitura; acima disto a linha abre lacuna. */
export const LACUNA_MS = 20 * 60_000;

export interface PontoPotencia extends Record<string, unknown> { date: Date; kw: number | null }

/**
 * Pontos da linha de potência: sem leitura vira `null` (lacuna), nunca 0 e nunca reta por cima do buraco.
 * Buraco até LACUNA_MS é só o passo do medidor: os `null` dele saem e a linha segue.
 */
export function seriePotencia(pontos: readonly PontoFluxo[]): PontoPotencia[] {
  const todos = pontos.map((p) => ({ date: new Date(p.em), kw: numOuNull(p.consumida_kw) })).filter((p) => !Number.isNaN(p.date.getTime()));
  const lidos = semPicos(todos.filter((p): p is { date: Date; kw: number } => p.kw != null));
  const out: PontoPotencia[] = [];
  lidos.forEach((p, i) => {
    const antes = lidos[i - 1];
    if (antes && p.date.getTime() - antes.date.getTime() > LACUNA_MS) {
      out.push(...todos.filter((x) => x.kw == null && x.date > antes.date && x.date < p.date));
    }
    out.push({ ...p });
  });
  return out;
}
