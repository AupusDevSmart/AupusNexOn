import { useEffect, useState, type ReactNode } from 'react';
import { useUserStore } from '@/store/useUserStore';
import { HistoricoEventosCard } from '@/features/historico-eventos/HistoricoEventosCard';
import { NX, s } from '../sheets/nxMock';
import { brl } from '../sheets/equipUi';
import { Bloco, Coluna, Duas } from '../sheets/InversorSheet';
import { CustosPorHorario } from './CustosPorHorario';
import { useCustosHorario } from './useCustosHorario';
import { GraficoMedicaoDJ } from './GraficoMedicaoDJ';
import { numBr, useFluxo, ymd } from './fluxo';
import { situacaoMedicao, tempoCurto } from './medicao';

/** Selo do cabeçalho: «Online · há 8 s» ou «Sem dados há 31 min · 09:55». Conta sozinho a cada segundo. */
export function SeloMedicao({ leitura, chegada }: { leitura: Date | null; chegada: Date | null }) {
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setAgora(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const { online, idadeMs, em } = situacaoMedicao(leitura, chegada, agora);
  const tom = online ? 'ok' : em ? 'warn' : 'off';
  const antiga = em && idadeMs != null && idadeMs >= 86_400_000;
  const quando = em?.toLocaleString('pt-BR', antiga ? { day: '2-digit', month: '2-digit' } : { hour: '2-digit', minute: '2-digit' });
  return (
    <span style={{ ...s.pill(tom), fontVariantNumeric: 'tabular-nums' }}>
      <span aria-hidden style={s.pillDot(tom)} />
      {!em || idadeMs == null ? 'Sem leitura' : online ? `Online · há ${tempoCurto(idadeMs)}` : `Sem dados há ${tempoCurto(idadeMs)} · ${quando}`}
    </span>
  );
}

function Valor({ rotulo, valor, divisor }: { rotulo: string; valor: string; divisor?: boolean }) {
  return (
    <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4, padding: '16px 18px', ...(divisor ? { borderLeft: `1px solid ${NX.linha}` } : {}) }}>
      <span style={{ fontSize: 13, color: NX.mudo }}>{rotulo}</span>
      <span style={{ fontSize: 'clamp(18px, 5vw, 22px)', fontWeight: 800, fontVariantNumeric: 'tabular-nums', color: valor === '—' ? NX.mudo : NX.texto }}>{valor}</span>
    </div>
  );
}

/** Conteúdo do modal do DJ só com medição (NEXON-256): Custo + Fases | Grandezas, gráfico e histórico. */
export function DisjuntorMedicao({ equipamentoId, medidorId, nome, fases, grandezas, potenciaAgora }: {
  equipamentoId: string; medidorId: string; nome: string; fases: ReactNode; grandezas: ReactNode; potenciaAgora?: string;
}) {
  const [custosAberto, setCustosAberto] = useState(false);
  const verValores = useUserStore((st) => st.capacidades.verValores);
  const custo = useCustosHorario(medidorId, 'dia', verValores);
  // A energia vem do gráfico: aparece também para quem não vê R$.
  const fluxo = useFluxo(medidorId, 'dia', ymd(new Date()), true);
  const energia = fluxo.data?.totais?.consumida_kwh;
  // Operador sem «Ver valores em R$» neste equipamento: a API recusa e o cartão fica só com a energia.
  const semPermissao = (custo.error as { response?: { status?: number } } | null)?.response?.status === 403;
  const mostraCusto = verValores && !semPermissao;

  return (
    <div className="px-4 pb-6 pt-4 min-[640px]:px-6 min-[640px]:pb-7 min-[640px]:pt-5" style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
      <Duas>
        <Coluna>
          <Bloco>
            <div style={{ display: 'flex' }}>
              {mostraCusto && <Valor rotulo="Custo" valor={brl(custo.data?.custo_total)} />}
              <Valor rotulo="Energia" valor={energia == null ? '—' : `${numBr(energia, energia >= 100 ? 0 : 1)} kWh`} divisor={mostraCusto} />
            </div>
            {mostraCusto && (
              <button type="button" onClick={() => setCustosAberto(true)} style={{ width: '100%', borderTop: `1px solid ${NX.linha}` }}>
                <span style={{ minHeight: 44, padding: '0 18px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 14, fontWeight: 800, color: NX.acao }}>
                  <span>Custos por horário</span><span aria-hidden>›</span>
                </span>
              </button>
            )}
          </Bloco>
          {fases}
        </Coluna>
        <Coluna>{grandezas}</Coluna>
      </Duas>

      <GraficoMedicaoDJ equipamentoId={medidorId} resumo={potenciaAgora} />

      <HistoricoEventosCard equipamentoId={equipamentoId} variante="compacta" verTodos />

      <CustosPorHorario aberto={custosAberto} onFechar={() => setCustosAberto(false)} medidorId={medidorId} nome={nome} />
    </div>
  );
}
