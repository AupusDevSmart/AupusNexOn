import { useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { NX, NxDialog, NxDialogHead, s } from './nxMock';
import { TabelaCustos } from '../disjuntor/CustosPorHorario';
import { lerCustosHorario, useCustosHorario, type ConsultaCusto } from '../disjuntor/useCustosHorario';
import { ORDEM_POSTOS, baixarCustos, nomeArquivoCustos } from './pivoCustosPlanilha';
import { erroMsg } from './pivoPartes';

/** Irrigação em curso ou última registrada pelo NexON (API: `pivo.irrigacao_h`). */
export interface JanelaIrrigacao { inicio?: string | null; fim?: string | null; em_curso: boolean }

/** O que pedir para «esta irrigação»: a janela dela; sem registro (ou API antiga), o dia de hoje. */
export const consultaDaIrrigacao = (j: JanelaIrrigacao | null | undefined): ConsultaCusto =>
  (j?.inicio ? { periodo: 'intervalo', inicio: j.inicio, ...(!j.em_curso && j.fim ? { fim: j.fim } : {}) } : { periodo: 'dia' });

const quando = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '');

/** «Custos por horário» do pivô (NEXON-257): Irrigação · Mês, com a planilha do período ao lado do X. */
export function PivoCustos({ aberto, onFechar, medidorId, nome, irrigacao }: {
  aberto: boolean; onFechar: () => void; medidorId: string; nome: string; irrigacao: JanelaIrrigacao | null | undefined;
}) {
  const [aba, setAba] = useState<'irrigacao' | 'mes'>('irrigacao');
  const [baixando, setBaixando] = useState(false);
  const consulta: ConsultaCusto = aba === 'mes' ? { periodo: 'mes' } : consultaDaIrrigacao(irrigacao);
  const q = useCustosHorario(medidorId, consulta, aberto);
  const periodo = aba === 'mes' ? `${new Date().toLocaleDateString('pt-BR', { month: 'long' })} até hoje`
    : consulta.periodo !== 'intervalo' ? 'hoje'
      : consulta.fim ? `irrigação de ${quando(consulta.inicio)} a ${quando(consulta.fim)}` : `irrigação em andamento desde ${quando(consulta.inicio)}`;

  const baixar = async () => {
    setBaixando(true);
    try {
      const c = await lerCustosHorario(medidorId, consulta, true);
      if (!c) throw new Error('Sem custos no período');
      const dia = aba === 'irrigacao' && consulta.periodo === 'intervalo' ? new Date(consulta.inicio) : new Date();
      await baixarCustos(c, nomeArquivoCustos(nome, aba, dia), `${nome} · Custos por horário`, `Tarifa com impostos · ${periodo}`);
    } catch (e) {
      toast.error('A planilha não baixou', { description: erroMsg(e) });
    } finally {
      setBaixando(false);
    }
  };

  return (
    <NxDialog open={aberto} onClose={onFechar} label="Custos por horário" width={520}>
      <NxDialogHead title="Custos por horário" sub={`${nome} · tarifa com impostos · ${periodo}`} onClose={onFechar} acao={(
        <button type="button" onClick={() => void baixar()} disabled={baixando || !q.data} title="Baixar planilha (.xlsx)" aria-label="Baixar planilha (.xlsx)" aria-busy={baixando}
          style={{ width: 36, height: 36, display: 'flex', alignItems: 'center', justifyContent: 'center', color: NX.mudo, opacity: q.data ? 1 : 0.4 }}>
          {baixando ? <Loader2 size={18} className="animate-spin motion-reduce:animate-none" aria-hidden /> : <Download size={18} aria-hidden />}
        </button>
      )} />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 4, padding: 4, borderRadius: 12, background: NX.seg, margin: '4px 0' }}>
        {([['irrigacao', 'Irrigação'], ['mes', 'Mês']] as const).map(([v, t]) => (
          <button key={v} type="button" aria-pressed={aba === v} onClick={() => setAba(v)} style={s.dTab(aba === v)}>{t}</button>
        ))}
      </div>
      <TabelaCustos c={q.data} carregando={q.isLoading} onTentar={() => void q.refetch()} ordem={ORDEM_POSTOS} />
    </NxDialog>
  );
}
