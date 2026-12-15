import type { Tom } from '@/core/components/common/padrao/tom';
import type { LogMqtt } from '../types';
import { textoAlarmeProtecao } from './protecao';

/**
 * Leitura humana de um evento (NEXON-197): natureza (o que aconteceu), motivo
 * (por quê), status e quem agiu. Tudo sai do que a API já devolve — mensagem,
 * dados_snapshot, regra, usuario e colunas de reconhecimento.
 */

function pt(d: string): Date | null {
  const x = new Date(d);
  return Number.isNaN(x.getTime()) ? null : x;
}

export function dataEvento(d: string): string {
  const x = pt(d);
  return x ? x.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : d;
}

export function horaEvento(d: string): string {
  const x = pt(d);
  return x ? x.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';
}

export function dataHoraEvento(d?: string | null): string {
  if (!d) return '—';
  const x = pt(d);
  return x ? x.toLocaleString('pt-BR') : d;
}

/** "DJ-MED · Fechar (modbus Rele@1/...)" → "Fechar". */
function acaoDoComando(log: LogMqtt): string {
  const sem = (log.comando_semantico || log.mensagem || '').replace(/\s*\(.*$/, '').split(':')[0];
  const partes = sem.split(' · ');
  return (partes.length > 1 ? partes.slice(1).join(' · ') : sem).trim() || 'Comando';
}

/**
 * "Relé: Oscilação de potência (78) atuada (fases A, B)" → { funcao: 'Oscilação de potência (78)', fases: 'A, B' }.
 * Alarme antigo ("Rele: 78 · Salto vetorial atuada [A,B]") continua lido.
 */
function protecaoDaMensagem(msg: string) {
  const corpo = msg.includes(': ') ? msg.slice(msg.indexOf(': ') + 2) : msg;
  const bloqueio = /BLOQUEADO/.test(corpo);
  const fases = corpo.match(/\[([^\]]+)\]\s*$/)?.[1] ?? corpo.match(/\(fases?\s+([^)]+)\)\s*$/i)?.[1] ?? null;
  const funcao = corpo
    .replace(/\[[^\]]*\]\s*$/, '')
    .replace(/\s*\(fases?\s+[^)]*\)\s*$/i, '')
    .replace(/\s+(atuada|atuado|BLOQUEADO)\s*$/i, '')
    .trim();
  return { funcao, bloqueio, fases };
}

export function ehComando(log: LogMqtt) {
  return log.tipo === 'comando';
}

export function ehReconhecimento(log: LogMqtt) {
  return log.tipo === 'reconhecimento';
}

export function ehAlarme(log: LogMqtt) {
  return !log.tipo || log.tipo === 'alerta';
}

/** O que aconteceu, em uma linha. Ex.: "Trip do relé de proteção". */
export function naturezaEvento(log: LogMqtt): string {
  const s = log.dados_snapshot ?? {};
  if (ehComando(log)) return `Comando: ${acaoDoComando(log)}`;
  if (ehReconhecimento(log)) return 'Reconhecimento de evento';
  if (s.kind === 'protecao_rele') return textoAlarmeProtecao(log) ?? 'Trip';
  if (s.kind === 'trip') return 'Trip do disjuntor';
  if (s.origem === 'comunicacao') return 'Falha de comunicação';
  if (log.regra?.nome) return log.regra.nome;
  return 'Alarme';
}

/** Por quê. Ex.: "Oscilação de potência (78)". */
export function motivoEvento(log: LogMqtt): string | null {
  const s = log.dados_snapshot ?? {};
  if (ehComando(log)) return null;
  if (ehReconhecimento(log)) return s.evento_mensagem ?? log.mensagem;
  if (s.kind === 'protecao_rele') {
    const { funcao, fases } = protecaoDaMensagem(log.mensagem);
    const base = /^\d/.test(funcao) ? `Atuação da função ${funcao}` : funcao;
    return fases ? `${base} (fases ${fases})` : base;
  }
  if (log.regra) {
    const lido = log.valor_lido != null ? ` (lido: ${Number(log.valor_lido)})` : '';
    return `${log.regra.campo_json} ${log.regra.operador} ${log.regra.valor}${lido}`;
  }
  return log.mensagem || null;
}

/** Texto da coluna Descrição. Comando leva quem executou. */
export function descricaoEvento(log: LogMqtt): string {
  if (ehComando(log)) {
    const quem = log.usuario?.nome ? ` · por ${log.usuario.nome}` : '';
    return `${naturezaEvento(log)}${quem}`;
  }
  if (ehReconhecimento(log)) return log.mensagem;
  // Proteção de relé: «Trip: Sobretensão (59)», uma linha (fases e detalhes ficam no modal).
  const prot = textoAlarmeProtecao(log);
  if (prot) return prot;
  const motivo = motivoEvento(log);
  const nat = naturezaEvento(log);
  return motivo && motivo !== log.mensagem ? `${nat} · ${motivo}` : log.mensagem || nat;
}

export interface StatusEvento {
  rotulo: string;
  tom: Tom;
  ponto?: boolean;
}

export function statusEvento(log: LogMqtt): StatusEvento {
  if (ehComando(log)) {
    const st = (log.status || '').toLowerCase();
    if (st === 'ok') return { rotulo: 'Executado', tom: 'sucesso' };
    if (!st || st === 'pendente' || st === 'enviado') return { rotulo: 'Enviado', tom: 'info' };
    return { rotulo: 'Falhou', tom: 'perigo' };
  }
  if (ehReconhecimento(log)) return { rotulo: 'Reconhecido', tom: 'info' };
  if (log.resolvido_em) return { rotulo: 'Normalizado', tom: 'sucesso' };
  if (log.reconhecido_em) return { rotulo: 'Reconhecido', tom: 'info' };
  if (log.silenciado_ate && new Date(log.silenciado_ate).getTime() > Date.now()) return { rotulo: 'Silenciado', tom: 'neutro' };
  return { rotulo: 'Ativo', tom: 'perigo', ponto: true };
}

/** Alarme ainda não reconhecido: mostra o botão Reconhecer. */
export function podeReconhecer(log: LogMqtt): boolean {
  return ehAlarme(log) && !log.reconhecido_em;
}
