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
  pendente: { txt: 'Na fila', cor: NX.mudo },
  erro: { txt: 'Erro', cor: NX.bad },
};

// Animações do card (barra listrada andando, barra indeterminada, ponto pulsando, linha nova).
const CSS = `
@keyframes osc-listra { from { background-position: 0 0 } to { background-position: 28px 0 } }
@keyframes osc-vai { 0% { left: -35% } 100% { left: 100% } }
@keyframes osc-pulso { 0%, 100% { opacity: 1; transform: scale(1) } 50% { opacity: .35; transform: scale(.7) } }
@keyframes osc-chega { from { background: color-mix(in srgb, ${NX.ok} 16%, transparent) } to { background: transparent } }
@keyframes osc-gira { to { transform: rotate(360deg) } }
.osc-fill { transition: width .6s ease; background-image: linear-gradient(45deg, rgba(255,255,255,.22) 25%, transparent 25%, transparent 50%, rgba(255,255,255,.22) 50%, rgba(255,255,255,.22) 75%, transparent 75%); background-size: 28px 28px; animation: osc-listra 1s linear infinite }
.osc-indet { position: absolute; top: 0; bottom: 0; width: 35%; border-radius: 999px; animation: osc-vai 1.2s ease-in-out infinite }
.osc-ponto { animation: osc-pulso 1.1s ease-in-out infinite }
.osc-chegou { animation: osc-chega 2.4s ease-out }
.osc-gira { animation: osc-gira .8s linear infinite }
@media (prefers-reduced-motion: reduce) { .osc-fill, .osc-indet, .osc-ponto, .osc-chegou, .osc-gira { animation: none } .osc-indet { left: 0; width: 100% } }
`;

/** Barra de progresso: `pct` null = indeterminada (lendo o relé). */
function Barra({ pct, altura = 6 }: { pct: number | null; altura?: number }) {
  return (
    <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? undefined}
      style={{ position: 'relative', height: altura, borderRadius: 999, background: NX.linha, overflow: 'hidden' }}>
      {pct == null
        ? <div className="osc-indet" style={{ background: NX.acao }} />
        : <div className="osc-fill" style={{ width: `${Math.max(2, Math.min(100, pct))}%`, height: '100%', borderRadius: 999, backgroundColor: NX.acao }} />}
    </div>
  );
}

const Giro = () => (
  <span className="osc-gira" aria-hidden="true"
    style={{ display: 'inline-block', width: 14, height: 14, borderRadius: '50%', border: '2px solid rgba(255,255,255,.45)', borderTopColor: '#fff' }} />
);

export function OscilografiasCard({ equipamentoId }: { equipamentoId: string }) {
  const [lista, setLista] = useState<Lista | null>(null);
  const [indisponivel, setIndisponivel] = useState(false);
  const [lendo, setLendo] = useState(false);
  const [baixandoArq, setBaixandoArq] = useState<string | null>(null);
  const [verTodas, setVerTodas] = useState(false);
  const vivo = useRef(true);
  const completasAntes = useRef<Set<string> | null>(null);
  const [recemChegadas, setRecemChegadas] = useState<ReadonlySet<string>>(() => new Set());

  const carregar = useCallback(async () => {
    try {
      const r = await api.get(`/rele-oscilografia/equipamento/${equipamentoId.trim()}`);
      if (!vivo.current) return;
      const l = dado<Lista>(r);
      // Gravação que acabou de completar: avisa e destaca a linha.
      const agora = new Set(l.oscilografias.filter((o) => o.status === 'completa').map((o) => o.id));
      if (completasAntes.current) {
        const novas = [...agora].filter((id) => !completasAntes.current!.has(id));
        if (novas.length) {
          setRecemChegadas(new Set(novas));
          toast.success(novas.length > 1 ? `${novas.length} oscilografias baixadas` : 'Oscilografia baixada', { description: 'Já dá para baixar o COMTRADE.' });
        }
      }
      completasAntes.current = agora;
      setLista(l); setIndisponivel(false);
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
  const ativas = [...lista.oscilografias].sort((a, b) => (b.status === 'baixando' ? 1 : 0) - (a.status === 'baixando' ? 1 : 0));
  const itensOrd = verTodas ? ativas : ativas.slice(0, 6);
  // Lote = o que não deu erro; progresso geral = baixadas + fração da que está descendo.
  const lote = lista.oscilografias.filter((o) => o.status !== 'erro');
  const feitas = lote.filter((o) => o.status === 'completa').length;
  const pctAtual = lista.baixando?.progresso ?? 0;
  const pctGeral = lote.length ? ((feitas + (lista.baixando ? pctAtual / 100 : 0)) / lote.length) * 100 : 0;
  const mostraBarra = lendo || ocupado;
  const situacao = lendo
    ? 'Lendo a memória do relé…'
    : ocupado
      ? `${feitas} de ${lote.length} baixadas${lista.baixando ? ` · atual ${pctAtual}%` : ''}${lista.na_fila ? ` · ${lista.na_fila} na fila` : ''}`
      : `Relé ${lista.rele.nome}${feitas ? ` · ${feitas} baixada${feitas > 1 ? 's' : ''}` : ''}`;
  const travado = lendo || ocupado;

  return (
    <Card className="overflow-hidden">
      <style>{CSS}</style>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '12px 16px 12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <h3 style={{ fontSize: 15, fontWeight: 800, margin: 0 }}>Oscilografias</h3>
            <span aria-live="polite" style={{ fontSize: 12, color: NX.mudo, fontVariantNumeric: 'tabular-nums' }}>{situacao}</span>
          </div>
          <button type="button" onClick={() => void baixarDoRele()} disabled={travado}
            title={ocupado ? 'O relé entrega uma gravação por vez; as novas entram na fila.' : undefined}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 8, height: 36, padding: '0 14px', borderRadius: 10, border: 'none', fontSize: 14, fontWeight: 800,
              whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', background: travado ? NX.acaoOff : NX.acao, color: '#fff', cursor: travado ? 'default' : 'pointer',
              transition: 'background .2s' }}>
            {travado && <Giro />}
            {lendo ? 'Lendo o relé…' : ocupado ? `Baixando… ${Math.round(pctGeral)}%` : 'Baixar do relé'}
          </button>
        </div>
        {mostraBarra && <Barra pct={lendo ? null : pctGeral} />}
      </div>

      {lista.oscilografias.length === 0 ? (
        <p style={{ fontSize: 13, color: NX.mudo, padding: '0 16px 14px', margin: 0 }}>
          Nenhuma oscilografia no NexON ainda. Use "Baixar do relé" para trazer as que estão na memória do relé.
        </p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          {itensOrd.map((it) => {
            const selo = SELO[it.status];
            const descendo = it.status === 'baixando';
            return (
              <div key={it.id} className={recemChegadas.has(it.id) ? 'osc-chegou' : undefined}
                style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 16px', borderTop: `1px solid ${NX.linha}` }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: 1, minWidth: 0 }}>
                  <span style={{ fontSize: 14, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{quando(it.ts_inicio)}</span>
                  {descendo ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <div style={{ flex: 1, maxWidth: 260 }}><Barra pct={pctAtual} altura={5} /></div>
                      <span style={{ fontSize: 12, fontWeight: 700, color: NX.acao, fontVariantNumeric: 'tabular-nums' }}>{pctAtual}%</span>
                    </div>
                  ) : (
                    <span style={{ fontSize: 12, color: it.status === 'erro' ? NX.bad : NX.mudo, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                      title={it.erro ?? it.motivo ?? undefined}>
                      {it.status === 'erro' ? it.erro ?? 'Falhou' : it.motivo ?? 'Aguardando a vez na fila'}
                    </span>
                  )}
                </div>
                {it.nova && <span style={{ fontSize: 11, fontWeight: 800, color: '#fff', background: NX.acao, borderRadius: 999, padding: '2px 8px' }}>Nova</span>}
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 800, color: selo.cor, whiteSpace: 'nowrap' }}>
                  {descendo && <span className="osc-ponto" aria-hidden="true" style={{ width: 7, height: 7, borderRadius: '50%', background: NX.acao }} />}
                  {selo.txt}
                </span>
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
