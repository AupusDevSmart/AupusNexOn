import type { Tom } from '@/core/components/common/padrao';
import { tempoCurto } from '@/features/supervisorio/v2/components/disjuntor/medicao';
import type {
  CategoriaEvento, ConfirmacaoEvento, CriticidadeEvento, EventoHistorico, MarcadorEvento, TomEtiqueta, TomPasso,
} from '@/services/historico-eventos.services';

/**
 * Regras de desenho do Histórico de eventos (NEXON-203), iguais no web, iOS e Android.
 * Só mapeiam o que a API manda para cor e texto fixo — nenhum texto do evento é traduzido aqui.
 */

/** Cor da etiqueta pelo `tom` da API. */
export const TOM_ETIQUETA: Record<TomEtiqueta, Tom> = {
  andamento: 'info',
  ok: 'sucesso',
  alerta: 'aviso',
  erro: 'perigo',
  neutro: 'neutro',
};

export const tomDaEtiqueta = (tom: TomEtiqueta | null | undefined): Tom => (tom && TOM_ETIQUETA[tom]) || 'neutro';

/** Cor de um passo da linha do tempo; `null` = texto normal. */
export const tomDoPasso = (tom: TomPasso | null | undefined): Tom | null =>
  tom === 'ok' ? 'sucesso' : tom === 'alerta' ? 'aviso' : tom === 'erro' ? 'perigo' : null;

/**
 * Cor do ícone da linha: a da etiqueta (o resultado); sem etiqueta, a da criticidade;
 * sem nenhuma das duas, neutra.
 */
export function tomDoEvento(e: Pick<EventoHistorico, 'etiqueta' | 'criticidade'>): Tom {
  if (e.etiqueta) return tomDaEtiqueta(e.etiqueta.tom);
  if (e.criticidade === 'alta') return 'perigo';
  if (e.criticidade === 'media') return 'aviso';
  return 'neutro';
}

/** NEXON-219: cor da bolinha da linha compacta (modal do DJ) pelo `marcador` da API. */
export const TOM_MARCADOR: Record<MarcadorEvento, Tom> = { erro: 'perigo', ok: 'sucesso', alerta: 'aviso', neutro: 'neutro' };

/** `marcador` da API; na API antiga (sem o campo) sai da cor do evento. */
export function tomDoMarcador(e: Pick<EventoHistorico, 'marcador' | 'etiqueta' | 'criticidade'>): Tom {
  if (e.marcador && TOM_MARCADOR[e.marcador]) return TOM_MARCADOR[e.marcador];
  const t = tomDoEvento(e);
  return t === 'info' ? 'neutro' : t;
}

const CONTINUOS: readonly CategoriaEvento[] = ['alarme', 'comunicacao', 'energia'];

/**
 * NEXON-257 (pivô): a única bolinha do evento, pelo estado ATUAL — alarme em curso vermelho «Ativo · há 12 min»,
 * encerrado verde «Normalizado · 30 min»; comando e parada ficam com a etiqueta da API.
 */
export function estadoAtual(e: Pick<EventoHistorico, 'em' | 'fim_em' | 'categoria' | 'etiqueta' | 'criticidade' | 'marcador'>, agora = Date.now()): { texto: string | null; tom: Tom } {
  const texto = e.etiqueta?.texto ?? null;
  // Detecção em teste («Só registrado…») é neutra: não é alarme em curso.
  if (!texto || !CONTINUOS.includes(e.categoria) || e.etiqueta!.tom === 'neutro') return { texto, tom: e.etiqueta ? tomDaEtiqueta(e.etiqueta.tom) : tomDoMarcador(e) };
  const duracao = tempoCurto(Math.max(0, (e.fim_em ? new Date(e.fim_em).getTime() : agora) - new Date(e.em).getTime()));
  if (!e.fim_em) return { texto: `${texto} · há ${duracao}`, tom: 'perigo' };
  return { texto: texto.includes('·') ? texto : `${texto} · ${duracao}`, tom: 'sucesso' };
}

export interface Selo {
  texto: string;
  tom: Tom;
  /** `confirmado` = dois tiques; `alerta` = triângulo. */
  icone: 'confirmado' | 'alerta';
  /** Confirmado no tempo é o caso comum: só o ícone, o texto fica para leitor de tela e dica. */
  soIcone: boolean;
}

/** Selo de confirmação; `null` = não mostra nada. */
export function seloDe(c: ConfirmacaoEvento | null | undefined): Selo | null {
  switch (c) {
    // Confirmou depois de um "sem resposta" conta como confirmado; o atraso aparece na linha do tempo.
    case 'confirmado':
    case 'confirmado_atrasado':
      return { texto: 'Confirmado', tom: 'sucesso', icone: 'confirmado', soIcone: true };
    case 'sem_confirmacao':
      return { texto: 'Sem confirmação', tom: 'aviso', icone: 'alerta', soIcone: false };
    default:
      return null;
  }
}

/** Selo de criticidade ao lado da etiqueta. */
export function criticidadeDe(c: CriticidadeEvento | null | undefined): { texto: string; tom: Tom } | null {
  if (c === 'alta') return { texto: 'Alta', tom: 'perigo' };
  if (c === 'media') return { texto: 'Média', tom: 'aviso' };
  return null;
}

// Um formatador por formato, criado uma vez (montar Intl.DateTimeFormat a cada linha pesa).
const FUSO = 'America/Sao_Paulo';
const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, hourCycle: 'h23', ...o });
const F_DIA = fmt({ year: 'numeric', month: '2-digit', day: '2-digit' });
const F_HORA = fmt({ hour: '2-digit', minute: '2-digit' });
const F_HORA_SEG = fmt({ hour: '2-digit', minute: '2-digit', second: '2-digit' });
const F_SEMANA = fmt({ weekday: 'short' });

function partes(f: Intl.DateTimeFormat, iso: string | null | undefined): Record<string, string> | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const out: Record<string, string> = {};
  for (const p of f.formatToParts(d)) out[p.type] = p.value;
  return out;
}

/** Chave do dia em Brasília ("2026-12-11"), para agrupar e comparar dias. */
export function chaveDia(iso: string | null | undefined): string {
  const p = partes(F_DIA, iso);
  return p ? `${p.year}-${p.month}-${p.day}` : '';
}

/** "15:44" no horário de Brasília. */
export function horaCurta(iso: string | null | undefined): string {
  const p = partes(F_HORA, iso);
  return p ? `${p.hour}:${p.minute}` : '—';
}

/** "15:44:28" no horário de Brasília (passos da linha do tempo ficam a segundos um do outro). */
export function horaBrasilia(iso: string | null | undefined): string {
  const p = partes(F_HORA_SEG, iso);
  return p ? `${p.hour}:${p.minute}:${p.second}` : '—';
}

/** "11/12" em Brasília. */
export function diaBrasilia(iso: string | null | undefined): string {
  const p = partes(F_DIA, iso);
  return p ? `${p.day}/${p.month}` : '';
}

/** "Hoje", "Ontem" ou "qua., 09/12" — cabeçalho do grupo de dia. */
export function rotuloDia(iso: string | null | undefined, agora = Date.now()): string {
  const dia = chaveDia(iso);
  if (!dia) return '—';
  if (dia === chaveDia(new Date(agora).toISOString())) return 'Hoje';
  if (dia === chaveDia(new Date(agora - 86_400_000).toISOString())) return 'Ontem';
  const semana = F_SEMANA.format(new Date(iso!));
  return `${semana.charAt(0).toUpperCase()}${semana.slice(1)} ${diaBrasilia(iso)}`;
}

/** "Hoje 15:44", "Ontem 15:44" ou "09/12 15:44" — coluna Data/hora da tela geral. */
export function dataHoraCurta(iso: string | null | undefined, agora = Date.now()): string {
  const dia = rotuloDia(iso, agora);
  if (dia === '—') return '—';
  const curto = dia === 'Hoje' || dia === 'Ontem' ? dia : diaBrasilia(iso);
  return `${curto} ${horaCurta(iso)}`;
}

/** Eventos agrupados por dia, na ordem em que vieram (mais recente primeiro). */
export function agruparPorDia<T extends { em: string }>(eventos: readonly T[]): { dia: string; rotulo: string; eventos: T[] }[] {
  const grupos: { dia: string; rotulo: string; eventos: T[] }[] = [];
  const agora = Date.now();
  for (const e of eventos) {
    const dia = chaveDia(e.em);
    const ultimo = grupos[grupos.length - 1];
    if (ultimo && ultimo.dia === dia) ultimo.eventos.push(e);
    else grupos.push({ dia, rotulo: rotuloDia(e.em, agora), eventos: [e] });
  }
  return grupos;
}

/** Texto do chamado ligado ao evento. */
export const textoChamado = (numero: number | null | undefined) =>
  numero != null ? `Chamado nº ${numero}` : 'Chamado aberto';

/**
 * Reaproveita os objetos que não mudaram entre duas leituras (mesmo id e mesmo conteúdo),
 * para as linhas memorizadas não redesenharem a cada recarga de 30 s. Devolve a lista antiga
 * inteira quando nada mudou.
 */
export function reaproveitar<T extends { id: string }>(antes: readonly T[] | null, depois: T[]): T[] {
  if (!antes?.length) return depois;
  const velhos = new Map(antes.map((e) => [e.id, e]));
  let mudou = antes.length !== depois.length;
  const out = depois.map((e, i) => {
    const v = velhos.get(e.id);
    const igual = v !== undefined && (v === e || JSON.stringify(v) === JSON.stringify(e));
    if (!igual || antes[i] !== v) mudou = true;
    return igual ? v! : e;
  });
  return mudou ? out : (antes as T[]);
}
