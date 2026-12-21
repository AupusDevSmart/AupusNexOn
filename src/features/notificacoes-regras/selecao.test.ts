import { describe, expect, it } from 'vitest';
import type { EquipamentoOpcao, EventoNotificacao } from '@/services/regras-notificacao.services';
import { agruparPorPlanta, buscar, definirEvento, marcaDoEvento, marcaGeral, resumoDestinatarios, resumoEventos } from './selecao';

const p = (codigo: string, evento: EventoNotificacao, disponivel = true) => ({ codigo, rotulo: codigo, evento, disponivel, motivo: disponivel ? null : ('sem_origem' as const) });
const dj: EquipamentoOpcao = {
  id: 'dj', nome: 'DJ-Geral', tipo: 'Disjuntor', unidade: 'Cabine', planta_id: 'p1', planta: 'UFV Aupus II',
  pontos: [p('trip', 'falha'), p('trip_59', 'falha'), p('mola', 'alerta', false), p('abertura', 'alerta'), p('com', 'sem_comunicacao')],
};
const inv: EquipamentoOpcao = { id: 'inv', nome: 'Inversor 1', tipo: 'Inversor', unidade: 'Usina', planta_id: 'p2', planta: 'São João', pontos: [p('falha', 'falha')] };

describe('eventos por equipamento', () => {
  it('marcar o evento marca os pontos com sinal; tirar um deixa parcial', () => {
    expect(definirEvento(dj, 'alerta', [], true)).toEqual(['abertura']);
    const m = definirEvento(dj, 'falha', [], true);
    expect(m).toEqual(['trip', 'trip_59']);
    expect(marcaDoEvento(dj, 'falha', m)).toBe(true);
    expect(marcaDoEvento(dj, 'falha', ['trip'])).toBe('indeterminate');
    expect(definirEvento(dj, 'falha', ['trip', 'com'], false)).toEqual(['com']);
  });
  it('resumo do botão fechado', () => {
    expect(resumoEventos(dj, [])).toBe('Escolher eventos');
    expect(resumoEventos(dj, ['trip'])).toBe('Falha');
    expect(resumoEventos(dj, ['trip', 'abertura', 'com'])).toBe('Falha + 2');
  });
  it('lista geral soma só quem tem o evento', () => {
    expect(marcaGeral([dj, inv], { dj: ['trip', 'trip_59'], inv: ['falha'] }, 'falha')).toBe(true);
    expect(marcaGeral([dj, inv], { dj: ['trip'], inv: ['falha'] }, 'falha')).toBe('indeterminate');
    expect(marcaGeral([dj, inv], { dj: ['abertura'], inv: ['falha'] }, 'alerta')).toBe(true);
    expect(marcaGeral([inv], { inv: [] }, 'falta_energia')).toBeNull();
  });
});

describe('busca e resumo', () => {
  it('acha por planta, instalação ou equipamento, sem acento', () => {
    expect(buscar([dj, inv], 'sao joao').map((e) => e.id)).toEqual(['inv']);
    expect(buscar([dj, inv], 'cabine geral').map((e) => e.id)).toEqual(['dj']);
    expect(agruparPorPlanta([dj, inv]).map((g) => g.nome)).toEqual(['UFV Aupus II', 'São João']);
  });
  it('quem recebe', () => {
    expect(resumoDestinatarios([], [])).toBe('');
    expect(resumoDestinatarios(['operador'], ['Ana', 'Bia'])).toBe('Operadores + 2');
    expect(resumoDestinatarios(['admin', 'admin_conta', 'operador', 'proprietario', 'analista_automacao', 'analista_operacao'], [])).toBe('Todos');
  });
});
