// Agregacao das grandezas eletricas dos Power Meters (R2/R3).
// Campos reais do M160/PD666 (flat): Pt (W), Qt, St, Va/Vb/Vc (L-N), Ia/Ib/Ic.
// FP total nao existe no payload -> calculado como Pt/St. Sem L-L e sem frequencia.

export interface LeituraPM {
  Pt?: number;
  Qt?: number;
  St?: number;
  Va?: number;
  Vb?: number;
  Vc?: number;
  Ia?: number;
  Ib?: number;
  Ic?: number;
  Freq?: number;
  FPt?: number;
}

export interface GrandezasAgregadas {
  potenciaKw: number | null; // soma de Pt (W) ÷ 1000
  tensaoMediaLN: number | null; // media de AN/BN/CN
  correnteMedia: number | null; // media de IA/IB/IC
  fatorPotencia: number | null; // sum(Pt)/sum(St)
  tensoes: { AN: number | null; BN: number | null; CN: number | null };
  correntes: { IA: number | null; IB: number | null; IC: number | null };
  desequilibrioTensao: number | null; // %
  desequilibrioCorrente: number | null; // %
  reativaKvar: number | null; // soma de Qt (var) ÷ 1000
  frequencia: number | null; // média de Freq
}

function num(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

/** Extrai os campos do payload (M160 flat) numa LeituraPM. */
export function extrairLeituraPM(dados: Record<string, unknown> | null | undefined): LeituraPM {
  const d = dados ?? {};
  return {
    Pt: num(d.Pt),
    Qt: num(d.Qt),
    St: num(d.St),
    Va: num(d.Va),
    Vb: num(d.Vb),
    Vc: num(d.Vc),
    Ia: num(d.Ia),
    Ib: num(d.Ib),
    Ic: num(d.Ic),
    Freq: num(d.Freq),
    FPt: num(d.FPt),
  };
}

function media(vals: Array<number | null | undefined>): number | null {
  const ok = vals.filter((v): v is number => v != null);
  return ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : null;
}

function soma(vals: Array<number | null | undefined>): number | null {
  const ok = vals.filter((v): v is number => v != null);
  return ok.length ? ok.reduce((a, b) => a + b, 0) : null;
}

/** Desequilibrio percentual: (max - min) / media (corrente; tensão usa o FD% do PRODIST). */
export function desequilibrio(a: number | null, b: number | null, c: number | null): number | null {
  const ok = [a, b, c].filter((v): v is number => v != null);
  if (ok.length < 2) return null;
  const avg = ok.reduce((x, y) => x + y, 0) / ok.length;
  if (avg <= 0) return null;
  return ((Math.max(...ok) - Math.min(...ok)) / avg) * 100;
}

/**
 * Desequilíbrio de tensão FD% (PRODIST Módulo 8, eq. 15/16):
 *   β = (Vab⁴ + Vbc⁴ + Vca⁴) / (Vab² + Vbc² + Vca²)²
 *   FD% = 100 · √[(1 − √(3 − 6β)) / (1 + √(3 − 6β))]
 * Usa tensões de LINHA. Os medidores/relé mandam só fase-neutro (módulo, sem ângulo): a de linha é
 * estimada supondo 120° entre fases, Vxy = √(Vx² + Vy² + Vx·Vy).
 */
export function fdProdist(va: number | null | undefined, vb: number | null | undefined, vc: number | null | undefined): number | null {
  if (va == null || vb == null || vc == null || !(va > 0 && vb > 0 && vc > 0)) return null;
  const ll = (x: number, y: number) => Math.sqrt(x * x + y * y + x * y);
  return fdProdistLinha(ll(va, vb), ll(vb, vc), ll(vc, va));
}

/** FD% (PRODIST Módulo 8) a partir das tensões de linha medidas. */
export function fdProdistLinha(vab: number, vbc: number, vca: number): number | null {
  const q2 = vab ** 2 + vbc ** 2 + vca ** 2;
  if (!(q2 > 0)) return null;
  const beta = (vab ** 4 + vbc ** 4 + vca ** 4) / q2 ** 2;
  const r = Math.sqrt(Math.max(0, 3 - 6 * beta));
  return 100 * Math.sqrt(Math.max(0, (1 - r) / (1 + r)));
}

export function agregarGrandezas(leituras: LeituraPM[]): GrandezasAgregadas {
  const AN = media(leituras.map((l) => l.Va));
  const BN = media(leituras.map((l) => l.Vb));
  const CN = media(leituras.map((l) => l.Vc));
  const IA = media(leituras.map((l) => l.Ia));
  const IB = media(leituras.map((l) => l.Ib));
  const IC = media(leituras.map((l) => l.Ic));
  const somaPt = soma(leituras.map((l) => l.Pt));
  const somaSt = soma(leituras.map((l) => l.St));
  const somaQt = soma(leituras.map((l) => l.Qt));
  // FP: Pt/St; sem St, o FPt que o medidor manda (1 medidor) ou a média deles.
  const fpMedido = media(leituras.map((l) => l.FPt));

  return {
    potenciaKw: somaPt != null ? somaPt / 1000 : null,
    tensaoMediaLN: media([AN, BN, CN]),
    correnteMedia: media([IA, IB, IC]),
    fatorPotencia: somaPt != null && somaSt != null && somaSt > 0 ? Math.abs(somaPt / somaSt) : fpMedido != null ? Math.abs(fpMedido) : null,
    tensoes: { AN, BN, CN },
    correntes: { IA, IB, IC },
    desequilibrioTensao: fdProdist(AN, BN, CN),
    desequilibrioCorrente: desequilibrio(IA, IB, IC),
    reativaKvar: somaQt != null ? somaQt / 1000 : null,
    frequencia: media(leituras.map((l) => (l.Freq != null && l.Freq > 0 ? l.Freq : null))),
  };
}
