import { api } from '@/config/api';

export type Canal = 'whatsapp' | 'email' | 'push';
export type Familia = 'disjuntor' | 'rele' | 'ton' | 'outro';

export interface EquipamentoNotificavel {
  id: string;
  nome: string;
  familia: Familia;
  tipo: string | null;
  tem_nobreak: boolean;
  configurado: boolean;
}

export interface ConfigEvento {
  evento: string;
  rotulo: string;
  descricao: string;
  tem_lembrete: boolean;
  ativo: boolean;
  canais: Canal[];
  usuario_ids: string[];
  lembrete: boolean;
  lembrete_min: number;
  padrao: boolean;
}

export interface UsuarioAcesso {
  id: string;
  nome: string;
  email: string | null;
  telefone: string | null;
  papel: string;
}

export interface NotificacoesEquipamento {
  equipamento: { id: string; nome: string; familia: Familia; tem_nobreak: boolean; unidade_nome: string | null; planta_nome: string | null };
  usuarios: UsuarioAcesso[];
  eventos: ConfigEvento[];
}

const unwrap = <T,>(r: { data?: unknown }): T => {
  const d = r?.data as { data?: unknown } | undefined;
  return (d && typeof d === 'object' && 'data' in d ? d.data : d) as T;
};

const enc = encodeURIComponent;

export async function listarEquipamentos(unidadeId: string): Promise<EquipamentoNotificavel[]> {
  return unwrap<EquipamentoNotificavel[]>(await api.get(`/notificacoes-equipamento/equipamentos?unidade_id=${enc(unidadeId)}`)) ?? [];
}

export async function buscarNotificacoes(equipamentoId: string): Promise<NotificacoesEquipamento> {
  return unwrap<NotificacoesEquipamento>(await api.get(`/notificacoes-equipamento/${enc(equipamentoId)}`));
}

export async function salvarNotificacoes(equipamentoId: string, eventos: ConfigEvento[]): Promise<NotificacoesEquipamento> {
  const corpo = eventos.map(({ evento, ativo, canais, usuario_ids, lembrete, lembrete_min }) => ({ evento, ativo, canais, usuario_ids, lembrete, lembrete_min }));
  return unwrap<NotificacoesEquipamento>(await api.put(`/notificacoes-equipamento/${enc(equipamentoId)}`, { eventos: corpo }));
}

export async function copiarNotificacoes(
  origemId: string,
  destinoIds: string[],
): Promise<{ copiados: number; equipamentos: Array<{ nome: string; eventos: number; sem_acesso: number }> }> {
  return unwrap(await api.post(`/notificacoes-equipamento/${enc(origemId)}/copiar`, { destino_ids: destinoIds }));
}

export async function definirNobreak(equipamentoId: string, temNobreak: boolean): Promise<NotificacoesEquipamento> {
  return unwrap<NotificacoesEquipamento>(await api.put(`/notificacoes-equipamento/${enc(equipamentoId)}/nobreak`, { tem_nobreak: temNobreak }));
}

export { mensagemErro } from '../operacao/api';
