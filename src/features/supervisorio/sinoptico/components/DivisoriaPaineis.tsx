import { useRef, type KeyboardEvent, type PointerEvent, type RefObject } from "react";

/** Largura da coluna de Leituras, em % da área do sinóptico. */
export const LEITURAS_PADRAO = 45;
export const LEITURAS_MIN = 30;
export const LEITURAS_MAX = 60;

/** Prende nos limites; valor guardado inválido volta ao padrão. */
export function limitarLeituras(pct: unknown): number {
  if (typeof pct !== "number" || !Number.isFinite(pct)) return LEITURAS_PADRAO;
  return Math.min(LEITURAS_MAX, Math.max(LEITURAS_MIN, Math.round(pct * 10) / 10));
}

interface DivisoriaPaineisProps {
  /** Grade que lê a variável `--leituras`. */
  gradeRef: RefObject<HTMLDivElement | null>;
  valor: number;
  onChange: (pct: number) => void;
}

/**
 * Divisória arrastável entre o unifilar e as Leituras (só em xl+, onde ficam lado a lado).
 * Durante o arraste só a variável CSS muda; o estado (e o que fica lembrado) é gravado ao
 * soltar. Setas movem 2%, Home/End vão aos limites e o duplo clique volta ao padrão.
 */
export function DivisoriaPaineis({ gradeRef, valor, onChange }: DivisoriaPaineisProps) {
  const arrastando = useRef<number | null>(null);

  const mover = (e: PointerEvent<HTMLDivElement>) => {
    const grade = gradeRef.current;
    if (arrastando.current == null || !grade) return;
    const r = grade.getBoundingClientRect();
    if (r.width <= 0) return;
    arrastando.current = limitarLeituras(((r.right - e.clientX) / r.width) * 100);
    grade.style.setProperty("--leituras", `${arrastando.current}%`);
  };

  const soltar = () => {
    if (arrastando.current == null) return;
    const final = arrastando.current;
    arrastando.current = null;
    onChange(final);
  };

  const teclar = (e: KeyboardEvent<HTMLDivElement>) => {
    // A borda anda para o lado da seta: esquerda alarga as Leituras.
    const novo =
      e.key === "ArrowLeft" ? valor + 2
      : e.key === "ArrowRight" ? valor - 2
      : e.key === "Home" ? LEITURAS_MAX
      : e.key === "End" ? LEITURAS_MIN
      : null;
    if (novo == null) return;
    e.preventDefault();
    onChange(limitarLeituras(novo));
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Largura do painel Leituras"
      aria-valuemin={LEITURAS_MIN}
      aria-valuemax={LEITURAS_MAX}
      aria-valuenow={Math.round(valor)}
      tabIndex={0}
      className="group relative z-10 order-1 hidden cursor-col-resize touch-none select-none items-center justify-center outline-none before:absolute before:inset-y-0 before:-inset-x-1 xl:flex"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture?.(e.pointerId);
        arrastando.current = valor;
      }}
      onPointerMove={mover}
      onPointerUp={soltar}
      onPointerCancel={soltar}
      onLostPointerCapture={soltar}
      onDoubleClick={() => onChange(LEITURAS_PADRAO)}
      onKeyDown={teclar}
    >
      <span
        aria-hidden
        className="h-10 w-1 rounded-full bg-border transition-colors group-hover:bg-muted-foreground group-focus-visible:bg-ring group-active:bg-ring motion-reduce:transition-none"
      />
    </div>
  );
}
