import { useState, type CSSProperties, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { IcoX, NX, NxStyle } from '@/features/supervisorio/v2/components/sheets/nxMock';
import { ConfigCanaisRele } from './ConfigCanaisRele';
import { dataHora } from './formato';
import { useAcertarRelogioRele, useBaixarOscilografia, useListaOscilografias } from './hooks';
import { usePapel, useUserStore } from '@/store/useUserStore';
import { isGlobal } from '@/store/papeis';
import type { OscilografiaItem, StatusOscilografia } from './tipos';

export interface PainelOscilografiasProps {
  equipamentoId: string;
  aberto: boolean;
  onFechar: () => void;
}

/**
 * Painel de 360 px com as oscilografias do disjuntor, por cima do modal do DJ (tela cheia no
 * celular) — mockup web-modal (NEXON-219). Cabeçalho «Oscilografias» · «N salvas no NexON» ·
 * baixar nova do relé · fechar; linhas = bolinha (Nova vermelha, Pendente âmbar, Analisada cinza
 * clara) + proteção + «dia · hora» + etiqueta à direita. Clicar numa abre a «Análise do trip».
 */
export function PainelOscilografias({ equipamentoId, aberto, onFechar }: PainelOscilografiasProps) {
  const navigate = useNavigate();
  const lista = useListaOscilografias(equipamentoId, aberto);
  const baixar = useBaixarOscilografia(equipamentoId);
  const relogio = useAcertarRelogioRele(equipamentoId);
  const equipeAupus = isGlobal(usePapel());
  const podeMapear = useUserStore((s) => s.hasPermission('equipamentos.manage'));
  const [canais, setCanais] = useState(false);
  const itens = lista.data?.itens ?? [];
  const emDownload = itens.find((i) => i.status === 'baixando');
  const bloqueado = !!emDownload || baixar.isPending;
  const salvas = itens.filter((i) => i.status !== 'baixando' && i.status !== 'erro').length;

  const abrir = (o: OscilografiaItem) => {
    onFechar();
    navigate(`/supervisorio/analise-trip/${encodeURIComponent(o.id)}`);
  };

  return (
    <Dialog open={aberto} onOpenChange={(o) => { if (!o) onFechar(); }}>
      <DialogContent
        className="nx-eq nx-lexend w-full max-w-full gap-0 overflow-hidden border-0 p-0 flex flex-col sm:max-w-[360px] sm:inset-y-3 sm:right-3 sm:rounded-[18px] [&>button:last-child]:hidden"
        style={{ background: NX.card, boxShadow: '0 20px 48px rgba(22,22,51,0.16)' }}
      >
        <NxStyle />
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '20px 16px 0 24px' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <DialogTitle style={{ margin: 0, fontSize: 17, fontWeight: 700, color: NX.texto }}>Oscilografias</DialogTitle>
            <DialogDescription style={{ margin: '2px 0 0', fontSize: 12, color: NX.mudo }}>
              {lista.isLoading ? 'Carregando…' : `${salvas} ${salvas === 1 ? 'salva' : 'salvas'} no NexON`}
            </DialogDescription>
          </div>
          <button
            type="button"
            onClick={() => baixar.mutate()}
            disabled={bloqueado}
            aria-label="Baixar nova do relé"
            title={emDownload ? 'Espere a oscilografia atual terminar de baixar' : 'Baixar nova do relé'}
            style={{ ...icone, color: bloqueado ? NX.desab : NX.ok }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19h14" />
            </svg>
          </button>
          {equipeAupus && (
            <button
              type="button"
              onClick={() => relogio.mutate()}
              disabled={relogio.isPending}
              aria-label="Acertar relógio do relé"
              title="Acertar o relógio do relé com a hora de Brasília (as oscilografias usam o relógio dele)"
              style={{ ...icone, color: relogio.isPending ? NX.desab : NX.mudo }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" />
              </svg>
            </button>
          )}
          {podeMapear && (
            <button
              type="button"
              onClick={() => setCanais(true)}
              aria-label="Canais do relé"
              title="Canais do relé: tipo de cada digital (TRIP, partida, 52…), RTP/RTC real e ajuste do 78"
              style={{ ...icone, color: NX.mudo }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" />
              </svg>
            </button>
          )}
          <button type="button" aria-label="Fechar" onClick={onFechar} style={icone}>
            <IcoX size={16} />
          </button>
        </div>

        {bloqueado && (
          <div role="status" aria-live="polite" style={{ margin: '12px 24px 0', fontSize: 12, color: NX.mudo, display: 'flex', alignItems: 'center', gap: 8 }}>
            <span aria-hidden className="nxw-pulse" style={{ width: 6, height: 6, borderRadius: 3, background: NX.ok, flex: 'none' }} />
            {baixar.isPending ? 'Pedindo ao relé…' : `Baixando do relé… ${progresso(emDownload?.progresso)}%`}
          </div>
        )}
        {baixar.erro && (
          <p role="alert" style={{ margin: '12px 24px 0', fontSize: 12, color: NX.bad }}>{baixar.erro}</p>
        )}

        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', marginTop: 14, padding: '0 8px 12px' }}>
          {lista.isLoading ? (
            <Esqueleto />
          ) : lista.isError ? (
            <Vazio>
              Não foi possível carregar as oscilografias.{' '}
              <button type="button" onClick={() => void lista.refetch()} style={{ color: NX.acao, fontWeight: 800, textDecoration: 'underline' }}>Tentar de novo</button>
            </Vazio>
          ) : itens.length === 0 ? (
            <Vazio>Nenhuma oscilografia ainda. Ela é baixada sozinha quando o relé atua.</Vazio>
          ) : (
            <ul style={{ listStyle: 'none', margin: 0, padding: 0 }} aria-label="Oscilografias do disjuntor">
              {itens.map((o) => <Item key={o.id} o={o} onAbrir={abrir} />)}
            </ul>
          )}
        </div>
        {podeMapear && <ConfigCanaisRele equipamentoId={equipamentoId} aberto={canais} onFechar={() => setCanais(false)} />}
      </DialogContent>
    </Dialog>
  );
}

const icone: CSSProperties = { width: 36, height: 36, borderRadius: 10, flex: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: NX.mudo };
const progresso = (p?: number) => Math.max(0, Math.min(100, Math.round(p || 0)));

/** Bolinha e etiqueta por status: Nova vermelha, Pendente âmbar, Analisada cinza clara (sem etiqueta). */
const PONTO: Record<StatusOscilografia, string> = { nova: NX.bad, pendente: NX.warn, analisada: NX.off, baixando: NX.ok, erro: NX.desab };
function etiqueta(o: OscilografiaItem): { texto: string; cor: string } | null {
  switch (o.status) {
    case 'nova': return { texto: 'Nova', cor: NX.bad };
    case 'pendente': return { texto: 'Pendente', cor: NX.warn };
    case 'baixando': return { texto: `${progresso(o.progresso)}%`, cor: NX.mudo };
    case 'erro': return { texto: 'Falhou', cor: NX.mudo };
    default: return null;
  }
}

function Item({ o, onAbrir }: { o: OscilografiaItem; onAbrir: (o: OscilografiaItem) => void }) {
  const abrivel = o.status !== 'baixando' && o.status !== 'erro';
  const titulo = o.rotulo || (o.origem === 'manual' ? 'Pedida manualmente' : 'Abertura sem comando');
  const [dia, hora] = dataHora(o.disparo_em).split(' ');
  const tag = etiqueta(o);
  const conteudo = (
    <>
      <span aria-hidden className={o.status === 'baixando' ? 'nxw-pulse' : undefined} style={{ width: 8, height: 8, borderRadius: 4, flex: 'none', background: PONTO[o.status] ?? NX.desab }} />
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: 'block', fontWeight: 600, fontSize: 14, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{titulo}</span>
        <span style={{ display: 'block', fontSize: 12, color: NX.mudo, marginTop: 1 }}>{dia}{hora ? ` · ${hora}` : ''}</span>
      </span>
      {tag && <span style={{ fontSize: 11, fontWeight: 600, color: tag.cor, flex: 'none' }}>{tag.texto}</span>}
    </>
  );
  const estilo: CSSProperties = {
    width: '100%', minHeight: 44, display: 'flex', alignItems: 'center', gap: 12, padding: '10px 16px', boxSizing: 'border-box', borderRadius: 12, color: NX.texto,
  };
  return (
    <li>
      {abrivel ? (
        <button type="button" onClick={() => onAbrir(o)} className="hover:bg-muted/60 transition-colors" style={estilo}
          aria-label={`Abrir análise de ${titulo}, ${dataHora(o.disparo_em)}${tag ? `, ${tag.texto}` : ', analisada'}`}>
          {conteudo}
        </button>
      ) : (
        <div style={estilo} title={o.status === 'erro' && o.erro ? o.erro : undefined}>{conteudo}</div>
      )}
    </li>
  );
}

function Vazio({ children }: { children: ReactNode }) {
  return <p style={{ margin: '32px 16px', fontSize: 14, color: NX.mudo, textAlign: 'center', lineHeight: 1.5 }}>{children}</p>;
}

function Esqueleto() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '0 8px' }} aria-busy="true" aria-label="Carregando oscilografias">
      {[0, 1, 2].map((k) => (
        <div key={k} className="nxw-pulse" style={{ height: 44, borderRadius: 12, background: NX.trilho }} />
      ))}
    </div>
  );
}

export default PainelOscilografias;
