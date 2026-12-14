/** Contrato em `aupus-nexon-api/docs/OSCILOGRAFIAS.md` (NEXON-219). */

export type StatusOscilografia = 'baixando' | 'nova' | 'pendente' | 'analisada' | 'erro';
export type OrigemOscilografia = 'bandeirola' | 'abertura_sem_comando' | 'manual';

export interface OscilografiaItem {
  id: string;
  disparo_em: string;
  rotulo: string;
  protecao_codigo: string | null;
  status: StatusOscilografia;
  origem: OrigemOscilografia;
  progresso: number;
  analisada_em: string | null;
  analisada_por_nome: string | null;
  /** Presente quando `status = 'erro'`. */
  erro?: string | null;
}

export interface ListaOscilografias {
  itens: OscilografiaItem[];
  nao_analisadas: number;
}

export interface OscilografiaDetalhe {
  id: string;
  equipamento_id: string;
  equipamento: { id: string; nome: string } | null;
  rotulo: string;
  origem: OrigemOscilografia;
  status: StatusOscilografia;
  disparo_em: string;
  protecao_codigo: string | null;
  protecao_fases: string | null;
  fabricante_driver: string | null;
  taxa_hz: number | null;
  freq_nominal: number | null;
  amostras: number | null;
  inicio_falta_ms: number | null;
  abertura_ms: number | null;
  progresso: number;
  erro: string | null;
  comentario: string | null;
  aberta_em: string | null;
  analisada_em: string | null;
  analisada_por: string | null;
  analisada_por_nome?: string | null;
  baixada_em: string | null;
}

export type FaseCanal = 'A' | 'B' | 'C' | 'N';

export interface CanalAnalogico {
  id: string;
  fase: FaseCanal;
  unidade: 'kV' | 'A' | string;
  amostras: number[];
  calculado?: boolean;
}

export interface CanalDigital {
  id: string;
  nome: string;
  amostras: number[];
}

export interface DadosOscilografia {
  taxa_hz: number;
  freq_nominal: number;
  inicio: string;
  inicio_falta_ms: number | null;
  abertura_ms: number | null;
  duracao_ms: number;
  analogicos: CanalAnalogico[];
  digitais: CanalDigital[];
  validado_em_bancada: boolean;
}

export interface PatchOscilografia {
  comentario?: string;
  analisada?: boolean;
}
