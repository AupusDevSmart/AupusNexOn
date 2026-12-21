import { describe, expect, it } from 'vitest';
import type { PontosNativos } from '@/services/equipamentos.services';
import { doGravado, grupoVisivel, GRUPOS, marcarGrupo, nomeEmUso, paraEnvio, trocarTipo, VAZIO } from '../pontos-cadastro';

const ssu: PontosNativos = { medicao: ['Energia'], comando: [], status: ['Posto tarifário'], premarcar: true, alarme: [{ codigo: 'u', nome: 'Ultrapassagem', evento: 'falha' }] };
const inv: PontosNativos = {
  medicao: ['Potência'], comando: ['Liga/desliga'], status: ['Gerando'], premarcar: true,
  alarme: [{ codigo: 'g', nome: 'Geração baixa', evento: 'alerta', parametro: { padrao: 70, min: 1, max: 100, antes: '', depois: '' } }],
};
const tr: PontosNativos = { medicao: ['Temperatura'], comando: [], status: [], opcionais: ['Temperatura'], premarcar: true, alarme: [{ codigo: 'o', nome: 'Trip de óleo', evento: 'falha', oleo: true }] };

describe('grupos do cadastro', () => {
  it('grupo sem ponto no tipo não aparece; tipo sem lista própria mostra todos', () => {
    expect(GRUPOS.filter((g) => grupoVisivel(ssu, g, null, VAZIO))).toEqual(['medicao', 'status', 'falha']);
    expect(GRUPOS.filter((g) => grupoVisivel({ comando: [], status: [] }, g, null, VAZIO))).toEqual(GRUPOS);
    expect(grupoVisivel(tr, 'falha', 'seco', VAZIO)).toBe(false);
  });
  it('marcar traz os pontos marcados, com o limite padrão; opcional fica de fora; desmarcar esvazia', () => {
    const c = marcarGrupo(VAZIO, inv, 'alerta', null, true);
    expect(c.alarmes).toMatchObject([{ nome: 'Geração baixa', parametro: 70 }]);
    expect(marcarGrupo(VAZIO, tr, 'medicao', null, true).operacao.medicao).toEqual([]);
    expect(marcarGrupo(c, inv, 'alerta', null, false)).toMatchObject({ grupos: [], alarmes: [] });
  });
  it('equipamento antigo: grupos novos desmarcados, comando mantido', () => {
    const c = doGravado({ possui_medicao: true, scs_comando: true, pontos_comando: ['Ligar bomba'] }, inv);
    expect(c.grupos).toEqual(['medicao', 'comando']);
    expect(c.operacao).toEqual({ medicao: ['Potência'], comando: ['Ligar bomba'], status: [] });
  });
  it('troca de tipo mantém o que a pessoa adicionou e solta o grupo que não existe no novo', () => {
    let c = marcarGrupo(marcarGrupo(VAZIO, inv, 'comando', null, true), inv, 'status', null, true);
    c = { ...c, operacao: { ...c.operacao, status: [...c.operacao.status, 'Porta'] } };
    const t = trocarTipo(c, inv, ssu);
    expect(t.grupos).toEqual(['status']);
    expect(t.operacao.status).toEqual(['Posto tarifário', 'Porta']);
  });
  it('nome é único no equipamento inteiro', () => {
    expect(nomeEmUso(inv, VAZIO, null, ' gerando ')).toBe(true);
    expect(nomeEmUso(inv, VAZIO, null, 'Porta')).toBe(false);
  });
  it('sem SCS não envia ponto nenhum', () => {
    const c = marcarGrupo(marcarGrupo(VAZIO, inv, 'comando', null, true), inv, 'alerta', null, true);
    expect(paraEnvio(c, false, 60)).toMatchObject({ scs_comando: false, pontos_comando: [], pontos_alarme: [] });
    expect(paraEnvio(c, true, 45)).toMatchObject({ prazo_retorno_s: 45, pontos_comando: ['Liga/desliga'], pontos_alarme: [{ nome: 'Geração baixa', evento: 'alerta', parametro: 70 }] });
  });
});
