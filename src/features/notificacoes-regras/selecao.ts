/** NEXON-247 — contas da seleção do modal de notificação (puras, testadas em selecao.test.ts). */
import type { EquipamentoOpcao, EventoNotificacao, ItemNotificacao, PontoAlarme } from '@/services/regras-notificacao.services';
import { EVENTOS, GRUPOS } from './constants';

/** Pontos marcados por equipamento. Equipamento presente = selecionado. */
export type Selecao = Record<string, string[]>;
export type Marca = boolean | 'indeterminate';

export const daLista = (itens: ItemNotificacao[]): Selecao => Object.fromEntries(itens.map((i) => [i.equipamento_id, i.pontos]));
export const paraLista = (s: Selecao): ItemNotificacao[] => Object.entries(s).map(([equipamento_id, pontos]) => ({ equipamento_id, pontos }));

/** Pontos que dá para usar: com sinal ligado, ou já marcados antes (para poder desmarcar). */
export const usaveis = (eq: EquipamentoOpcao, evento: EventoNotificacao, marcados: string[] = []): PontoAlarme[] =>
  eq.pontos.filter((p) => p.evento === evento && (p.disponivel || marcados.includes(p.codigo)));

export const eventosDe = (eq: EquipamentoOpcao) => EVENTOS.filter((e) => eq.pontos.some((p) => p.evento === e.value));

export function marcaDoEvento(eq: EquipamentoOpcao, evento: EventoNotificacao, marcados: string[]): Marca {
  const pontos = usaveis(eq, evento, marcados);
  const n = pontos.filter((p) => marcados.includes(p.codigo)).length;
  return n === 0 ? false : n === pontos.length ? true : 'indeterminate';
}

/** Marcar o evento marca todos os pontos dele; desmarcar tira todos. */
export function definirEvento(eq: EquipamentoOpcao, evento: EventoNotificacao, marcados: string[], ligar: boolean): string[] {
  const doEvento = new Set(eq.pontos.filter((p) => p.evento === evento).map((p) => p.codigo));
  const resto = marcados.filter((c) => !doEvento.has(c));
  return ligar ? [...resto, ...usaveis(eq, evento).map((p) => p.codigo)] : resto;
}

/** "Falha + 2" no botão fechado do equipamento. */
export function resumoEventos(eq: EquipamentoOpcao, marcados: string[]): string {
  const com = eventosDe(eq).filter((e) => marcaDoEvento(eq, e.value, marcados) !== false);
  if (!com.length) return 'Escolher eventos';
  return com.length > 1 ? `${com[0].label} + ${com.length - 1}` : com[0].label;
}

/** Estado do evento na lista geral, somando os equipamentos escolhidos que têm esse evento. */
export function marcaGeral(eqs: EquipamentoOpcao[], selecao: Selecao, evento: EventoNotificacao): Marca | null {
  const marcas = eqs
    .filter((eq) => usaveis(eq, evento, selecao[eq.id]).length)
    .map((eq) => marcaDoEvento(eq, evento, selecao[eq.id] ?? []));
  if (!marcas.length) return null; // nenhum dos escolhidos tem este evento
  if (marcas.every((m) => m === true)) return true;
  return marcas.every((m) => m === false) ? false : 'indeterminate';
}

const semAcento = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Todas as palavras da busca em planta, instalação ou equipamento. */
export function buscar(eqs: EquipamentoOpcao[], busca: string): EquipamentoOpcao[] {
  const termos = semAcento(busca).split(/\s+/).filter(Boolean);
  if (!termos.length) return eqs;
  return eqs.filter((eq) => {
    const alvo = semAcento(`${eq.planta} ${eq.unidade ?? ''} ${eq.nome}`);
    return termos.every((t) => alvo.includes(t));
  });
}

export function agruparPorPlanta(eqs: EquipamentoOpcao[]) {
  const grupos = new Map<string, { id: string; nome: string; equipamentos: EquipamentoOpcao[] }>();
  for (const eq of eqs) {
    const g = grupos.get(eq.planta_id) ?? { id: eq.planta_id, nome: eq.planta, equipamentos: [] };
    g.equipamentos.push(eq);
    grupos.set(eq.planta_id, g);
  }
  return [...grupos.values()];
}

export const grupoMarcado = (papeis: string[], doGrupo: string[]) => doGrupo.length > 0 && doGrupo.every((p) => papeis.includes(p));

/** "Todos" · "Operadores" · "Operadores + 2" · "" (ninguém). */
export function resumoDestinatarios(papeis: string[], nomes: string[], grupos: { rotulo: string; papeis: string[] }[] = GRUPOS): string {
  const marcados = grupos.filter((g) => grupoMarcado(papeis, g.papeis));
  if (grupos.length > 1 && marcados.length === grupos.length) return 'Todos';
  const partes = [...marcados.map((g) => g.rotulo), ...nomes];
  if (!partes.length) return '';
  return partes.length > 1 ? `${partes[0]} + ${partes.length - 1}` : partes[0];
}
