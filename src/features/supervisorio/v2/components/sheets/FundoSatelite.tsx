import { useMemo } from 'react';
import { tilesDoPivo, type GeoPivo } from './pivoSatelite';

/** Tiles que cobrem a área `g` com o pivô no círculo dela; null sem GPS de calibração válido. */
export function useSatelite(geo: GeoPivo | null | undefined, g: { cx: number; cy: number; r: number; w: number; h: number }) {
  const { cx, cy, r, w, h } = g;
  return useMemo(() => tilesDoPivo(geo, { cx, cy, r, w, h }), [geo?.centro.lat, geo?.centro.lon, geo?.ponta.lat, geo?.ponta.lon, cx, cy, r, w, h]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Fundo de satélite do pivô dentro de um SVG: o mesmo no mapa da ficha e nos círculos do Planejamento (NEXON-257). */
export function FundoSatelite({ sat, cx, cy, r, w, h }: { sat: NonNullable<ReturnType<typeof useSatelite>>; cx: number; cy: number; r: number; w: number; h: number }) {
  return (
    <g data-satelite={sat.z}>
      {/* verde escuro do campo enquanto os tiles chegam */}
      <rect x="0" y="0" width={w} height={h} fill="#2B3523" />
      {sat.tiles.map((t) => <image key={t.url} href={t.url} x={t.x} y={t.y} width={t.size + 0.5} height={t.size + 0.5} preserveAspectRatio="none" />)}
      {/* fora do círculo o satélite fica escurecido, para o desenho e os rótulos lerem bem */}
      <path d={`M0 0 H${w} V${h} H0 Z M${cx} ${cy - r} A${r} ${r} 0 1 0 ${cx + 0.01} ${cy - r} Z`} fillRule="evenodd" fill="rgba(10,14,8,0.38)" />
    </g>
  );
}
