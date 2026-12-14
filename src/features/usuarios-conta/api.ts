import { api } from '@/config/api';
import type { ContaDetalhe, ContaResumo, NovoMembroDto, NovoMembroResposta, UsuarioPorEmail } from './types';

/** A API embrulha a resposta em `{ data }` (ResponseInterceptor); aceita as duas formas. */
const dados = <T,>(res: { data?: unknown }): T => {
  const corpo = res?.data as { data?: unknown } | undefined;
  return (corpo && typeof corpo === 'object' && !Array.isArray(corpo) && 'data' in corpo ? corpo.data : corpo) as T;
};

/** Mensagem do erro da API (`{ message }` ou `{ error: { message } }`). */
export function mensagemDoErro(err: unknown, padrao: string): string {
  const d = (err as { response?: { data?: { message?: unknown; error?: { message?: unknown } } } })?.response?.data;
  const m = d?.error?.message ?? d?.message;
  if (Array.isArray(m)) return m.join(', ');
  return (typeof m === 'string' && m) || padrao;
}

const id = (v: string) => encodeURIComponent(v.trim());

export const ContasApi = {
  async listar(): Promise<ContaResumo[]> {
    const lista = dados<ContaResumo[]>(await api.get('/contas'));
    return Array.isArray(lista) ? lista : [];
  },

  async detalhe(contaId: string): Promise<ContaDetalhe> {
    return dados<ContaDetalhe>(await api.get(`/contas/${id(contaId)}`));
  },

  async atualizar(contaId: string, corpo: { nome?: string; documento?: string | null }): Promise<ContaDetalhe> {
    return dados<ContaDetalhe>(await api.patch(`/contas/${id(contaId)}`, corpo));
  },

  async buscarPorEmail(contaId: string, email: string): Promise<UsuarioPorEmail> {
    return dados<UsuarioPorEmail>(await api.get(`/contas/${id(contaId)}/usuarios/por-email`, { params: { email } }));
  },

  async criarMembro(contaId: string, corpo: NovoMembroDto): Promise<NovoMembroResposta> {
    return dados<NovoMembroResposta>(await api.post(`/contas/${id(contaId)}/usuarios`, corpo));
  },

  async definirPlantasAdmin(contaId: string, usuarioId: string, plantaIds: string[]): Promise<void> {
    await api.put(`/contas/${id(contaId)}/usuarios/${id(usuarioId)}/plantas`, { plantaIds });
  },

  async removerMembro(contaId: string, usuarioId: string): Promise<ContaDetalhe> {
    return dados<ContaDetalhe>(await api.delete(`/contas/${id(contaId)}/usuarios/${id(usuarioId)}`));
  },
};

export interface LinkSenhaResposta {
  message: string;
  email: string;
  enviado: boolean;
  link: string;
  expira_em: string;
}

/** NEXON-151: link para o usuário criar a senha (vale para qualquer papel que você gere). */
export const UsuariosLinkSenhaApi = {
  async enviar(usuarioId: string): Promise<LinkSenhaResposta> {
    return dados<LinkSenhaResposta>(await api.post(`/usuarios/${id(usuarioId)}/link-senha`));
  },
};
