import { describe, expect, it } from 'vitest';
import { geometriaMapa, passoBraco, raioDoPivoM, tilesDoPivo } from './pivoSatelite';

// PIV-01 (Lab): calibração de 12/11
const LAB = { centro: { lat: -14.8393444, lon: -47.7160546 }, ponta: { lat: -14.8419572, lon: -47.7104592 } };

describe('fundo de satélite do pivô', () => {
  it('raio centro → ponta em metros', () => {
    expect(raioDoPivoM(LAB)).toBeGreaterThan(660);
    expect(raioDoPivoM(LAB)).toBeLessThan(680);
  });

  it('tiles cobrem a área inteira (358×250), com o raio do pivô = 103 unidades', () => {
    const r = tilesDoPivo(LAB)!;
    expect(r.z).toBe(15);
    const minX = Math.min(...r.tiles.map((t) => t.x)), minY = Math.min(...r.tiles.map((t) => t.y));
    const maxX = Math.max(...r.tiles.map((t) => t.x + t.size)), maxY = Math.max(...r.tiles.map((t) => t.y + t.size));
    expect(minX).toBeLessThanOrEqual(0); expect(minY).toBeLessThanOrEqual(0);
    expect(maxX).toBeGreaterThanOrEqual(358); expect(maxY).toBeGreaterThanOrEqual(250);
    // reduzida, nunca esticada: tile de 256 px ocupa ≤ 256 unidades
    expect(r.tiles[0].size).toBeLessThanOrEqual(256);
    expect(r.tiles[0].url).toMatch(/World_Imagery\/MapServer\/tile\/15\/\d+\/\d+$/);
  });

  it('sem geo ou GPS absurdo: sem fundo', () => {
    expect(tilesDoPivo(null)).toBeNull();
    expect(tilesDoPivo({ centro: LAB.centro, ponta: LAB.centro })).toBeNull();
    expect(tilesDoPivo({ centro: LAB.centro, ponta: { lat: -10, lon: -47 } })).toBeNull();
    // GPS sem fixo (0,0) ou fora do mapa: ilustrativo
    expect(tilesDoPivo({ centro: { lat: 0, lon: 0 }, ponta: { lat: 0.004, lon: 0 } })).toBeNull();
    expect(tilesDoPivo({ centro: { lat: -89, lon: -47 }, ponta: { lat: -89.004, lon: -47 } })).toBeNull();
  });

  it('geometria igual ao iOS: centro 6 abaixo do meio, raio = metade do lado menor − 22', () => {
    expect(geometriaMapa(358)).toMatchObject({ cx: 179, cy: 131, r: 103 });
    expect(geometriaMapa(700)).toMatchObject({ cx: 350, cy: 131, r: 103 });
    // área larga: os tiles cobrem a largura real, sem cortar
    const r = tilesDoPivo(LAB, geometriaMapa(700))!;
    expect(Math.max(...r.tiles.map((t) => t.x + t.size))).toBeGreaterThanOrEqual(700);
  });

  it('passo do braço pelo caminho curto, atravessando 359° → 0°', () => {
    expect(passoBraco(350, 10, 'direita')).toBeCloseTo(20);
    expect(passoBraco(10, 350, 'esquerda')).toBeCloseTo(-20);
    expect(passoBraco(0, 180, 'esquerda')).toBe(-180);
    expect(passoBraco(0, 180, 'direita')).toBe(180);
  });
});
