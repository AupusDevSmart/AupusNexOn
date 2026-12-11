import type { Tom } from '@/core/components/common/padrao';
import type {
  ConfirmacaoEvento, CriticidadeEvento, TomEtiqueta, TomPasso,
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

export interface Selo {
  texto: string;
  tom: Tom;
  /** `confirmado` = dois tiques; `alerta` = triângulo. */
  icone: 'confirmado' | 'alerta';
}

/** Selo de confirmação; `null` = não mostra nada. */
export function seloDe(c: ConfirmacaoEvento | null | undefined): Selo | null {
  switch (c) {
    case 'confirmado':
      return { texto: 'Confirmado', tom: 'sucesso', icone: 'confirmado' };
    case 'confirmado_atrasado':
      return { texto: 'Confirmado (atrasado)', tom: 'sucesso', icone: 'confirmado' };
    case 'sem_confirmacao':
      return { texto: 'Sem confirmação', tom: 'aviso', icone: 'alerta' };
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

const FUSO = 'America/Sao_Paulo';

function partes(iso: string, opcoes: Intl.DateTimeFormatOptions): Record<string, string> | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const out: Record<string, string> = {};
  for (const p of new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, hourCycle: 'h23', ...opcoes }).formatToParts(d)) {
    out[p.type] = p.value;
  }
  return out;
}

/** "11/12 15:44" no horário de Brasília. */
export function dataHoraBrasilia(iso: string | null | undefined): string {
  const p = iso ? partes(iso, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : null;
  return p ? `${p.day}/${p.month} ${p.hour}:${p.minute}` : '—';
}

/** "15:44:28" no horário de Brasília (passos da linha do tempo ficam a segundos um do outro). */
export function horaBrasilia(iso: string | null | undefined): string {
  const p = iso ? partes(iso, { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : null;
  return p ? `${p.hour}:${p.minute}:${p.second}` : '—';
}

/** Dia (dd/MM) em Brasília, para saber se um passo caiu em outro dia que o início do evento. */
export function diaBrasilia(iso: string | null | undefined): string {
  const p = iso ? partes(iso, { day: '2-digit', month: '2-digit' }) : null;
  return p ? `${p.day}/${p.month}` : '';
}

/** Texto do chamado ligado ao evento. */
export const textoChamado = (numero: number | null | undefined) =>
  numero != null ? `Chamado nº ${numero}` : 'Chamado aberto';
