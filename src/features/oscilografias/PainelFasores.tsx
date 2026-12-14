import { useId, useMemo, useState } from 'react';
import { COR_FASE, ms, numero } from './formato';
import { AbasLinha } from './AbasLinha';
import { amostrasPorCiclo, fasorDft, janelasFasor, normalizarAngulo, tempoDaAmostra, type Fasor } from './sinal';
import type { CanalAnalogico, DadosOscilografia } from './tipos';

type Grandeza = 'V' | 'I';
type Momento = 'pre' | 'falta';

interface Linha {
  canal: CanalAnalogico;
  fasor: Fasor | null;
}

/**
 * Fasores por DFT de um ciclo: pré-falta (o ciclo antes do início da falta) e falta (o ciclo que
 * começa um ciclo depois do início). Ângulos relativos a VA da pré-falta.
 */
export function PainelFasores({ dados }: { dados: DadosOscilografia }) {
  const [grandeza, setGrandeza] = useState<Grandeza>('V');
  const [momentoEscolhido, setMomento] = useState<Momento | null>(null);

  const calc = useMemo(() => {
    const n = amostrasPorCiclo(dados.taxa_hz, dados.freq_nominal);
    const total = Math.max(0, ...dados.analogicos.map((c) => c.amostras.length));
    const jan = janelasFasor(dados.inicio_falta_ms, dados.taxa_hz, n, total);
    const em = (c: CanalAnalogico, ini: number | null) => (ini == null ? null : fasorDft(c.amostras, ini, n, dados.taxa_hz, dados.freq_nominal));
    const pre = dados.analogicos.map((c) => ({ canal: c, fasor: em(c, jan.preFalta) }));
    const falta = dados.analogicos.map((c) => ({ canal: c, fasor: em(c, jan.falta) }));
    const refCanal = dados.analogicos.find((c) => c.id === 'VA') ?? dados.analogicos.find((c) => c.unidade === 'kV') ?? dados.analogicos[0];
    const ref = pre.find((l) => l.canal === refCanal)?.fasor?.angulo ?? 0;
    const rel = (ls: Linha[]): Linha[] => ls.map((l) => ({ ...l, fasor: l.fasor ? { ...l.fasor, angulo: normalizarAngulo(l.fasor.angulo - ref) } : null }));
    return {
      n,
      refId: refCanal?.id ?? 'VA',
      pre: rel(pre),
      falta: rel(falta),
      tPre: tempoDaAmostra(jan.preFalta, dados.taxa_hz),
      tFalta: jan.falta == null ? null : tempoDaAmostra(jan.falta, dados.taxa_hz),
      cicloMs: tempoDaAmostra(n, dados.taxa_hz),
    };
  }, [dados]);

  // Abre na falta (como o mockup); sem ciclo de falta no registro, na pré-falta.
  const momento: Momento = momentoEscolhido ?? (calc.tFalta == null ? 'pre' : 'falta');
  const ehTensao = (c: CanalAnalogico) => c.unidade.toLowerCase() === 'kv' || c.id.startsWith('V');
  const linhas = (momento === 'pre' ? calc.pre : calc.falta).filter((l) => (grandeza === 'V' ? ehTensao(l.canal) : !ehTensao(l.canal)));
  const semFalta = momento === 'falta' && calc.tFalta == null;
  const unidade = grandeza === 'V' ? 'kV' : 'A';
  const tJanela = momento === 'pre' ? calc.tPre : calc.tFalta;
  const nota = `Ciclo de ${ms(tJanela)} a ${ms(tJanela == null ? null : tJanela + calc.cicloMs)}. Ângulos em relação a ${calc.refId} na pré-falta; módulo eficaz da fundamental (DFT de um ciclo).`;

  return (
    <section className="flex min-w-0 flex-col rounded-2xl border border-border bg-card px-4 py-4 sm:px-[22px] sm:py-[18px]" aria-label="Fasores">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="m-0 flex-1 text-[17px] font-extrabold">Fasores</h2>
        <div className="flex items-center gap-1.5">
          <AbasLinha rotulo="Grandeza dos fasores" valor={grandeza} onChange={setGrandeza} opcoes={[{ v: 'V', rotulo: 'V', aria: 'Tensão' }, { v: 'I', rotulo: 'I', aria: 'Corrente' }]} />
          <span aria-hidden className="mx-1.5 h-[18px] w-px bg-border" />
          <AbasLinha rotulo="Instante dos fasores" valor={momento} onChange={setMomento} opcoes={[{ v: 'pre', rotulo: 'Pré-falta' }, { v: 'falta', rotulo: 'Falta' }]} />
        </div>
      </div>

      {semFalta ? (
        <p className="py-8 text-center text-sm text-muted-foreground">
          {dados.inicio_falta_ms == null ? 'O relé não marcou o início da falta neste registro.' : 'O registro termina antes do ciclo de falta.'}
        </p>
      ) : linhas.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">Sem canais de {grandeza === 'V' ? 'tensão' : 'corrente'} neste registro.</p>
      ) : (
        <div className="mt-2.5 flex flex-col items-center gap-4 sm:flex-row sm:gap-7" title={nota}>
          <Diagrama linhas={linhas} />
          <ul className="m-0 flex w-full min-w-0 flex-1 list-none flex-col p-0" aria-label={`Fasores de ${grandeza === 'V' ? 'tensão' : 'corrente'} (${unidade})`}>
            {linhas.map(({ canal, fasor }) => (
              <li key={canal.id} className="flex items-baseline gap-2.5 border-t border-border/60 py-2 text-[13px]">
                <span aria-hidden className="h-[7px] w-[7px] shrink-0 self-center rounded-full" style={{ background: COR_FASE[canal.fase] }} />
                <span className="w-7 font-semibold" style={{ color: COR_FASE[canal.fase] }}>{canal.id}</span>
                <span className="flex-1 font-mono text-foreground">{fasor ? `${numero(fasor.modulo)} ${unidade}` : '—'}</span>
                <span className="font-mono text-muted-foreground">{fasor ? `${fasor.angulo > 0.5 ? '+' : ''}${numero(fasor.angulo, 0)}°` : '—'}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function Diagrama({ linhas }: { linhas: Linha[] }) {
  // Mesmo desenho do mockup: viewBox ±125, círculo de 100 e meio círculo tracejado, setas por fase.
  const R = 92;
  const max = Math.max(1e-9, ...linhas.map((l) => l.fasor?.modulo ?? 0));
  const id = useId().replace(/:/g, '');
  return (
    <svg viewBox="-125 -125 250 250" role="img" aria-label="Diagrama fasorial" className="h-[220px] w-[220px] shrink-0">
      <defs>
        {(['A', 'B', 'C', 'N'] as const).map((f) => (
          <marker key={f} id={`${id}-${f}`} viewBox="0 0 10 10" refX={9} refY={5} markerWidth={7} markerHeight={7} orient="auto-start-reverse">
            <path d="M0 1L10 5L0 9z" fill={COR_FASE[f]} />
          </marker>
        ))}
      </defs>
      <circle cx={0} cy={0} r={100} fill="none" stroke="var(--osc-grade)" strokeWidth={0.8} />
      <circle cx={0} cy={0} r={50} fill="none" stroke="var(--osc-grade)" strokeWidth={0.8} strokeDasharray="2 3" />
      <line x1={-108} x2={108} y1={0} y2={0} stroke="var(--osc-grade)" strokeWidth={0.8} />
      <line x1={0} x2={0} y1={-108} y2={108} stroke="var(--osc-grade)" strokeWidth={0.8} />
      <text x={112} y={0} fontSize={8} fill="var(--osc-rotulo)" dominantBaseline="middle">0°</text>
      <text x={0} y={-114} fontSize={8} fill="var(--osc-rotulo)" textAnchor="middle">90°</text>
      {linhas.map(({ canal, fasor }) => {
        if (!fasor || fasor.modulo <= 0) return null;
        const r = (fasor.modulo / max) * R;
        const a = (fasor.angulo * Math.PI) / 180;
        const cor = COR_FASE[canal.fase];
        return (
          <g key={canal.id}>
            <line x1={0} y1={0} x2={r * Math.cos(a)} y2={-r * Math.sin(a)} stroke={cor} strokeWidth={1.6} strokeLinecap="round" markerEnd={`url(#${id}-${canal.fase})`} />
            <text x={(r + 13) * Math.cos(a)} y={-(r + 13) * Math.sin(a)} fontSize={9} fontWeight={600} fill={cor} textAnchor="middle" dominantBaseline="middle">{canal.id}</text>
          </g>
        );
      })}
      <circle cx={0} cy={0} r={2} fill="var(--osc-rotulo)" />
    </svg>
  );
}
