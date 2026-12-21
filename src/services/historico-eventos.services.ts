import { api } from '@/config/api';

/**
 * Histórico de eventos (NEXON-203). A API entrega cada evento pronto para mostrar: título,
 * etiqueta, origem e linha do tempo já em linguagem do operador. O front só desenha — não
 * traduz, não agrupa e não filtra texto. Contrato: aupus-nexon-api/docs/HISTORICO-EVENTOS.md.
 */

export type TomEtiqueta = 'andamento' | 'ok' | 'alerta' | 'erro' | 'neutro';
export type TomPasso = 'ok' | 'alerta' | 'erro';
export type ConfirmacaoEvento = 'confirmado' | 'confirmado_atrasado' | 'sem_confirmacao';
export type CriticidadeEvento = 'alta' | 'media';
export type CategoriaEvento = 'comando' | 'parada_automatica' | 'alarme' | 'energia' | 'painel' | 'comunicacao';
/** NEXON-219: cor da bolinha da linha — trip vermelho, DJ fechado verde, falta de energia amarelo, demais cinza. */
export type MarcadorEvento = 'erro' | 'ok' | 'alerta' | 'neutro';

export interface PassoEvento {
  em: string;
  texto: string;
  quem?: string | null;
  tom?: TomPasso | null;
}

export interface EventoHistorico {
  /** Estável entre recargas: chave da linha (abrir/recolher sobrevive ao refresh). */
  id: string;
  /** Início, ISO UTC. */
  em: string;
  fim_em: string | null;
  equipamento: { id: string; nome: string; local: string | null; tipo: 'pivo' | 'disjuntor' | 'inversor' | 'medidor' };
  categoria: CategoriaEvento;
  titulo: string;
  etiqueta: { texto: string; tom: TomEtiqueta } | null;
  origem: string;
  confirmacao: ConfirmacaoEvento | null;
  criticidade: CriticidadeEvento | null;
  linha_do_tempo: PassoEvento[];
  resumo: Array<{ rotulo: string; valor: string }> | null;
  chamado: {
    id: string; numero: number | null; titulo: string | null; status: string | null;
    /** NEXON-219: protocolo da concessionária (falta de energia), quando houver. */
    protocolo?: string | null;
  } | null;
  /** NEXON-219: cor da bolinha (API nova; ausente na antiga → deriva da etiqueta). */
  marcador?: MarcadorEvento | null;
  /** NEXON-219: oscilografia ligada ao trip, quando houver. */
  oscilografia_id?: string | null;
}

export interface PaginaEventos {
  eventos: EventoHistorico[];
  /** Passe em `ate` para "Ver mais"; `null` = acabou. */
  proximo: string | null;
}

export interface ResumoEventos {
  eventos_hoje: number;
  paradas_automaticas_hoje: number;
  comandos_sem_confirmacao_hoje: number;
  sem_comunicacao_agora: number;
}

export interface ListarEventosParams {
  /** Um equipamento (modal). Sem ele: tela geral. */
  equipamentoId?: string;
  /** Cursor: eventos que começaram antes disto (o `proximo` da página anterior). */
  ate?: string;
  dias?: number;
  limit?: number;
}

/** Tira o envelope `{ success, data }` da API. */
function unwrap<T>(body: unknown): T {
  const b = body as { success?: unknown; data?: unknown } | null;
  return (b && b.success !== undefined && b.data !== undefined ? b.data : body) as T;
}

export const historicoEventosService = {
  async listar(params: ListarEventosParams = {}, signal?: AbortSignal): Promise<PaginaEventos> {
    const query: Record<string, string | number> = {};
    // Id de equipamento às vezes volta do backend com espaço no fim.
    if (params.equipamentoId?.trim()) query.equipamentoId = params.equipamentoId.trim();
    if (params.ate) query.ate = params.ate;
    if (params.dias) query.dias = params.dias;
    if (params.limit) query.limit = params.limit;
    const { data } = await api.get('/historico-eventos', { params: query, signal });
    const d = unwrap<Partial<PaginaEventos> | null>(data);
    return { eventos: Array.isArray(d?.eventos) ? d.eventos : [], proximo: d?.proximo ?? null };
  },

  async resumo(signal?: AbortSignal): Promise<ResumoEventos> {
    const { data } = await api.get('/historico-eventos/resumo', { signal });
    const d = unwrap<Partial<ResumoEventos> | null>(data);
    return {
      eventos_hoje: Number(d?.eventos_hoje ?? 0),
      paradas_automaticas_hoje: Number(d?.paradas_automaticas_hoje ?? 0),
      comandos_sem_confirmacao_hoje: Number(d?.comandos_sem_confirmacao_hoje ?? 0),
      sem_comunicacao_agora: Number(d?.sem_comunicacao_agora ?? 0),
    };
  },
};
