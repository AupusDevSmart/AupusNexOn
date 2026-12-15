/**
 * Dias sem horário de ponta (CUSD cláusula 11.3 / ANEEL, NEXON-227): sábado, domingo,
 * Carnaval (terça), Sexta-feira Santa, Corpus Christi e os 8 feriados nacionais fixos.
 * Espelha `aupus-nexon-api/src/shared/util/feriados-ponta.ts` (lá também entram os extras
 * cadastrados na tabela `feriados`; a API é quem classifica os custos).
 */
const FIXOS = ['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '12-25'];

const pad = (n: number) => String(n).padStart(2, '0');
const cache = new Map<number, Set<string>>();

/** Domingo de Páscoa (Meeus/Jones/Butcher). */
function pascoa(ano: number): Date {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  return new Date(ano, mes - 1, ((h + l - 7 * m + 114) % 31) + 1);
}

function feriadosDoAno(ano: number): Set<string> {
  let s = cache.get(ano);
  if (!s) {
    const p = pascoa(ano);
    const mais = (dias: number) => {
      const x = new Date(p.getFullYear(), p.getMonth(), p.getDate() + dias);
      return `${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
    };
    s = new Set([...FIXOS, mais(-47), mais(-2), mais(60)]);
    cache.set(ano, s);
  }
  return s;
}

/** O dia (data local) tem horário de ponta? Segunda a sexta, fora de feriado. */
export function diaComPonta(d: Date): boolean {
  const dow = d.getDay();
  if (dow === 0 || dow === 6) return false;
  return !feriadosDoAno(d.getFullYear()).has(`${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
}
