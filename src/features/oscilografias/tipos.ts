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
  /** Relé que gravou (cadastro dos canais, NEXON-230). */
  rele_id?: string | null;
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

// ---------------------------------------------------------------- análise do trip (NEXON-230)

export type TipoCanal = 'TRIP' | 'PARTIDA' | 'ESTADO_DJ' | 'COMANDO_ABRIR' | 'COMANDO_FECHAR' | 'BLOQUEIO_86' | 'OUTRO';
export type CorCanal = 'vermelho' | 'ambar' | 'verde' | 'azul' | 'cinza' | 'roxo';
export type TipoEvento = 'disturbio' | 'partida' | 'trip' | 'comando_abrir' | 'abertura_real' | 'dj_aberto' | 'fim_trip' | 'disparo';

export interface EventoTrip {
  chave: string;
  tipo: TipoEvento;
  rotulo: string;
  amostra: number;
  /** ms desde a 1ª amostra. */
  ms: number;
  canal: string | null;
}

export interface SaltoVetorial {
  fases: { fase: string; canal: string; graus: number; ciclo_ms: number | null }[];
  graus: number;
  ciclo_ms: number | null;
  ciclo_nominal_ms: number;
  delta_ms: number | null;
  freq_pos: { ms: number; hz: number }[];
  ajuste_graus: number | null;
}

export interface AvisoAnalise {
  codigo: 'salto_amostragem' | 'tensao_fora' | 'corrente_grosseira' | 'canal_sem_mapa' | 'disjuntor_lento' | 'corrente_baixa' | 'relacao_diferente' | string;
  texto: string;
}

export interface CanalExibicao {
  canal: string;
  nome_curto: string;
  tipo: TipoCanal;
  funcao: string | null;
  fase: string | null;
  cor: CorCanal;
  mapeado: boolean;
}

export interface AnaliseTrip {
  versao: number;
  zero: { tipo: 'trip' | 'partida' | 'disparo'; rotulo: string; amostra: number; ms: number; funcao: string | null; canal: string | null };
  eventos: EventoTrip[];
  tempos: { disturbio_trip_ms: number | null; trip_abertura_ms: number | null; abertura_52_ms: number | null; disjuntor_lento: boolean };
  salto: SaltoVetorial | null;
  trip_por_falta: boolean;
  canais: CanalExibicao[];
  avisos: AvisoAnalise[];
}

export interface Reescala {
  fator_tensao: number;
  fator_corrente: number;
  rtp_usado: number | null;
  rtp_real: number | null;
  rtc_usado: number | null;
  rtc_real: number | null;
}

export interface CanalMapeado {
  canal: string;
  ponto?: number | null;
  descricao: string;
  tipo: TipoCanal;
  funcao: string | null;
  fase: 'A' | 'B' | 'C' | 'N' | null;
  contato?: 'a' | 'b' | null;
  nome_curto: string;
  cor: CorCanal;
}

export interface CanalConfig extends CanalMapeado {
  origem: 'cadastro' | 'template' | 'sugestao';
  visto: boolean;
  sem_mapa: boolean;
}

export interface ConfigRele {
  rele_id: string;
  rele_nome: string;
  modelo: string | null;
  tem_template: boolean;
  canais: CanalConfig[];
  rtp_real: number | null;
  rtc_real: number | null;
  tensao_nominal_kv: number | null;
  ajuste_78_graus: number | null;
  relacoes_rele: { rtp: number | null; rtc: number | null } | null;
  atualizado_em: string | null;
  atualizado_por_nome: string | null;
}

export interface SalvarConfigRele {
  equipamento_id: string;
  mapa: CanalMapeado[];
  rtp_real: number | null;
  rtc_real: number | null;
  tensao_nominal_kv: number | null;
  ajuste_78_graus: number | null;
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
  /** NEXON-230 (API antiga não manda). */
  analise?: AnaliseTrip;
  reescala?: { aplicada: (Reescala & { em: string; por_nome: string | null }) | null; sugerida: Reescala | null };
  relacoes?: { rtp: number | null; rtc: number | null };
}

export interface PatchOscilografia {
  comentario?: string;
  analisada?: boolean;
  reescalar?: boolean;
}
