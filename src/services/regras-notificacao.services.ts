import { api } from '@/config/api';

/** NEXON-247 — Configurações › Notificações: quem é avisado, de quais pontos de quais equipamentos e por onde. */
export type EventoNotificacao = 'falha' | 'alerta' | 'sem_comunicacao' | 'falta_energia' | 'comando' | 'estado';
export type OrigemOperacao = 'pessoas' | 'agendamento' | 'sistema' | 'painel';
export type CanalNotificacao = 'push' | 'email' | 'whatsapp';

export interface ItemNotificacao {
  equipamento_id: string;
  /** Códigos dos pontos marcados. */
  pontos: string[];
}

export interface EquipamentoDaNotificacao {
  id: string;
  nome: string | null;
  tipo: string | null;
  unidade: string | null;
  planta_id: string | null;
  planta: string | null;
}

export interface Notificacao {
  id: string;
  nome: string;
  ativo: boolean;
  canais: CanalNotificacao[];
  /** Só vale para Operação. */
  origens: OrigemOperacao[];
  papeis: string[];
  /** Grupos com todos os papéis marcados; `["Todos"]` quando são todos. */
  grupos: string[];
  usuario_ids: string[];
  usuarios: { id: string; nome: string | null; rotulo_papel: string | null }[];
  itens: ItemNotificacao[];
  eventos: EventoNotificacao[];
  equipamentos: EquipamentoDaNotificacao[];
  created_at: string;
  updated_at: string;
}

/** Linha da tabela (BaseTable pede createdAt/updatedAt). */
export type NotificacaoLinha = Notificacao & { createdAt: string; updatedAt: string };

export interface PontoAlarme {
  codigo: string;
  rotulo: string;
  evento: EventoNotificacao;
  /** false = marcado no cadastro do equipamento, mas sem sinal ligado: nunca dispararia. */
  disponivel: boolean;
  motivo: 'sem_origem' | 'sem_cadastro' | null;
}

export interface EquipamentoOpcao {
  id: string;
  nome: string;
  tipo: string | null;
  unidade: string | null;
  planta_id: string;
  planta: string;
  pontos: PontoAlarme[];
}

export interface DestinatariosOpcoes {
  grupos: { id: string; rotulo: string; papeis: string[]; total: number }[];
  pessoas: { id: string; nome: string; papel: string; rotulo_papel: string; equipamentos: number }[];
}

export interface SalvarNotificacaoDto {
  nome: string;
  itens: ItemNotificacao[];
  canais: CanalNotificacao[];
  /** Só vale para Operação. */
  origens: OrigemOperacao[];
  papeis: string[];
  usuario_ids: string[];
  ativo: boolean;
}

export interface FiltrosNotificacoes {
  page?: number;
  limit?: number;
  search?: string;
  evento?: string;
  canal?: string;
  ativo?: string;
}

function unwrap<T>(response: { success?: boolean; data?: unknown } | undefined): T {
  if (response?.success !== undefined && response?.data) return response.data as T;
  return response as T;
}

class NotificacoesServiceClass {
  async getAll(params: FiltrosNotificacoes = {}): Promise<{ data: Notificacao[]; pagination: { total: number } }> {
    const searchParams = new URLSearchParams();
    Object.entries(params).forEach(([key, val]) => {
      if (val !== undefined && val !== '' && val !== 'all') searchParams.append(key, String(val));
    });
    const { data } = await api.get(`/regras-notificacao?${searchParams}`);
    return unwrap(data);
  }

  /** Com `notificacaoId`, vêm junto os pontos já gravados nela. */
  async equipamentos(notificacaoId?: string): Promise<EquipamentoOpcao[]> {
    const { data } = await api.get('/regras-notificacao/opcoes/equipamentos', { params: { notificacao: notificacaoId } });
    return unwrap<EquipamentoOpcao[]>(data) ?? [];
  }

  async destinatarios(equipamentoIds: string[]): Promise<DestinatariosOpcoes> {
    const { data } = await api.post('/regras-notificacao/opcoes/destinatarios', { equipamento_ids: equipamentoIds });
    return unwrap(data);
  }

  async create(dto: SalvarNotificacaoDto): Promise<Notificacao> {
    const { data } = await api.post('/regras-notificacao', dto);
    return unwrap(data);
  }

  async update(id: string, dto: Partial<SalvarNotificacaoDto>): Promise<Notificacao> {
    const { data } = await api.put(`/regras-notificacao/${id.trim()}`, dto);
    return unwrap(data);
  }

  async remove(id: string): Promise<void> {
    await api.delete(`/regras-notificacao/${id.trim()}`);
  }
}

export const NotificacoesService = new NotificacoesServiceClass();
