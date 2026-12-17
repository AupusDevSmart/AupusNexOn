import { api } from '@/config/api';
import type { ConfigRele, DadosOscilografia, ListaOscilografias, OscilografiaDetalhe, PatchOscilografia, SalvarConfigRele } from './tipos';

/** O interceptor já desembrulha `{ success, data }`; isto cobre o caso de vir cru. */
function unwrap<T>(r: unknown): T {
  const o = r as { success?: unknown; data?: unknown } | null;
  if (o && o.success !== undefined && o.data !== undefined) return o.data as T;
  return r as T;
}

const id = (v: string) => encodeURIComponent(v.trim());

export const OscilografiasService = {
  async listar(equipamentoId: string): Promise<ListaOscilografias> {
    const { data } = await api.get('/oscilografias', { params: { equipamento_id: equipamentoId.trim() } });
    const d = unwrap<Partial<ListaOscilografias> | null>(data);
    return { itens: Array.isArray(d?.itens) ? d.itens : [], nao_analisadas: Number(d?.nao_analisadas ?? 0) || 0 };
  },

  async detalhe(oscId: string): Promise<OscilografiaDetalhe> {
    const { data } = await api.get(`/oscilografias/${id(oscId)}`);
    return unwrap<OscilografiaDetalhe>(data);
  },

  /** Primeira chamada passa a oscilografia de `nova` para `pendente` (a API registra a abertura). */
  async dados(oscId: string): Promise<DadosOscilografia> {
    const { data } = await api.get(`/oscilografias/${id(oscId)}/dados`);
    return unwrap<DadosOscilografia>(data);
  },

  async atualizar(oscId: string, corpo: PatchOscilografia): Promise<OscilografiaDetalhe> {
    const { data } = await api.patch(`/oscilografias/${id(oscId)}`, corpo);
    return unwrap<OscilografiaDetalhe>(data);
  },

  /** «Baixar nova do relé». */
  /** Acerta o relógio do relé com a hora de Brasília (só equipe Aupus; com download em curso, fica agendado). */
  async acertarRelogio(equipamentoId: string): Promise<{ agendado: boolean; motivo?: string }> {
    const { data } = await api.post(`/rele-oscilografia/equipamento/${encodeURIComponent(equipamentoId.trim())}/relogio`);
    return data?.data?.data ?? data?.data ?? data;
  },

  async baixar(equipamentoId: string): Promise<{ id: string; status: 'baixando' }> {
    const { data } = await api.post('/oscilografias/baixar', { equipamento_id: equipamentoId.trim() });
    return unwrap<{ id: string; status: 'baixando' }>(data);
  },

  /** Cadastro do relé para a oscilografia: mapa de canais, RTP/RTC real, tensão nominal, ajuste 78 (NEXON-230). */
  async configRele(equipamentoId: string, oscId?: string): Promise<ConfigRele> {
    const { data } = await api.get('/oscilografias/rele-config', {
      params: { equipamento_id: equipamentoId.trim(), ...(oscId ? { oscilografia_id: oscId.trim() } : {}) },
    });
    return unwrap<ConfigRele>(data);
  },

  async salvarConfigRele(corpo: SalvarConfigRele): Promise<ConfigRele> {
    const { data } = await api.put('/oscilografias/rele-config', corpo);
    return unwrap<ConfigRele>(data);
  },

  /** `.zip` com `.cfg` + `.dat` (COMTRADE C37.111-1999 ASCII). `ajustado` = com zero e reescala da análise. */
  async comtrade(oscId: string, ajustado = false): Promise<{ blob: Blob; nome: string }> {
    const r = await api.get(`/oscilografias/${id(oscId)}/comtrade`, { responseType: 'blob', ...(ajustado ? { params: { ajustado: 1 } } : {}) });
    const disp = String(r.headers?.['content-disposition'] ?? '');
    const m = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disp);
    const nome = m ? decodeURIComponent(m[1]) : `oscilografia-${oscId.trim()}.zip`;
    return { blob: r.data as Blob, nome };
  },
};

/** Mensagem de erro da API em pt-BR (`{ error: { message } }` ou `{ message }`), inclusive em resposta blob. */
export async function mensagemErroApi(e: unknown, padrao: string): Promise<string> {
  let corpo = (e as { response?: { data?: unknown } } | null)?.response?.data;
  if (typeof Blob !== 'undefined' && corpo instanceof Blob) {
    try {
      corpo = JSON.parse(await corpo.text());
    } catch {
      return padrao;
    }
  }
  return mensagemDoCorpo(corpo, padrao);
}

export function mensagemErroSync(e: unknown, padrao: string): string {
  return mensagemDoCorpo((e as { response?: { data?: unknown } } | null)?.response?.data, padrao);
}

function mensagemDoCorpo(corpo: unknown, padrao: string): string {
  const c = corpo as { error?: { message?: unknown }; message?: unknown } | null;
  const m = c?.error?.message ?? c?.message;
  if (Array.isArray(m) && typeof m[0] === 'string') return m[0];
  return typeof m === 'string' && m.trim() ? m : padrao;
}

/** Salva um blob como arquivo pelo navegador. */
export function salvarArquivo(blob: Blob, nome: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
