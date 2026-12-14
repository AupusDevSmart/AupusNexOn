import { api } from '@/config/api';
import type {
  EstadoComandoAparelho,
  Agente,
  AgenteGlobal,
  InstalacaoPc,
  Camera,
  CameraDescoberta,
  CameraDoEquipamento,
  CameraEvento,
  CameraPayload,
  ConfigCameras,
  ConfigCamerasPayload,
  DispositivoAcionavel,
  InstaladorAparelho,
  ListarEventosParams,
  Paginado,
  PedidoPareamento,
  ResumoCameras,
  StreamCamera,
  TokenMidia,
  TrechoHistorico,
} from '../types';

/** O interceptor do axios já desembrulha `{ success, data }`; isto cobre o caso de vir cru. */
function unwrap<T = unknown>(r: unknown): T {
  const o = r as { success?: unknown; data?: unknown } | null;
  if (o && o.success !== undefined && o.data !== undefined) return o.data as T;
  return r as T;
}

/** Lista que pode vir paginada (`{ data, pagination }`) ou como array puro. */
function lista<T>(r: unknown): T[] {
  const d = unwrap<unknown>(r);
  if (Array.isArray(d)) return d as T[];
  const o = d as { data?: unknown } | null;
  if (o && Array.isArray(o.data)) return o.data as T[];
  return [];
}

function paginado<T>(r: unknown, limit: number): Paginado<T> {
  const d = unwrap<unknown>(r);
  if (Array.isArray(d)) {
    return { data: d as T[], pagination: { page: 1, limit, total: d.length, totalPages: 1 } };
  }
  const o = (d ?? {}) as Partial<Paginado<T>>;
  const data = Array.isArray(o.data) ? o.data : [];
  return {
    data,
    pagination: o.pagination ?? { page: 1, limit, total: data.length, totalPages: 1 },
  };
}

/**
 * Rotas de usuário do módulo de câmeras (contrato `docs/cameras/API-CAMERAS.md`).
 * Rotas do agente ficam fora: só o `nexon-camera-agent` as usa.
 */
export const CamerasService = {
  async listar(unidadeId: string): Promise<Camera[]> {
    const { data } = await api.get('/cameras', { params: { unidade_id: unidadeId.trim() } });
    return lista<Camera>(data);
  },

  async detalhe(id: string): Promise<Camera> {
    const { data } = await api.get(`/cameras/${id.trim()}`);
    return unwrap<Camera>(data);
  },

  async criar(payload: CameraPayload & { unidade_id: string }): Promise<Camera> {
    const { data } = await api.post('/cameras', payload);
    return unwrap<Camera>(data);
  },

  async editar(id: string, payload: Partial<CameraPayload>): Promise<Camera> {
    const { data } = await api.patch(`/cameras/${id.trim()}`, payload);
    return unwrap<Camera>(data);
  },

  async excluir(id: string): Promise<void> {
    await api.delete(`/cameras/${id.trim()}`);
  },

  /** NEXON-219: câmeras que mostram o equipamento (vídeo no diálogo de comando do DJ). */
  async getDoEquipamento(equipamentoId: string): Promise<CameraDoEquipamento[]> {
    const { data } = await api.get(`/cameras/do-equipamento/${equipamentoId.trim()}`);
    return lista<CameraDoEquipamento>(data);
  },

  /** Pede o vídeo ao vivo; marca a câmera como assistida por 90 s. Repetir a cada 60 s. */
  async stream(id: string): Promise<StreamCamera> {
    const { data } = await api.get(`/cameras/${id.trim()}/stream`);
    return unwrap<StreamCamera>(data);
  },

  async foto(id: string): Promise<{ comando_id: string }> {
    const { data } = await api.post(`/cameras/${id.trim()}/foto`);
    return unwrap<{ comando_id: string }>(data);
  },

  /** Pede ao aparelho um trecho do histórico gravado (10..300 s). 409 aparelho offline, 429 pedidos demais. */
  async pedirTrecho(id: string, body: { inicio: string; duracao_s: number }): Promise<{ comando_id: string; estado: 'pendente' }> {
    const { data } = await api.post(`/cameras/${id.trim()}/trechos`, body);
    return unwrap<{ comando_id: string; estado: 'pendente' }>(data);
  },

  async trecho(comandoId: string): Promise<TrechoHistorico> {
    const { data } = await api.get(`/cameras/trechos/${comandoId.trim()}`);
    return unwrap<TrechoHistorico>(data);
  },

  async resumo(unidadeId: string): Promise<ResumoCameras> {
    const { data } = await api.get(`/cameras/unidades/${unidadeId.trim()}/resumo`);
    return unwrap<ResumoCameras>(data);
  },

  async config(unidadeId: string): Promise<ConfigCameras> {
    const { data } = await api.get(`/cameras/unidades/${unidadeId.trim()}/config`);
    return unwrap<ConfigCameras>(data);
  },

  async salvarConfig(unidadeId: string, payload: ConfigCamerasPayload): Promise<ConfigCameras> {
    const { data } = await api.put(`/cameras/unidades/${unidadeId.trim()}/config`, payload);
    return unwrap<ConfigCameras>(data);
  },

  /** Armamento manual: sobrepõe a agenda até `ate` (ou até desarmar). Devolve o resumo. */
  async armar(unidadeId: string, body: { armado: boolean; ate?: string }): Promise<ResumoCameras> {
    const { data } = await api.post(`/cameras/unidades/${unidadeId.trim()}/armar`, body);
    return unwrap<ResumoCameras>(data);
  },

  async acionar(unidadeId: string, dispositivo: DispositivoAcionavel): Promise<unknown> {
    const { data } = await api.post(`/cameras/unidades/${unidadeId.trim()}/acionar`, { dispositivo });
    return unwrap(data);
  },

  async eventos(params: ListarEventosParams): Promise<Paginado<CameraEvento>> {
    const limit = params.limit ?? 50;
    const { data } = await api.get('/cameras/eventos', { params: { ...params, limit } });
    return paginado<CameraEvento>(data, limit);
  },

  async evento(id: string): Promise<CameraEvento> {
    const { data } = await api.get(`/cameras/eventos/${id.trim()}`);
    return unwrap<CameraEvento>(data);
  },

  async marcarLido(id: string): Promise<CameraEvento | void> {
    const { data } = await api.post(`/cameras/eventos/${id.trim()}/lido`);
    return unwrap<CameraEvento | void>(data);
  },

  /** Instalador do Raspberry novo: versão, link da imagem e comando do Terminal (token 2 h). */
  async instalador(unidadeId?: string): Promise<InstaladorAparelho> {
    const id = unidadeId?.trim();
    const { data } = await api.get('/cameras/instalador', id ? { params: { unidade_id: id } } : undefined);
    return unwrap(data);
  },

  /** Versão do programa do aparelho publicada (para atualizar pela web). */
  async atualizacaoDisponivel(): Promise<{ versao: string | null; publicado_em?: string | null; notas?: string | null }> {
    const { data } = await api.get('/cameras/atualizacao');
    return unwrap(data);
  },

  /** Aparelho pela web: atualizar / reiniciar (admin) ou ler os registros. */
  async comandoAparelho(agenteId: string, tipo: 'atualizar' | 'reiniciar' | 'logs'): Promise<{ id: string }> {
    const { data } = await api.post(`/cameras/agentes/${agenteId.trim()}/comandos`, { tipo });
    return unwrap(data);
  },

  async estadoComandoAparelho(agenteId: string, comandoId: string): Promise<EstadoComandoAparelho> {
    const { data } = await api.get(`/cameras/agentes/${agenteId.trim()}/comandos/${comandoId.trim()}`);
    return unwrap(data);
  },

  /** Só admin: senha da câmera (registrado na auditoria). */
  async senhaCamera(id: string): Promise<{ usuario: string; senha: string }> {
    const { data } = await api.get(`/cameras/${id.trim()}/senha`);
    return unwrap(data);
  },

  /** Só admin: apaga eventos (registro, foto e clipe). */
  async excluirEventos(ids: string[]): Promise<{ excluidos: number }> {
    const { data } = await api.post('/cameras/eventos/excluir', { ids });
    return unwrap<{ excluidos: number }>(data);
  },

  async marcarTodosLidos(body: { unidade_id: string; camera_id?: string }): Promise<void> {
    await api.post('/cameras/eventos/lidos', body);
  },

  /** Instalações feitas pelo computador, mais novas primeiro (só administrador). */
  async instalacoesPc(): Promise<InstalacaoPc[]> {
    const { data } = await api.get('/cameras/instalacoes');
    return lista<InstalacaoPc>(data);
  },

  /** Registro do Terminal de uma instalação (só administrador). */
  async registroInstalacao(id: string): Promise<string> {
    const { data } = await api.get(`/cameras/instalacoes/${id.trim()}`);
    return ((data?.data ?? data)?.registro as string | null) ?? '';
  },

  /** Todos os aparelhos de todas as usinas (só administrador). */
  async todosAgentes(): Promise<AgenteGlobal[]> {
    const { data } = await api.get('/cameras/agentes/todos');
    return lista<AgenteGlobal>(data);
  },

  async agentes(unidadeId: string): Promise<Agente[]> {
    const { data } = await api.get('/cameras/agentes', { params: { unidade_id: unidadeId.trim() } });
    return lista<Agente>(data);
  },

  /** O token do agente só aparece nesta resposta. */
  async criarAgente(body: { unidade_id: string; nome: string }): Promise<{ agente: Agente; token: string }> {
    const { data } = await api.post('/cameras/agentes', body);
    return unwrap<{ agente: Agente; token: string }>(data);
  },

  /** Token novo: o antigo deixa de valer na hora. */
  async novoTokenAgente(id: string): Promise<{ token: string; agente?: Agente }> {
    const { data } = await api.post(`/cameras/agentes/${id.trim()}/token`);
    return unwrap<{ token: string; agente?: Agente }>(data);
  },

  /** Aparelhos aguardando pareamento na mesma rede (mesmo IP público) de quem pergunta. */
  async pareamentosProximos(): Promise<PedidoPareamento[]> {
    const { data } = await api.get('/cameras/pareamento/proximos');
    return lista<PedidoPareamento>(data);
  },

  /**
   * Vincula o aparelho: pelo `pedido_id` (aparelho próximo, só da mesma rede) ou pelo código de
   * 6 dígitos. Cria o agente e entrega o token a ele.
   */
  async vincularPareamento(
    body: ({ pedido_id: string } | { codigo: string }) & { unidade_id: string; nome?: string },
  ): Promise<{ agente: Agente }> {
    const { data } = await api.post('/cameras/pareamento/vincular', body);
    return unwrap<{ agente: Agente }>(data);
  },

  /** Câmeras que o agente achou na rede e ainda não estão cadastradas. */
  async descobertas(agenteId: string): Promise<CameraDescoberta[]> {
    const { data } = await api.get(`/cameras/agentes/${agenteId.trim()}/descobertas`);
    return lista<CameraDescoberta>(data);
  },

  /** NEXON-179: apaga aparelho, câmeras, eventos e arquivos (só admin; `confirmarNome` = nome do aparelho). */
  async apagarInstalacao(
    id: string,
    confirmarNome: string,
  ): Promise<{ apagado: boolean; cameras: number; eventos: number; comandos: number; descobertas: number; arquivos: number }> {
    const { data } = await api.post(`/cameras/agentes/${id.trim()}/apagar-instalacao`, { confirmar_nome: confirmarNome });
    return unwrap(data);
  },

  async removerAgente(id: string): Promise<void> {
    await api.delete(`/cameras/agentes/${id.trim()}`);
  },

  /** Token de mídia (2 h) para `<img>`/`<video>` sem header. */
  async tokenMidia(): Promise<TokenMidia> {
    const { data } = await api.get('/cameras/midia/token');
    return unwrap<TokenMidia>(data);
  },
};
