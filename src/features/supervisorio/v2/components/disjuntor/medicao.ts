/** Contas do modal do DJ só com medição (NEXON-256). Funções puras, testadas em medicao.test.ts. */

const MIN = 60_000;
/** Sem leitura há mais que isto = sem comunicação (mesma regra do relé). */
export const SEM_DADOS_MS = 5 * MIN;
/** Leitura antiga que chegou agora: até aqui é relógio errado do aparelho; acima, fila guardada de uma queda. */
const RELOGIO_MAX_MS = 60 * MIN;

/**
 * Situação da comunicação. A idade conta da CHEGADA da leitura ao NexON: há medidor com o relógio 30 min
 * atrasado que publica a cada minuto e apareceria sempre «sem dados».
 */
export function situacaoMedicao(leitura: Date | null, chegada: Date | null, agora = Date.now()): { online: boolean; idadeMs: number | null; em: Date | null } {
  const atraso = leitura && chegada ? chegada.getTime() - leitura.getTime() : 0;
  const em = chegada && atraso <= RELOGIO_MAX_MS ? chegada : leitura ?? chegada;
  if (!em) return { online: false, idadeMs: null, em: null };
  const idadeMs = Math.max(0, agora - em.getTime());
  return { online: idadeMs < SEM_DADOS_MS, idadeMs, em };
}

/** «8 s», «31 min», «5 h», «3 dias». */
export function tempoCurto(ms: number): string {
  const seg = Math.floor(ms / 1000);
  if (seg < 60) return `${seg} s`;
  const min = Math.floor(seg / 60);
  if (min < 120) return `${min} min`;
  return min < 2880 ? `${Math.floor(min / 60)} h` : `${Math.floor(min / 1440)} dias`;
}

/** Número pt-BR sempre com o sinal («+12,3», «−4,0»); zero sai sem sinal. */
export function comSinal(v: number, casas: number): string {
  const abs = Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
  if (Math.abs(v) < 0.5 / 10 ** casas) return abs;
  return `${v < 0 ? '−' : '+'}${abs}`;
}

type Num = (k: string) => number | null;

/** Corrente abaixo disto = fase sem corrente (o medidor reporta FP 1 sem carga). */
const I_MIN = 0.1;

/**
 * FP total com sinal: |Pt| ÷ St (senão |FPt|); negativo = capacitivo (P e Q de sinais opostos), positivo =
 * indutivo. Sem corrente = null.
 */
export function fpTotal(num: Num): number | null {
  const correntes = ['Ia', 'Ib', 'Ic'].map(num).filter((v): v is number => v != null);
  if (correntes.length && correntes.every((i) => Math.abs(i) < I_MIN)) return null;
  const p = num('Pt'), q = num('Qt'), s = num('St'), fpt = num('FPt');
  if (s === 0) return null;
  const mod = p != null && s != null ? Math.min(Math.abs(p) / s, 1) : fpt != null ? Math.abs(fpt) : null;
  if (mod == null) return null;
  return p != null && q != null && p * q < 0 ? -mod : mod;
}

/** FP publicado de cada fase (A, B, C); null sem corrente na fase. */
export function fpDasFases(num: Num): Array<number | null> {
  return ['a', 'b', 'c'].map((f) => {
    const i = num(`I${f}`);
    return i == null || Math.abs(i) < I_MIN ? null : num(`FP${f}`);
  });
}

/**
 * Tira o pico isolado impossível antes de desenhar: ponto mais de 5× maior que os dois vizinhos de cada lado
 * E que 3× o percentil 95 do dia. Partida de motor (dura mais que um ponto) fica.
 */
export function semPicos<T extends { kw: number }>(pontos: T[]): T[] {
  if (pontos.length < 5) return pontos;
  const abs = pontos.map((p) => Math.abs(p.kw));
  const p95 = [...abs].sort((a, b) => a - b)[Math.floor(abs.length * 0.95)];
  return pontos.filter((_, i) => {
    const vizinhos = [i - 2, i - 1, i + 1, i + 2].filter((k) => k >= 0 && k < abs.length).map((k) => abs[k]);
    return !(abs[i] > 10 && abs[i] > 5 * Math.max(...vizinhos) && abs[i] > 3 * p95);
  });
}

export type Aba = 'dia' | 'semana' | 'mes';
const dm = (d: Date) => d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
const somar = (d: Date, dias: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + dias);

/** Período mostrado `voltas` passos antes do atual: dia, 7 dias corridos ou mês do calendário. */
export function periodoDoGrafico(aba: Aba, voltas: number, hoje: Date): { inicio: Date; fim: Date; rotulo: string } {
  if (aba === 'mes') {
    const inicio = new Date(hoje.getFullYear(), hoje.getMonth() - voltas, 1);
    // `fim` é a data pedida à API: nunca passa de hoje.
    const fim = voltas === 0 ? hoje : new Date(inicio.getFullYear(), inicio.getMonth() + 1, 0);
    return { inicio, fim, rotulo: `${inicio.toLocaleDateString('pt-BR', { month: 'long' })} ${inicio.getFullYear()}` };
  }
  if (aba === 'semana') {
    const fim = somar(hoje, -7 * voltas);
    const inicio = somar(fim, -6);
    return { inicio, fim, rotulo: `${dm(inicio)} – ${dm(fim)}` };
  }
  const dia = somar(hoje, -voltas);
  const nome = voltas === 0 ? 'Hoje' : voltas === 1 ? 'Ontem' : dia.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
  return { inicio: dia, fim: dia, rotulo: `${nome} · ${dm(dia)}` };
}
