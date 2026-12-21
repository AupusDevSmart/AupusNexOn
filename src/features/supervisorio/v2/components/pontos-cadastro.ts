/** NEXON-250 — contas dos grupos de pontos do cadastro (puras, testadas em pontos-cadastro.test.ts). */
import type { AlarmeNativo, EventoAlarme, PontoAlarmeCadastro, PontosNativos } from '@/services/equipamentos.services';

export type GrupoOperacao = 'medicao' | 'comando' | 'status';
export type Grupo = GrupoOperacao | EventoAlarme;
export const OPERACAO: GrupoOperacao[] = ['medicao', 'comando', 'status'];
export const EVENTOS: EventoAlarme[] = ['falha', 'alerta', 'falta_energia'];
export const GRUPOS: Grupo[] = [...OPERACAO, ...EVENTOS];
export const ehOperacao = (g: Grupo): g is GrupoOperacao => (OPERACAO as Grupo[]).includes(g);

export type PontosOperacao = Record<GrupoOperacao, string[]>;
export interface Cadastro { grupos: Grupo[]; operacao: PontosOperacao; alarmes: PontoAlarmeCadastro[] }
export const VAZIO: Cadastro = { grupos: [], operacao: { medicao: [], comando: [], status: [] }, alarmes: [] };

export const igual = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Pontos padrão de um grupo de operação. */
export const nativosDe = (n: PontosNativos, g: GrupoOperacao): string[] => n[g] ?? [];
const padraoDe = (n: PontosNativos, g: GrupoOperacao) => nativosDe(n, g).filter((p) => !n.opcionais?.includes(p));

/** Trafo a seco não tem relé de óleo: os pontos de óleo somem da tela e da seleção. */
export const alarmesDe = (n: PontosNativos, isolamento: string | null) => (n.alarme ?? []).filter((p) => !(isolamento === 'seco' && p.oleo));
const escolher = (p: AlarmeNativo): PontoAlarmeCadastro => ({ nome: p.nome, evento: p.evento, sem_origem: p.sem_origem, parametro: p.parametro?.padrao ?? null });

/** Marcar o grupo traz os pontos dele já marcados; desmarcar esconde e esvazia. */
export function marcarGrupo(c: Cadastro, n: PontosNativos, g: Grupo, isolamento: string | null, v: boolean): Cadastro {
  const grupos = v ? [...c.grupos.filter((x) => x !== g), g] : c.grupos.filter((x) => x !== g);
  if (ehOperacao(g)) return { ...c, grupos, operacao: { ...c.operacao, [g]: v ? padraoDe(n, g) : [] } };
  const resto = c.alarmes.filter((p) => p.evento !== g);
  return { ...c, grupos, alarmes: v ? [...resto, ...alarmesDe(n, isolamento).filter((p) => p.evento === g).map(escolher)] : resto };
}

/** O que está gravado → estado da tela. Medição marcada antes do NEXON-250 não tinha pontos: abre com os do tipo. */
interface Gravado {
  possui_medicao?: boolean; scs_comando?: boolean; scs_status?: boolean;
  pontos_medicao?: string[]; pontos_comando?: string[]; pontos_status?: string[]; pontos_alarme?: PontoAlarmeCadastro[];
}
export function doGravado(c: Gravado | null, n: PontosNativos): Cadastro {
  const lista = (v: unknown): string[] => (Array.isArray(v) ? v : []);
  const alarmes: PontoAlarmeCadastro[] = Array.isArray(c?.pontos_alarme) ? c.pontos_alarme : [];
  const medicao = lista(c?.pontos_medicao);
  const grupos: Grupo[] = [];
  if (c?.possui_medicao || medicao.length) grupos.push('medicao');
  if (c?.scs_comando) grupos.push('comando');
  if (c?.scs_status) grupos.push('status');
  grupos.push(...EVENTOS.filter((e) => alarmes.some((p) => p.evento === e)));
  return {
    grupos,
    operacao: { medicao: medicao.length ? medicao : c?.possui_medicao ? padraoDe(n, 'medicao') : [], comando: lista(c?.pontos_comando), status: lista(c?.pontos_status) },
    alarmes,
  };
}

/** Troca de tipo: saem os pontos do tipo antigo, entram os do novo; o que a pessoa adicionou fica. */
export function trocarTipo(c: Cadastro, antigo: PontosNativos, novo: PontosNativos): Cadastro {
  let out: Cadastro = VAZIO;
  for (const g of c.grupos) out = marcarGrupo(out, novo, g, null, true);
  const operacao = Object.fromEntries(
    OPERACAO.map((g) => [g, [...out.operacao[g], ...c.operacao[g].filter((p) => !nativosDe(antigo, g).includes(p) && !out.operacao[g].includes(p))]]),
  ) as PontosOperacao;
  const doAntigo = (p: PontoAlarmeCadastro) => (antigo.alarme ?? []).some((x) => igual(x.nome, p.nome));
  const alarmes = [...out.alarmes, ...c.alarmes.filter((p) => !doAntigo(p) && !out.alarmes.some((x) => igual(x.nome, p.nome)))];
  return { grupos: c.grupos.filter((g) => grupoVisivel(novo, g, null, { ...out, operacao, alarmes, grupos: [] })), operacao, alarmes };
}

/** Grupo sem ponto no tipo não aparece, salvo se já tem ponto gravado. Medição sempre aparece: pode vir da Topologia. */
export function grupoVisivel(n: PontosNativos, g: Grupo, isolamento: string | null, c: Cadastro): boolean {
  if (!n.premarcar || g === 'medicao' || c.grupos.includes(g)) return true;
  return ehOperacao(g) ? nativosDe(n, g).length > 0 || c.operacao[g].length > 0 : [...alarmesDe(n, isolamento), ...c.alarmes].some((p) => p.evento === g);
}

export function nomeEmUso(n: PontosNativos, c: Cadastro, isolamento: string | null, nome: string): boolean {
  return [...OPERACAO.flatMap((g) => [...nativosDe(n, g), ...c.operacao[g]]), ...alarmesDe(n, isolamento).map((p) => p.nome), ...c.alarmes.map((p) => p.nome)].some((x) => igual(x, nome));
}

/** Corpo do POST/PATCH. */
export function paraEnvio(c: Cadastro, possuiScs: boolean, prazo: number | null) {
  const tem = (g: Grupo) => possuiScs && c.grupos.includes(g);
  return {
    possui_scs: possuiScs,
    possui_medicao: tem('medicao'),
    scs_comando: tem('comando'),
    scs_status: tem('status'),
    pontos_medicao: tem('medicao') ? c.operacao.medicao : [],
    pontos_comando: tem('comando') ? c.operacao.comando : [],
    pontos_status: tem('status') ? c.operacao.status : [],
    ...(tem('comando') && prazo !== null ? { prazo_retorno_s: prazo } : {}),
    pontos_alarme: c.alarmes
      .filter((p) => tem(p.evento))
      .map(({ nome, evento, parametro }) => ({ nome, evento, ...(typeof parametro === 'number' ? { parametro } : {}) })),
  };
}
