import { describe, expect, it } from 'vitest';
import { seriePotencia } from './pivoGrafico';
import { linhasDetalhe, linhasResumo, nomeArquivoCustos } from './pivoCustosPlanilha';
import { estadoAtual } from '@/features/historico-eventos/historico';
import type { CustosHorario } from '../disjuntor/useCustosHorario';

const ponto = (min: number, kw: number | null) => ({ em: new Date(Date.UTC(2026, 11, 24, 10, min)).toISOString(), consumida_kw: kw, injetada_kw: null });

describe('gráfico do pivô: lacuna onde faltou leitura', () => {
  it('buraco de mais de 20 min vira null (lacuna), nunca 0; zero lido continua zero', () => {
    const s = seriePotencia([ponto(0, 174), ponto(5, 0), ...[10, 15, 20, 25, 30].map((m) => ponto(m, null)), ponto(35, 170)]);
    expect(s.map((p) => p.kw)).toEqual([174, 0, null, null, null, null, null, 170]);
  });
  it('medidor que manda de 15 em 15 min não corta a linha; futuro sem leitura fica de fora', () => {
    const s = seriePotencia([ponto(0, 100), ponto(5, null), ponto(10, null), ponto(15, 101), ponto(20, null), ponto(25, null)]);
    expect(s.map((p) => p.kw)).toEqual([100, 101]);
  });
});

describe('planilha dos custos', () => {
  const c: CustosHorario = {
    energia_kwh: 126, custo_total: 95.4, linhas: [{ posto: 'ponta', kwh: 4, tarifa: 2.5, custo: 10 }, { posto: 'fora_ponta', kwh: 122, tarifa: 0.7, custo: 85.4 }, { posto: 'reservado', kwh: 0, tarifa: 0.7, custo: 0 }],
    detalhe: [{ em: '2026-12-24T17:45', posto: 'fora_ponta', kwh: 40.1234, tarifa: 0.7, custo: 28.08638 }],
  };
  it('nomes do arquivo, no dia de Brasília', () => {
    expect(nomeArquivoCustos('Pivo 11', 'irrigacao', new Date('2026-12-25T01:30:00Z'))).toBe('Pivo11_custos_irrigacao_24-12-2026.xlsx');
    expect(nomeArquivoCustos('Pivô 11', 'mes', new Date('2026-12-24T12:00:00Z'))).toBe('Pivo11_custos_2026-12.xlsx');
  });
  it('Resumo igual à tabela; Detalhe com data/hora, posto, kWh, tarifa e custo', () => {
    expect(linhasResumo(c, 't', 'p').slice(3)).toEqual([
      ['Posto', 'kWh', 'R$/kWh', 'R$'], ['Reservado', 0, 0.7, 0], ['Fora de ponta', 122, 0.7, 85.4], ['Ponta', 4, 2.5, 10], ['Demanda', '', '', 'a apurar'], ['Total', 126, '', 95.4],
    ]);
    expect(linhasDetalhe(c)[1]).toEqual(['24/12/2026 17:45', 'Fora de ponta', 40.123, 0.7, 28.09]);
  });
});

describe('estado atual do evento', () => {
  const e = { em: '2026-12-24T10:00:00Z', fim_em: null, categoria: 'alarme' as const, etiqueta: { texto: 'Ativo', tom: 'alerta' as const }, criticidade: 'alta' as const, marcador: 'neutro' as const };
  const agora = Date.parse('2026-12-24T10:12:00Z');
  it('em curso vermelho com o tempo; encerrado verde com a duração; comando segue a etiqueta', () => {
    expect(estadoAtual(e, agora)).toEqual({ texto: 'Ativo · há 12 min', tom: 'perigo' });
    expect(estadoAtual({ ...e, fim_em: '2026-12-24T10:30:00Z', etiqueta: { texto: 'Normalizado · 30 min', tom: 'ok' } }, agora)).toEqual({ texto: 'Normalizado · 30 min', tom: 'sucesso' });
    expect(estadoAtual({ ...e, fim_em: '2026-12-24T10:30:00Z', etiqueta: { texto: 'Normalizado', tom: 'ok' } }, agora).texto).toBe('Normalizado · 30 min');
    expect(estadoAtual({ ...e, categoria: 'comando', etiqueta: { texto: 'Concluído', tom: 'ok' } }, agora)).toEqual({ texto: 'Concluído', tom: 'sucesso' });
  });
});
