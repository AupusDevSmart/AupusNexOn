export interface PessoaLog {
  id: string | null;
  nome: string | null;
}

/** Linha da tela Eventos (GET /logs-mqtt): alarme, comando ou reconhecimento. */
export interface LogMqtt {
  id: string;
  /** 'alerta' | 'comando' | 'reconhecimento' (NEXON-197). */
  tipo?: string;
  regra_id: string;
  equipamento_id: string;
  valor_lido: number;
  mensagem: string;
  severidade: string;
  dados_snapshot: any;
  created_at: string;
  createdAt: string;
  updatedAt: string;
  regra?: {
    id: string;
    nome: string;
    campo_json: string;
    operador: string;
    valor: number;
  } | null;
  equipamento?: { id: string; nome: string } | null;
  /** Comando: 'ok' | 'timeout' | 'erro'...; reconhecimento: 'reconhecido'. */
  status?: string | null;
  comando_semantico?: string | null;
  dispositivo?: string | null;
  /** Quem deu o comando / quem reconheceu (linha de reconhecimento). */
  usuario?: PessoaLog | null;
  reconhecido_em?: string | null;
  reconhecido_por?: PessoaLog | null;
  resolvido_em?: string | null;
  resolvido_por?: PessoaLog | null;
  silenciado_ate?: string | null;
}

export interface LogsMqttFilters {
  search: string;
  equipamentoId: string;
  unidadeId: string;
  severidade: string;
  dataInicial: string;
  dataFinal: string;
  page: number;
  limit: number;
}
