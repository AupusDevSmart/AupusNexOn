import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { toast } from 'sonner';
import { api } from '@/config/api';
import { NX } from './nxMock';
import { corpo, erroMsg } from './pivoPartes';

interface Feriado { data: string; nome: string; origem: 'aneel' | 'cadastro'; id?: string; recorrente?: boolean }
interface Lista { ano: number; pode_editar: boolean; feriados: Feriado[] }

const dataBr = (iso: string) => iso.split('-').reverse().slice(0, 2).join('/');
const SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const diaSem = (iso: string) => SEMANA[new Date(`${iso}T12:00:00`).getDay()];

/**
 * Feriados sem horário de ponta (NEXON-215): a ponta só bloqueia de segunda a sexta, fora
 * destes dias. Lista da ANEEL fixa; Admin/analistas incluem extras (valem para todos os pivôs).
 */
export function PivoFeriadosPonta({ pivoId }: { pivoId: string }) {
  const [aberto, setAberto] = useState(false);
  const [ano, setAno] = useState(() => new Date().getFullYear());
  const [lista, setLista] = useState<Lista | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [novo, setNovo] = useState({ data: '', nome: '', recorrente: false });
  const [enviando, setEnviando] = useState(false);

  const carregar = useCallback(() => {
    setErro(null);
    api.get(`/pivos/${pivoId}/feriados-ponta`, { params: { ano } })
      .then((r) => setLista(corpo<Lista>(r)))
      .catch((e) => setErro(erroMsg(e)));
  }, [pivoId, ano]);
  useEffect(() => { if (aberto) carregar(); }, [aberto, carregar]);

  const incluir = async () => {
    setEnviando(true);
    try {
      await api.post(`/pivos/${pivoId}/feriados-ponta`, novo);
      toast.success('Feriado incluído', { description: 'Sem bloqueio de ponta neste dia, em todos os pivôs.' });
      setNovo({ data: '', nome: '', recorrente: false });
      carregar();
    } catch (e) { toast.error('Não incluiu', { description: erroMsg(e) }); }
    finally { setEnviando(false); }
  };
  const remover = async (f: Feriado) => {
    if (!f.id || !window.confirm(`Remover ${f.nome} (${dataBr(f.data)})? A ponta volta a bloquear neste dia em todos os pivôs.`)) return;
    try { await api.delete(`/pivos/${pivoId}/feriados-ponta/${f.id}`); toast.success('Feriado removido'); carregar(); }
    catch (e) { toast.error('Não removeu', { description: erroMsg(e) }); }
  };

  const campo: CSSProperties = { height: 36, borderRadius: 10, border: `1px solid ${NX.borda}`, padding: '0 10px', fontSize: 14, color: NX.texto, background: NX.card };
  const botaoTexto: CSSProperties = { background: 'none', border: 0, padding: 0, color: NX.azul, fontWeight: 700, fontSize: 13, cursor: 'pointer' };

  return (
    <div style={{ borderTop: `1px solid ${NX.linha}`, padding: '12px 0', display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <span style={{ fontSize: 13, color: NX.mudo }}>Sábados, domingos e feriados nacionais ficam sem bloqueio.</span>
        <button type="button" style={botaoTexto} onClick={() => setAberto((a) => !a)} aria-expanded={aberto}>
          {aberto ? 'Ocultar feriados' : 'Ver feriados'}
        </button>
      </div>
      {aberto && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <button type="button" style={botaoTexto} onClick={() => setAno((a) => a - 1)} aria-label="Ano anterior">‹</button>
            <span style={{ fontSize: 14, fontWeight: 800, color: NX.texto }}>{ano}</span>
            <button type="button" style={botaoTexto} onClick={() => setAno((a) => a + 1)} aria-label="Próximo ano">›</button>
          </div>
          {erro && <span style={{ fontSize: 13, color: NX.bad }}>{erro}</span>}
          {!lista && !erro && <span style={{ fontSize: 13, color: NX.mudo }}>Carregando…</span>}
          {lista && (
            <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
              {lista.feriados.map((f) => (
                <li key={`${f.data}-${f.nome}`} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14, color: NX.texto }}>
                  <span style={{ width: 70, fontVariantNumeric: 'tabular-nums', fontWeight: 700 }}>{dataBr(f.data)} <span style={{ color: NX.mudo, fontWeight: 400 }}>{diaSem(f.data)}</span></span>
                  <span style={{ flex: 1 }}>{f.nome}{f.origem === 'cadastro' && <span style={{ color: NX.mudo }}> · incluído{f.recorrente ? ', todo ano' : ''}</span>}</span>
                  {f.origem === 'cadastro' && lista.pode_editar && (
                    <button type="button" style={{ ...botaoTexto, color: NX.bad }} onClick={() => remover(f)}>Remover</button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {lista?.pode_editar && (
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
              <input type="date" aria-label="Data do feriado" value={novo.data} onChange={(e) => setNovo({ ...novo, data: e.target.value })} style={campo} />
              <input type="text" aria-label="Nome do feriado" placeholder="Nome" maxLength={120} value={novo.nome} onChange={(e) => setNovo({ ...novo, nome: e.target.value })} style={{ ...campo, flex: 1, minWidth: 140 }} />
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: NX.texto }}>
                <input type="checkbox" checked={novo.recorrente} onChange={(e) => setNovo({ ...novo, recorrente: e.target.checked })} /> Todo ano
              </label>
              <button type="button" disabled={enviando || !novo.data || novo.nome.trim().length < 2} onClick={incluir}
                style={{ ...botaoTexto, opacity: enviando || !novo.data || novo.nome.trim().length < 2 ? 0.5 : 1 }}>Incluir</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
