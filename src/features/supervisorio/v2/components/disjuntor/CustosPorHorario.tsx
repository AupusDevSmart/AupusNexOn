import { useState } from 'react';
import { Skeleton } from '@/core/components/ui/skeleton';
import { NX, NxDialog, NxDialogHead, s } from '../sheets/nxMock';
import { brl } from '../sheets/equipUi';
import { numBr } from './fluxo';
import { useCustosHorario, type CustosHorario, type PeriodoCusto, type Posto } from './useCustosHorario';

/** «Custos por horário» do DJ só com medição (NEXON-256): mesmo diálogo do pivô, com Hoje · Mês · Ano. */

export const POSTO: Record<Posto, { nome: string; cor: string }> = {
  ponta: { nome: 'Ponta', cor: NX.bad },
  fora_ponta: { nome: 'Fora de ponta', cor: '#3B6FD6' },
  reservado: { nome: 'Reservado', cor: NX.ok },
  unico: { nome: 'Tarifa única', cor: '#3B6FD6' },
};

const GRADE = { display: 'grid', gridTemplateColumns: '1.4fr 1fr 1fr 1fr' } as const;
const NUM = { textAlign: 'right', fontVariantNumeric: 'tabular-nums' } as const;

export function CustosPorHorario({ aberto, onFechar, medidorId, nome }: { aberto: boolean; onFechar: () => void; medidorId: string; nome: string }) {
  const [per, setPer] = useState<PeriodoCusto>('dia');
  const q = useCustosHorario(medidorId, per, aberto);
  const c = q.data;
  const agora = new Date();
  const periodo = per === 'dia'
    ? `hoje, ${agora.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}`
    : per === 'mes' ? `${agora.toLocaleDateString('pt-BR', { month: 'long' })} até hoje` : `${agora.getFullYear()} até hoje`;
  return (
    <NxDialog open={aberto} onClose={onFechar} label="Custos por horário" width={520} className="nx-lexend">
      <NxDialogHead title="Custos por horário" sub={`${nome} · tarifa com impostos · ${periodo}`} onClose={onFechar} />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 4, padding: 4, borderRadius: 12, background: NX.seg, margin: '4px 0' }}>
        {([['dia', 'Hoje'], ['mes', 'Mês'], ['ano', 'Ano']] as const).map(([v, t]) => (
          <button key={v} type="button" aria-pressed={per === v} onClick={() => setPer(v)} style={s.dTab(per === v)}>{t}</button>
        ))}
      </div>
      <TabelaCustos c={c} carregando={q.isLoading} onTentar={() => void q.refetch()} />
    </NxDialog>
  );
}

/** Tabela Posto · kWh · R$/kWh · R$ com Demanda e Total (DJ e pivô, NEXON-257). `ordem` escolhe a sequência dos postos. */
export function TabelaCustos({ c, carregando, onTentar, ordem }: { c: CustosHorario | null | undefined; carregando: boolean; onTentar: () => void; ordem?: readonly Posto[] }) {
  return (
    <>
      <div style={{ ...GRADE, fontSize: 12, fontWeight: 700, color: NX.mudo, padding: '4px 0' }}>
        <span>Posto</span><span style={NUM}>kWh</span><span style={NUM}>R$/kWh</span><span style={NUM}>R$</span>
      </div>
      {carregando ? (
        <div aria-busy="true" aria-label="Calculando os custos" style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '6px 0' }}>
          {[0, 1, 2].map((i) => <Skeleton key={i} className="h-6 w-full" />)}
        </div>
      ) : !c ? (
        <div style={{ fontSize: 14, color: NX.mudo, padding: '8px 0', borderTop: `1px solid ${NX.linha}` }}>
          Não foi possível calcular o custo. Confira a unidade e a tarifa do equipamento.{' '}
          <button type="button" onClick={onTentar} style={{ fontWeight: 800, color: NX.acao }}>Tentar de novo</button>
        </div>
      ) : (
        <>
          {(ordem ? ordem.flatMap((p) => c.linhas.filter((l) => l.posto === p)) : c.linhas).map((l) => (
            <div key={l.posto} style={{ ...GRADE, fontSize: 14, padding: '8px 0', borderTop: `1px solid ${NX.linha}` }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span aria-hidden style={{ width: 10, height: 10, borderRadius: 3, flex: 'none', background: POSTO[l.posto].cor }} />{POSTO[l.posto].nome}
              </span>
              <span style={NUM}>{numBr(l.kwh, 0)}</span>
              <span style={NUM}>{numBr(l.tarifa, 2)}</span>
              <span style={{ ...NUM, fontWeight: 800 }}>{brl(l.custo)}</span>
            </div>
          ))}
          <div style={{ ...GRADE, fontSize: 14, padding: '8px 0', borderTop: `1px solid ${NX.linha}`, color: NX.mudo }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span aria-hidden style={{ width: 10, height: 10, borderRadius: 3, flex: 'none', background: NX.neutro }} />Demanda
            </span>
            <span style={NUM}>—</span><span style={NUM}>—</span><span style={{ ...NUM, fontWeight: 800 }}>a apurar</span>
          </div>
          <div style={{ ...GRADE, fontSize: 16, fontWeight: 800, borderTop: `2px solid ${NX.texto}`, paddingTop: 10 }}>
            <span>Total</span><span style={NUM}>{numBr(c.energia_kwh, 0)}</span><span /><span style={NUM}>{brl(c.custo_total)}</span>
          </div>
          {c.aviso && <span style={{ fontSize: 13, color: NX.warn }}>{c.aviso}</span>}
        </>
      )}
    </>
  );
}
