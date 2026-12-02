import type { Transition, Variants } from 'motion/react';

/**
 * Padrão de animação das telas de entrada Aupus (o mesmo do Nexus e do
 * Control): 150 a 400 ms, ease-out. Quem pede menos movimento no sistema
 * recebe só o fade, sem deslocamento (MotionConfig reducedMotion="user").
 */
export const EASE_OUT: Transition['ease'] = [0.16, 1, 0.3, 1];

/** Logo: fade + scale 0.96 → 1 em 400 ms. */
export const LOGO: Variants = {
  oculto: { opacity: 0, scale: 0.96 },
  visivel: { opacity: 1, scale: 1, transition: { duration: 0.4, ease: EASE_OUT } },
};

/** Form: cada item entra 60 ms depois do anterior. */
export const CASCATA: Variants = {
  oculto: {},
  visivel: { transition: { staggerChildren: 0.06, delayChildren: 0.1 } },
};

/** Grupo dentro da cascata (o form): segue o mesmo ritmo, sem atraso extra. */
export const CASCATA_INTERNA: Variants = {
  oculto: {},
  visivel: { transition: { staggerChildren: 0.06 } },
};

/** Item da cascata: fade + translateY 8 px. */
export const ITEM: Variants = {
  oculto: { opacity: 0, y: 8 },
  visivel: { opacity: 1, y: 0, transition: { duration: 0.3, ease: EASE_OUT } },
};

/** Erro: shake de 200 ms. */
export const SHAKE: { x: number[]; transition: Transition } = {
  x: [0, -6, 6, -4, 4, 0],
  transition: { duration: 0.2, ease: 'easeOut' },
};

export const prefereMenosMovimento = () =>
  typeof window !== 'undefined' &&
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * Saída do login sem flash: com View Transitions o react-router faz o
 * cross-fade nativo até a primeira tela; sem elas, a moldura de entrada some
 * em 200 ms antes de navegar.
 */
export async function sairDaEntrada(): Promise<void> {
  const temViewTransition = typeof (document as { startViewTransition?: unknown }).startViewTransition === 'function';
  if (temViewTransition || prefereMenosMovimento()) return;
  const el = document.getElementById('tela-entrada');
  if (!el?.animate) return;
  await el
    .animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: 'ease-out', fill: 'forwards' })
    .finished.catch(() => undefined);
}
