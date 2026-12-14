import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { api } from '@/config/api';
import { Card } from './equipUi';
import { NX } from './nxMock';

/**
 * Card "Oscilografias" do modal do DJ (relé com oscilografia no catálogo — URP6000).
 * Lista o que o NexON já tem e o botão "Baixar do relé" (lê a memória do relé pela TON e baixa o
 * que for novo; também tenta de novo as que deram erro). Cada gravação completa baixa em COMTRADE.
 * Some quando o DJ não tem relé com oscilografia. API: docs/IOT-RELE-OSCILOGRAFIA.md.
 * O visualizador de formas de onda (mockup) fica para a tela completa.
 */
interface Item {
  id: string;
  ts_inicio: string | null;
  status: 'pendente' | 'baixando' | 'completa' | 'erro';
  nova: boolean;
  motivo: string | null;
  erro: string | null;
}
interface Lista {
  rele: { id: string; nome: string; ton: string };
  baixando: { idx: number; progresso: number } | null;
  na_fila: number;
  oscilografias: Item[];
}

type ErroApi = { response?: { status?: number; data?: { message?: string; error?: { message?: string } } }; message?: string };
const dado = <T,>(r: { data?: unknown }): T => ((r?.data as { data?: unknown })?.data ?? r?.data) as T;
const msgErro = (e: unknown) => { const x = e as ErroApi; return x?.response?.data?.error?.message ?? x?.response?.data?.message ?? x?.message ?? 'Erro desconhecido'; };
const statusDe = (e: unknown) => (e as ErroApi)?.response?.status;

/** ts_inicio é a hora do relé, sem fuso: mostra como veio. */
function quando(ts: string | null) {
  const m = ts?.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?/);
  if (!m) return 'Sem data';
  return `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}:${m[6]}${m[7] ? `,${m[7].padEnd(3, '0')}` : ''}`;
}

const SELO: Record<Item['status'], { txt: string; cor: string }> = {
  completa: { txt: 'Baixada', cor: NX.ok },
  baixando: { txt: 'Baixando', cor: NX.acao },
  pendente: { txt: 'Pendente', cor: NX.warn },
  erro: { txt: 'Erro', cor: NX.bad },
};

export function OscilografiasCard({ equipamentoId }: { equipamentoId: string }) {
  const [lista, setLista] = useState<Lista | null>(null);
  const [indisponivel, setIndisponivel] = useState(false);
  const [lendo, setLendo] = useState(false);
  const [baixandoArq, setBaixandoArq] = useState<string | null>(null);
  const [verTodas, setVerTodas] = useState(false);
  const vivo = useRef(true);

  const carregar = useCallback(async () => {
    try {
      const r = await api.get(`/rele-oscilografia/equipamento/${equipamentoId.trim()}`);
      if (vivo.current) { setLista(dado<Lista>(r)); setIndisponivel(false); }
    } catch (e) {
      // 400/404 = DJ sem relé com oscilografia: o card não aparece.
      if (vivo.current && [400, 403, 404].includes(statusDe(e) ?? 0)) setIndisponivel(true);
    }
  }, [equipamentoId]);

  const ocupado = !!lista?.baixando || (lista?.na_fila ?? 0) > 0;
  useEffect(() => {
    vivo.current = true;
    void carregar();
    const t = setInterval(() => void carregar(), ocupado || lendo ? 5_000 : 60_000);
    return () => { vivo.current = false; clearInterval(t); };
  }, [carregar, ocupado, lendo]);

  const baixarDoRele = async () => {
    setLendo(true);
    try {
      // A TON lê a memória do relé (até ~90 s) antes de responder.
      const r = dado<{ iniciado: boolean; motivo?: string; na_memoria?: number; novas?: number }>(
        await api.post(`/rele-oscilografia/equipamento/${equipamentoId.trim()}/baixar`, {}, { timeout: 120_000 }),
      );
      if (!r.iniciado) toast.info(r.motivo ?? 'Já está baixando.');
      else if (r.novas) toast.success(`${r.novas} oscilografia(s) nova(s) na fila`, { description: `${r.na_memoria ?? 0} na memória do relé.` });
      else toast.success('Nenhuma oscilografia nova no relé', { description: `${r.na_memoria ?? 0} na memória, todas já estão no NexON.` });
    } catch (e) {
      toast.error(statusDe(e) === 403 ? 'Sem permissão para baixar do relé' : 'Não foi possível ler o relé', { description: msgErro(e) });
    } finally {
      setLendo(false);
      void carregar();
    }
  };

  const baixarComtrade = async (it: Item) => {
    setBaixandoArq(it.id);
    try {
      const r = await api.get(`/rele-oscilografia/${it.id}/comtrade`, { responseType: 'blob', timeout: 60_000 });
      const url = URL.createObjectURL(r.data as Blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `oscilografia_${(it.ts_inicio ?? it.id).replace(/[:.]/g, '-')}.zip`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      void carregar();
    } catch (e) {
      toast.error('Não foi possível gerar o COMTRADE', { description: msgErro(e) });
    } finally {
      setBaixandoArq(null);
    }
  };

  if (indisponivel || !lista) return null;
  const itens = verTodas ? lista.oscilografias : lista.oscilografias.slice(0, 6);
  const situacao = lista.baixando
    ? `Baixando gravação ${lista.baixando.idx} · ${lista.baixando.progresso}%${lista.na_fila ? ` · ${lista.na_fila} na fila` : ''}`
    : lista.na_fila ? `${lista.na_fila} na fila` : null;

  return (
    <Card className="overflow-hidden">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '12px 16px 8px' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
          <h3 style={{ fontSize: 15, fontWeight: 800, margin: 0 }}>Oscilografias</h3>
          <span style={{ fontSize: 12, color: NX.mudo }}>{situacao ?? `Relé ${lista.rele.nome}`}</span>
        </div>
        <button type="button" onClick={() => void baixarDoRele()} disabled={lendo}
          style={{ height: 36, padding: '0 14px', borderRadius: 10, border: 'none', fontSize: 14, fontWeight: 800, whiteSpace: 'nowrap',
            background: lendo ? NX.acaoOff : NX.acao, color: '#fff', cursor: lendo ? 'default' : 'pointer' }}>
          {lendo ? 'Lendo o relé…' : 'Baixar do relé'}
        </button>
      </div>

      {lista.oscilografias.length === 0 ? (
        <p style={{ fontSize: 13, color: NX.mudo, padding: '0 16px 14px', margin: 0 }}>
          Nenhuma oscilografia no NexON ainda. Use "Baixar do relé" para trazer as que estão na memória do relé.
        </p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          {itens.map((it) => {
            const selo = SELO[it.status];
            return (
              <div key={it.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 16px', borderTop: `1px solid ${NX.linha}` }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1, minWidth: 0 }}>
                  <span style={{ fontSize: 14, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{quando(it.ts_inicio)}</span>
                  <span style={{ fontSize: 12, color: it.status === 'erro' ? NX.bad : NX.mudo, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                    title={it.erro ?? it.motivo ?? undefined}>
                    {it.status === 'erro' ? it.erro ?? 'Falhou' : it.motivo ?? 'Aguardando download'}
                  </span>
                </div>
                {it.nova && <span style={{ fontSize: 11, fontWeight: 800, color: '#fff', background: NX.acao, borderRadius: 999, padding: '2px 8px' }}>Nova</span>}
                <span style={{ fontSize: 12, fontWeight: 800, color: selo.cor, whiteSpace: 'nowrap' }}>{selo.txt}</span>
                {it.status === 'completa' && (
                  <button type="button" onClick={() => void baixarComtrade(it)} disabled={baixandoArq === it.id}
                    style={{ fontSize: 13, fontWeight: 800, color: NX.acao, background: 'none', border: 'none', cursor: 'pointer', whiteSpace: 'nowrap', padding: 0 }}>
                    {baixandoArq === it.id ? 'Gerando…' : 'COMTRADE'}
                  </button>
                )}
              </div>
            );
          })}
          {lista.oscilografias.length > 6 && (
            <button type="button" onClick={() => setVerTodas((v) => !v)}
              style={{ fontSize: 13, fontWeight: 800, color: NX.acao, background: 'none', border: 'none', borderTop: `1px solid ${NX.linha}`, padding: '10px 16px', textAlign: 'left', cursor: 'pointer' }}>
              {verTodas ? 'Ver menos' : `Ver todas (${lista.oscilografias.length})`}
            </button>
          )}
        </div>
      )}
    </Card>
  );
}
