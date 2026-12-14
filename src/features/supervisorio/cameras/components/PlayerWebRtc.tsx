import { Loader2, VideoOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { useStreamCamera } from '../hooks/useStreamCamera';
import { PlayerHls } from './PlayerHls';

/** Sem imagem nisso depois de começar o WebRTC: cai para o HLS. */
const LIMITE_WEBRTC_MS = 3_000;
/** Espera curta pelos candidatos ICE antes do POST (sem trickle: o servidor de mídia tem IP público). */
const ESPERA_ICE_MS = 400;

interface PlayerWebRtcProps {
  cameraId: string;
  cameraNome?: string;
  /** `false` (câmera fora do ar no cadastro): mostra «Câmera indisponível» sem pedir vídeo. */
  online?: boolean;
  className?: string;
}

/**
 * NEXON-219: vídeo ao vivo de baixa latência (< 1 s) para o diálogo de comando do DJ.
 * WHEP: `RTCPeerConnection` só recebendo vídeo, oferta SDP por POST no `webrtc_url` de
 * `GET /cameras/:id/stream`. Sem `webrtc_url`, erro ou 3 s sem imagem → `PlayerHls`.
 * Câmera offline → «Câmera indisponível» (nunca bloqueia o comando). Fecha a conexão
 * (e a sessão WHEP, quando o servidor expõe o `Location`) ao desmontar.
 */
export function PlayerWebRtc({ cameraId, cameraNome, online = true, className }: PlayerWebRtcProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const stream = useStreamCamera(cameraId, online);
  const [modo, setModo] = useState<'webrtc' | 'hls'>('webrtc');
  const [tocando, setTocando] = useState(false);

  const estado = stream.data?.estado;
  const webrtc = estado === 'publicando' ? resolverUrl(stream.data?.webrtc_url, stream.data?.hls_url) : null;
  const semWebrtc = !!stream.data && estado === 'publicando' && !webrtc;

  // A URL leva o token e pode mudar a cada renovação do stream (30 s): fixa a primeira para a
  // conexão não ser refeita enquanto o vídeo toca.
  const [urlFixa, setUrlFixa] = useState<string | null>(null);
  useEffect(() => { if (webrtc && !urlFixa) setUrlFixa(webrtc); }, [webrtc, urlFixa]);

  // Recomeça no WebRTC ao trocar de câmera.
  useEffect(() => { setModo('webrtc'); setTocando(false); setUrlFixa(null); }, [cameraId]);
  // Servidor sem WebRTC ligado: HLS direto.
  useEffect(() => { if (semWebrtc) setModo('hls'); }, [semWebrtc]);

  useEffect(() => {
    const video = videoRef.current;
    const webrtc = urlFixa;
    if (modo !== 'webrtc' || !webrtc || !video) return undefined;
    let vivo = true;
    let sessao: string | null = null;
    const ctrl = new AbortController();
    const pc = new RTCPeerConnection({ bundlePolicy: 'max-bundle' });
    const cair = () => { if (vivo) setModo('hls'); };
    const limite = window.setTimeout(cair, LIMITE_WEBRTC_MS);

    pc.addTransceiver('video', { direction: 'recvonly' });
    pc.ontrack = (ev) => {
      const [fluxo] = ev.streams;
      video.srcObject = fluxo ?? new MediaStream([ev.track]);
      video.play().catch(() => undefined);
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') cair();
    };
    const aoTocar = () => { if (!vivo) return; window.clearTimeout(limite); setTocando(true); };
    video.addEventListener('playing', aoTocar);

    const fecharSessao = () => {
      if (!sessao) return;
      const url = sessao;
      sessao = null;
      fetch(url, { method: 'DELETE', keepalive: true }).catch(() => undefined);
    };

    (async () => {
      try {
        await pc.setLocalDescription(await pc.createOffer());
        await esperarIce(pc, ESPERA_ICE_MS, ctrl.signal);
        if (!vivo) return;
        const r = await fetch(webrtc, {
          method: 'POST',
          headers: { 'Content-Type': 'application/sdp' },
          body: pc.localDescription?.sdp ?? '',
          signal: ctrl.signal,
        });
        if (!r.ok) throw new Error(`WHEP ${r.status}`);
        sessao = urlSessao(webrtc, r.headers.get('Location'));
        if (!vivo) { fecharSessao(); return; }
        const sdp = await r.text();
        if (!vivo) return;
        await pc.setRemoteDescription({ type: 'answer', sdp });
      } catch {
        cair();
      }
    })();

    return () => {
      vivo = false;
      window.clearTimeout(limite);
      ctrl.abort();
      video.removeEventListener('playing', aoTocar);
      pc.ontrack = null;
      pc.onconnectionstatechange = null;
      pc.close();
      video.pause();
      video.srcObject = null;
      setTocando(false);
      // Libera a sessão no servidor de mídia (ao desmontar e ao cair para o HLS);
      // falha aqui não importa (ela expira sozinha).
      fecharSessao();
    };
  }, [modo, urlFixa]);

  if (!online || estado === 'offline' || stream.isError) {
    return (
      <div className={cn('relative h-full w-full bg-black', className)}>
        <Aviso icone texto="Câmera indisponível" detalhe="O comando funciona normalmente sem o vídeo." />
      </div>
    );
  }

  if (modo === 'hls') return <PlayerHls cameraId={cameraId} cameraNome={cameraNome} className={className} />;

  return (
    <div className={cn('relative h-full w-full bg-black', className)}>
      <video ref={videoRef} className="h-full w-full object-contain" muted autoPlay playsInline aria-label="Vídeo ao vivo" />
      {!tocando && <Aviso texto="Conectando…" />}
    </div>
  );
}

/** `webrtc_url` pode vir relativo (`/midia/webrtc/...`): resolve no host do HLS (mesmo servidor de mídia). */
function resolverUrl(webrtc: string | null | undefined, hls: string | null | undefined): string | null {
  if (!webrtc) return null;
  try {
    return new URL(webrtc, hls || window.location.origin).toString();
  } catch {
    return null;
  }
}

/**
 * URL da sessão WHEP para o DELETE. O MediaMTX devolve o `Location` como caminho absoluto
 * dele (`/cam-x/whep/<uuid>`), sem o prefixo do nginx (`/midia/webrtc`): resolver contra a
 * `webrtc_url` perderia o prefixo. Monta a partir da própria `webrtc_url`: caminho até `/whep`
 * + `/<último trecho do Location>`, com a mesma query (token).
 */
function urlSessao(webrtc: string, location: string | null | undefined): string | null {
  if (!location) return null;
  try {
    const id = location.split(/[?#]/)[0].split('/').filter(Boolean).pop();
    if (!id || id === 'whep') return null;
    const u = new URL(webrtc);
    const i = u.pathname.lastIndexOf('/whep');
    const base = i >= 0 ? u.pathname.slice(0, i + '/whep'.length) : u.pathname.replace(/\/+$/, '');
    u.pathname = `${base}/${id}`;
    u.hash = '';
    return u.toString();
  } catch {
    return null;
  }
}

function esperarIce(pc: RTCPeerConnection, ms: number, signal?: AbortSignal): Promise<void> {
  if (pc.iceGatheringState === 'complete' || signal?.aborted) return Promise.resolve();
  return new Promise((ok) => {
    const t = window.setTimeout(fim, ms);
    function fim() {
      window.clearTimeout(t);
      pc.removeEventListener('icegatheringstatechange', mudou);
      signal?.removeEventListener('abort', fim);
      ok();
    }
    function mudou() { if (pc.iceGatheringState === 'complete') fim(); }
    pc.addEventListener('icegatheringstatechange', mudou);
    signal?.addEventListener('abort', fim);
  });
}

function Aviso({ texto, detalhe, icone }: { texto: string; detalhe?: string; icone?: boolean }) {
  return (
    <div role="status" className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/70 px-4 text-center text-white/80">
      {icone ? <VideoOff className="h-6 w-6" aria-hidden /> : <Loader2 className="h-5 w-5 animate-spin" aria-hidden />}
      <span className="text-sm">{texto}</span>
      {detalhe && <span className="max-w-full text-[11px] text-white/55">{detalhe}</span>}
    </div>
  );
}
