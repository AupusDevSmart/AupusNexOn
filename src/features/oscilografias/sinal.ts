/**
 * Contas de sinal da oscilografia (NEXON-219). A API manda só os valores instantâneos
 * primários; RMS, fasores e a redução de pontos para desenhar são feitos aqui.
 */

export type Serie = ArrayLike<number>;

/** Amostras num ciclo da frequência nominal (mínimo 4). */
export function amostrasPorCiclo(taxaHz: number, freqNominal: number): number {
  if (!(taxaHz > 0) || !(freqNominal > 0)) return 16;
  return Math.max(4, Math.round(taxaHz / freqNominal));
}

/** Instante (ms desde o começo do registro) da amostra `i`. */
export const tempoDaAmostra = (i: number, taxaHz: number) => (i * 1000) / taxaHz;

/** Amostra mais próxima do instante `ms`, dentro do registro. */
export function amostraNoTempo(ms: number, taxaHz: number, total: number): number {
  if (total <= 0) return 0;
  return Math.min(total - 1, Math.max(0, Math.round((ms * taxaHz) / 1000)));
}

/**
 * RMS em janela deslizante de `n` amostras (um ciclo), causal: o valor em `i` é o RMS das
 * `n` amostras que terminam em `i`. No primeiro ciclo a janela usa o que já existe.
 */
export function rmsDeslizante(x: Serie, n: number): Float64Array {
  const total = x.length;
  const saida = new Float64Array(total);
  const janela = Math.max(1, Math.floor(n));
  let soma = 0;
  for (let i = 0; i < total; i++) {
    const v = x[i] ?? 0;
    soma += v * v;
    if (i >= janela) {
      const velho = x[i - janela] ?? 0;
      soma -= velho * velho;
    }
    const usados = Math.min(i + 1, janela);
    // Erro de arredondamento pode deixar a soma um tico negativa.
    saida[i] = Math.sqrt(Math.max(0, soma) / usados);
  }
  return saida;
}

export interface Fasor {
  /** Módulo eficaz (RMS) da fundamental. */
  modulo: number;
  /** Ângulo em graus no instante zero do registro, em (-180, 180]. */
  angulo: number;
}

/** Normaliza ângulo em graus para (-180, 180]. */
export function normalizarAngulo(graus: number): number {
  let a = graus % 360;
  if (a <= -180) a += 360;
  if (a > 180) a -= 360;
  // Evita "-0,0°".
  return Object.is(a, -0) ? 0 : a;
}

/**
 * Fasor da fundamental por DFT de um ciclo (`n` amostras a partir de `inicio`).
 * O ângulo é levado ao instante zero do registro (desconta a rotação de `inicio` amostras
 * na frequência nominal), para fasores de janelas diferentes ficarem na mesma referência.
 * Devolve null se a janela não cabe no registro.
 */
export function fasorDft(x: Serie, inicio: number, n: number, taxaHz: number, freqNominal: number): Fasor | null {
  const ini = Math.round(inicio);
  if (ini < 0 || n < 2 || ini + n > x.length) return null;
  let re = 0;
  let im = 0;
  for (let k = 0; k < n; k++) {
    const v = x[ini + k] ?? 0;
    const w = (2 * Math.PI * k) / n;
    re += v * Math.cos(w);
    im -= v * Math.sin(w);
  }
  const modulo = (Math.SQRT2 / n) * Math.hypot(re, im);
  const anguloJanela = (Math.atan2(im, re) * 180) / Math.PI;
  const rotacao = (360 * freqNominal * ini) / taxaHz;
  return { modulo, angulo: normalizarAngulo(anguloJanela - rotacao) };
}

export interface JanelasFasor {
  /** Primeira amostra do ciclo antes da falta. */
  preFalta: number;
  /** Primeira amostra do ciclo de falta (um ciclo depois do início, para fugir do transitório). */
  falta: number | null;
}

/**
 * Janelas da DFT: pré-falta = o ciclo que termina no início da falta; falta = o ciclo que
 * começa um ciclo depois do início da falta. Sem início de falta, pré-falta é o primeiro ciclo.
 */
export function janelasFasor(inicioFaltaMs: number | null | undefined, taxaHz: number, n: number, total: number): JanelasFasor {
  if (inicioFaltaMs == null || !Number.isFinite(inicioFaltaMs)) return { preFalta: 0, falta: null };
  const iFalta = Math.round((inicioFaltaMs * taxaHz) / 1000);
  const pre = Math.max(0, iFalta - n);
  const falta = iFalta + n;
  return { preFalta: pre, falta: falta + n <= total ? falta : null };
}

export interface Ponto {
  /** Índice da amostra. */
  i: number;
  v: number;
}

/**
 * Reduz a série ao que cabe em `baldes` pixels sem perder pico: em cada balde guarda o mínimo e o
 * máximo, na ordem em que aparecem. Saída com no máximo 2 × `baldes` pontos, sempre com a primeira
 * e a última amostra da faixa. Se a faixa já é pequena, devolve as amostras como estão.
 */
export function decimarMinMax(x: Serie, inicio: number, fim: number, baldes: number): Ponto[] {
  const i0 = Math.max(0, Math.floor(inicio));
  const i1 = Math.min(x.length - 1, Math.ceil(fim));
  if (i1 < i0) return [];
  const qtd = i1 - i0 + 1;
  const b = Math.max(1, Math.floor(baldes));
  const saida: Ponto[] = [];
  if (qtd <= b * 2) {
    for (let i = i0; i <= i1; i++) saida.push({ i, v: x[i] ?? 0 });
    return saida;
  }
  const passo = qtd / b;
  for (let k = 0; k < b; k++) {
    const a = i0 + Math.floor(k * passo);
    const z = Math.min(i1, i0 + Math.floor((k + 1) * passo) - 1);
    let iMin = a;
    let iMax = a;
    for (let i = a + 1; i <= z; i++) {
      const v = x[i] ?? 0;
      if (v < (x[iMin] ?? 0)) iMin = i;
      if (v > (x[iMax] ?? 0)) iMax = i;
    }
    if (iMin === iMax) saida.push({ i: iMin, v: x[iMin] ?? 0 });
    else if (iMin < iMax) saida.push({ i: iMin, v: x[iMin] ?? 0 }, { i: iMax, v: x[iMax] ?? 0 });
    else saida.push({ i: iMax, v: x[iMax] ?? 0 }, { i: iMin, v: x[iMin] ?? 0 });
  }
  if (saida[0].i !== i0) saida.unshift({ i: i0, v: x[i0] ?? 0 });
  if (saida[saida.length - 1].i !== i1) saida.push({ i: i1, v: x[i1] ?? 0 });
  return saida;
}

/** Maior |valor| entre as amostras `inicio`..`fim` (0 se vazio). */
export function picoAbsoluto(x: Serie, inicio: number, fim: number): number {
  const i0 = Math.max(0, Math.floor(inicio));
  const i1 = Math.min(x.length - 1, Math.ceil(fim));
  let m = 0;
  for (let i = i0; i <= i1; i++) {
    const v = Math.abs(x[i] ?? 0);
    if (v > m) m = v;
  }
  return m;
}

/**
 * Mudanças de um canal digital entre `inicio` e `fim`: o valor no começo e cada troca, para desenhar
 * degraus sem percorrer pixel a pixel.
 */
export function degrausDigital(x: Serie, inicio: number, fim: number): Ponto[] {
  const i0 = Math.max(0, Math.floor(inicio));
  const i1 = Math.min(x.length - 1, Math.ceil(fim));
  if (i1 < i0) return [];
  const saida: Ponto[] = [{ i: i0, v: x[i0] ? 1 : 0 }];
  let atual = saida[0].v;
  for (let i = i0 + 1; i <= i1; i++) {
    const v = x[i] ? 1 : 0;
    if (v !== atual) {
      saida.push({ i, v });
      atual = v;
    }
  }
  return saida;
}

/** Limite "redondo" acima de `v` (1, 2, 2,5, 5 × 10^n) para o eixo. */
export function limiteRedondo(v: number): number {
  if (!(v > 0) || !Number.isFinite(v)) return 1;
  const exp = Math.floor(Math.log10(v));
  const base = 10 ** exp;
  for (const m of [1, 2, 2.5, 5, 10]) if (m * base >= v) return m * base;
  return 10 * base;
}
