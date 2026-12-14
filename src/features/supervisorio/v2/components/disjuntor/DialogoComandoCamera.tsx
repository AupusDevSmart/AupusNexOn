import { useEffect, useState, type CSSProperties } from 'react';
import { PlayerWebRtc } from '@/features/supervisorio/cameras/components/PlayerWebRtc';
import type { CameraDoEquipamento } from '@/features/supervisorio/cameras/types';
import { NX, NX_MONO, NxDialog } from '../sheets/nxMock';

/** Tempo que o modal do DJ espera o relé ler a posição nova depois do Confirmar. */
export const TEMPO_LIMITE_COMANDO_S = 30;

/**
 * Confirmação de Abrir/Fechar do DJ com a câmera que mostra o painel (NEXON-219).
 * Vídeo ao vivo de ponta a ponta em cima (WebRTC, cai para HLS) com «AO VIVO», o nome da câmera e
 * o relógio; embaixo, três estados:
 *  1. Confirmar: «Fechar <DJ>?» + o que acontece + Cancelar / «Confirmar fechamento|abertura».
 *  2. Executando: aguardando o retorno do disjuntor (até 30 s; quem decide é o modal do DJ).
 *  3. Feito: «Disjuntor fechado · confirmado pelo equipamento» — o modal fecha o diálogo em ~2 s.
 *
 * - Esc / clique fora fecham a qualquer momento: só para de assistir, o comando segue e o
 *   resultado chega no aviso e no Histórico de eventos.
 * - Esperando um Fechar: «Abrir agora» manda o Abrir direto, sem nova confirmação.
 * - `bloqueio` (intertravamento do Fechar, lido ao vivo): desabilita o Confirmar e mostra o motivo.
 * - Câmera fora do ar nunca bloqueia: o player mostra «Câmera indisponível» e o comando segue.
 */
export function DialogoComandoCamera({ camera, acao, nome, oQue, nota, executando, concluido, bloqueio, onAbrirAgora, onCancelar, onConfirmar }: {
  camera: CameraDoEquipamento | null;
  acao: 'Abrir' | 'Fechar' | null;
  nome: string;
  /** «disjuntor» ou «soft-starter». */
  oQue: string;
  nota: string;
  executando: boolean;
  /** Texto do estado final (posição confirmada pelo relé); `null` enquanto não houver. */
  concluido?: string | null;
  /** Motivo que impede o comando agora (só no Fechar); `null` = liberado. */
  bloqueio?: string | null;
  /** Presente enquanto um Fechar espera a confirmação: abre na hora. */
  onAbrirAgora?: () => void;
  onCancelar: () => void;
  onConfirmar: () => void;
}) {
  const aberto = !!camera && !!acao;
  const fechar = acao === 'Fechar';
  const desabilitado = !!bloqueio;
  const btn: CSSProperties = { flex: 1, minHeight: 48, borderRadius: 12, fontSize: 15, textAlign: 'center' };
  return (
    <NxDialog open={aberto} onClose={onCancelar} label={`Confirmar ${acao?.toLowerCase() ?? 'comando'} com câmera`} width={780} semPadding className="nx-lexend">
      {camera && (
        <div style={{ position: 'relative', width: '100%', aspectRatio: '16 / 9', maxHeight: '56dvh', background: '#000', flex: 'none' }}>
          <div style={{ position: 'absolute', inset: 0 }}>
            <PlayerWebRtc cameraId={camera.id} cameraNome={camera.nome} online={camera.online} />
          </div>
          {camera.online && (
            <span style={{ ...pilula, left: 12, top: 12, fontWeight: 700 }}>
              <span aria-hidden style={{ width: 7, height: 7, borderRadius: 4, background: NX.bad, flex: 'none' }} />
              AO VIVO
            </span>
          )}
          <span style={{ ...pilula, right: 12, top: 12, fontWeight: 600, maxWidth: camera.online ? 'calc(100% - 120px)' : 'calc(100% - 24px)' }}>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{camera.nome}</span>
          </span>
          {camera.online && <Relogio />}
        </div>
      )}
      <div style={{ padding: '18px 22px 20px', display: 'flex', flexDirection: 'column' }}>
        {concluido ? (
          <span role="status" aria-live="polite" style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 16, fontWeight: 700, color: NX.ok }}>
            <span aria-hidden style={{ width: 9, height: 9, borderRadius: 5, background: NX.ok, flex: 'none' }} />
            {concluido}
          </span>
        ) : executando ? (
          <>
            <span role="status" aria-live="polite" style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 16, fontWeight: 700 }}>
              <span aria-hidden className="nxw-pulse" style={{ width: 9, height: 9, borderRadius: 5, background: NX.warn, flex: 'none' }} />
              Executando… aguardando retorno do {oQue}
            </span>
            <span style={{ fontSize: 13, color: NX.mudo, marginTop: 4 }}>Acompanhe pela câmera. Tempo limite: {TEMPO_LIMITE_COMANDO_S} s.</span>
            {onAbrirAgora && (
              <button type="button" onClick={onAbrirAgora}
                style={{ ...btn, flex: 'none', marginTop: 16, width: '100%', fontWeight: 800, background: NX.texto, color: NX.card }}>
                Abrir agora
              </button>
            )}
            <button type="button" onClick={onCancelar}
              style={{ alignSelf: 'flex-end', marginTop: 10, minHeight: 32, fontSize: 13, fontWeight: 700, color: NX.mudo }}>
              Fechar janela (o comando continua)
            </button>
          </>
        ) : (
          <>
            <span style={{ fontSize: 18, fontWeight: 800, color: NX.texto }}>{acao} {nome}?</span>
            <span style={{ fontSize: 14, color: NX.mudo, marginTop: 4 }}>{nota}</span>
            {bloqueio && <span role="alert" style={{ fontSize: 13, color: NX.bad, fontWeight: 700, marginTop: 8 }}>{bloqueio}</span>}
            <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
              <button type="button" onClick={onCancelar}
                style={{ ...btn, fontWeight: 700, border: `1px solid ${NX.borda}`, background: NX.card, color: NX.texto }}>
                Cancelar
              </button>
              <button type="button" onClick={onConfirmar} disabled={desabilitado}
                style={{
                  ...btn, fontWeight: 800,
                  ...(desabilitado
                    ? { background: NX.trilho, color: NX.neutro }
                    : fechar ? { background: NX.acao, color: '#FFFFFF' } : { background: NX.texto, color: NX.card }),
                }}>
                {fechar ? 'Confirmar fechamento' : 'Confirmar abertura'}
              </button>
            </div>
          </>
        )}
      </div>
    </NxDialog>
  );
}

const pilula: CSSProperties = {
  position: 'absolute', display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px', borderRadius: 999,
  background: 'rgba(0,0,0,0.55)', color: '#FFFFFF', fontSize: 12, whiteSpace: 'nowrap', pointerEvents: 'none',
};

/** Data e hora do navegador sobre o vídeo, a cada segundo (referência para quem assiste a manobra). */
function Relogio() {
  const [agora, setAgora] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setAgora(new Date()), 1000);
    return () => window.clearInterval(t);
  }, []);
  return (
    <span aria-hidden style={{ position: 'absolute', right: 12, bottom: 10, fontFamily: NX_MONO, fontSize: 11, color: 'rgba(255,255,255,0.8)', pointerEvents: 'none', textShadow: '0 1px 2px rgba(0,0,0,0.6)' }}>
      {agora.toLocaleDateString('pt-BR')} {agora.toLocaleTimeString('pt-BR')}
    </span>
  );
}
