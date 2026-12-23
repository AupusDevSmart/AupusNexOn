import { Maximize, Maximize2, VideoOff, X, type LucideIcon } from 'lucide-react';
import { forwardRef, useRef, type MouseEvent } from 'react';
import { cn } from '@/lib/utils';
import { useAbaVisivel } from '../hooks/useAbaVisivel';
import { MAXIMO_GRADE } from '../hooks/useGradeCameras';
import type { Camera } from '../types';
import { horaCurta } from '../utils/eventos';
import { miniaturaComVersao } from '../utils/midia';
import { alternarTelaCheia } from '../utils/tela-cheia';
import { BOTAO_SECUNDARIO } from './estilo-filtro';
import { PlayerHls } from './PlayerHls';
import { SeletorModo, type ModoPlayer } from './SeletorModo';

/** Aba do navegador escondida por mais que isto: a grade solta os vídeos (a internet da usina agradece). */
const PAUSA_ESCONDIDA_MS = 60_000;

/** Colunas da grade no computador para `n` câmeras. */
export function colunasGrade(n: number): 1 | 2 | 3 {
  return n <= 1 ? 1 : n <= 4 ? 2 : 3;
}
const CLASSE_COLUNAS = { 1: 'lg:grid-cols-1', 2: 'lg:grid-cols-2', 3: 'lg:grid-cols-3' } as const;

interface GradeAoVivoProps {
  /** Câmeras na grade (no máximo 9). */
  cameras: Camera[];
  totalCameras: number;
  /** Câmera marcada: a lista de eventos mostra só os dela. */
  marcadaId: string | null;
  onMarcar: (id: string | null) => void;
  onAmpliar: (id: string) => void;
  onTirar: (id: string) => void;
  onTodas: () => void;
  modos: ModoPlayer[];
  onModo: (m: ModoPlayer) => void;
  urlMidia: (caminho: string | null | undefined) => string | null;
}

/**
 * Várias câmeras ao vivo ao mesmo tempo (NEXON-252). Clique marca a câmera e filtra os
 * eventos dela; clique duplo (ou o botão) amplia. Quem entra e quem sai se escolhe na faixa.
 */
export const GradeAoVivo = forwardRef<HTMLElement, GradeAoVivoProps>(function GradeAoVivo(
  { cameras, totalCameras, marcadaId, onMarcar, onAmpliar, onTirar, onTodas, modos, onModo, urlMidia },
  ref,
) {
  const palcoRef = useRef<HTMLDivElement>(null);
  const visivel = useAbaVisivel(PAUSA_ESCONDIDA_MS);
  const cabem = Math.min(totalCameras, MAXIMO_GRADE);

  return (
    <section ref={ref} aria-label="Grade de câmeras" className="flex shrink-0 flex-col overflow-hidden rounded-xl border border-border bg-card lg:min-h-0 lg:flex-1">
      <div className="flex min-h-14 shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2 sm:px-4">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <h2 className="text-base font-semibold">Grade</h2>
          <span className="whitespace-nowrap text-sm tabular-nums text-muted-foreground">
            {cameras.length} de {totalCameras} câmeras
          </span>
        </div>
        <div role="group" aria-label="Controles da grade" className="flex shrink-0 items-center gap-1">
          {cameras.length < cabem && (
            <button type="button" onClick={onTodas} className={cn(BOTAO_SECUNDARIO, 'h-9 px-2.5 text-sm text-foreground touch:h-11')}>
              Pôr {cabem === totalCameras ? 'todas' : cabem}
            </button>
          )}
          <SeletorModo modo="grade" modos={modos} onModo={onModo} />
          <button
            type="button"
            aria-label="Tela cheia"
            title="Tela cheia (F)"
            onClick={() => alternarTelaCheia(palcoRef.current)}
            className={cn(BOTAO_SECUNDARIO, 'h-9 w-9 touch:h-11 touch:w-11')}
          >
            <Maximize className="h-[18px] w-[18px]" aria-hidden />
          </button>
        </div>
      </div>

      <div
        ref={palcoRef}
        data-palco
        className={cn(
          'grid gap-1 bg-black lg:min-h-0 lg:flex-1 lg:auto-rows-fr [&:fullscreen>*]:aspect-auto [&:fullscreen]:auto-rows-fr',
          cameras.length <= 2 ? 'grid-cols-1' : 'grid-cols-2',
          CLASSE_COLUNAS[colunasGrade(cameras.length)],
        )}
      >
        {cameras.map((c) => (
          <Quadro
            key={c.id}
            camera={c}
            marcada={c.id === marcadaId}
            pausada={!visivel}
            capa={miniaturaComVersao(urlMidia(c.miniatura_url), c.miniatura_em)}
            onMarcar={() => onMarcar(c.id === marcadaId ? null : c.id)}
            onAmpliar={() => onAmpliar(c.id)}
            onTirar={cameras.length > 1 ? () => onTirar(c.id) : undefined}
          />
        ))}
      </div>
    </section>
  );
});

function Quadro({
  camera,
  marcada,
  pausada,
  capa,
  onMarcar,
  onAmpliar,
  onTirar,
}: {
  camera: Camera;
  marcada: boolean;
  pausada: boolean;
  capa: string | null;
  onMarcar: () => void;
  onAmpliar: () => void;
  onTirar?: () => void;
}) {
  const offline = camera.status === 'offline';
  // O vídeo inteiro é alvo do mouse; no teclado e no leitor de tela, o botão é o nome da câmera.
  const foraDeBotao = (acao: () => void) => (e: MouseEvent<HTMLDivElement>) => {
    if (!(e.target as Element).closest('button')) acao();
  };

  return (
    <div
      data-quadro={camera.id}
      onClick={foraDeBotao(onMarcar)}
      onDoubleClick={foraDeBotao(onAmpliar)}
      className="group/quadro relative aspect-video min-w-0 cursor-pointer overflow-hidden bg-zinc-950 lg:aspect-auto lg:min-h-0"
    >
      {offline ? (
        <div role="status" className="flex h-full flex-col items-center justify-center gap-1.5 text-white/60">
          <VideoOff className="h-5 w-5" aria-hidden />
          <span className="text-xs">Sem sinal{camera.status_em ? ` desde ${horaCurta(camera.status_em)}` : ''}</span>
        </div>
      ) : pausada ? (
        capa && <img src={capa} alt="" className="h-full w-full object-contain opacity-60" />
      ) : (
        <PlayerHls cameraId={camera.id} cameraNome={camera.nome} capa={capa} compacto className="absolute inset-0" />
      )}

      <div className="absolute inset-x-0 bottom-0 flex items-center gap-1 bg-gradient-to-t from-black/85 to-transparent pl-2.5 pr-1 pt-4 text-white">
        <button
          type="button"
          aria-pressed={marcada}
          onClick={onMarcar}
          title={marcada ? 'Mostrar eventos de todas' : 'Mostrar só os eventos dela'}
          className="flex h-9 min-w-0 flex-1 items-center gap-1.5 rounded text-left text-[13px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white touch:h-11"
        >
          <span aria-hidden className={cn('h-2 w-2 shrink-0 rounded-full', offline ? 'bg-zinc-400' : 'bg-nexon-verde')} />
          <span className="truncate">{camera.nome}</span>
          {camera.nao_lidos > 0 && (
            <span
              aria-label={`${camera.nao_lidos} não ${camera.nao_lidos === 1 ? 'visto' : 'vistos'}`}
              className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-red-500 px-1 text-[11px] font-semibold tabular-nums"
            >
              {camera.nao_lidos > 99 ? '99+' : camera.nao_lidos}
            </span>
          )}
        </button>
        {onTirar && <BotaoQuadro rotulo={`Tirar ${camera.nome} da grade`} icone={X} onClick={onTirar} className="touch:hidden" />}
        <BotaoQuadro rotulo={`Ampliar ${camera.nome}`} icone={Maximize2} onClick={onAmpliar} />
      </div>

      {marcada && <span aria-hidden className="pointer-events-none absolute inset-0 border-[3px] border-nexon-verde" />}
    </div>
  );
}

function BotaoQuadro({ rotulo, icone: Icone, onClick, className }: { rotulo: string; icone: LucideIcon; onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      aria-label={rotulo}
      title={rotulo}
      onClick={onClick}
      className={cn(
        'flex h-9 w-9 shrink-0 items-center justify-center rounded opacity-0 transition-[opacity,background-color] focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white group-focus-within/quadro:opacity-100 group-hover/quadro:opacity-100 mouse:hover:bg-white/20 touch:h-11 touch:w-11 touch:opacity-100',
        className,
      )}
    >
      <Icone className="h-4 w-4" aria-hidden />
    </button>
  );
}
