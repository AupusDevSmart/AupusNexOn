import { useEffect, useState } from 'react';

/** `false` depois de `esperaMs` com a aba do navegador escondida; volta a `true` na hora em que ela aparece. */
export function useAbaVisivel(esperaMs: number): boolean {
  const [visivel, setVisivel] = useState(true);
  useEffect(() => {
    let t: number | undefined;
    const mudou = () => {
      window.clearTimeout(t);
      if (document.hidden) t = window.setTimeout(() => setVisivel(false), esperaMs);
      else setVisivel(true);
    };
    mudou();
    document.addEventListener('visibilitychange', mudou);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener('visibilitychange', mudou);
    };
  }, [esperaMs]);
  return visivel;
}
