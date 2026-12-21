// src/services/equipamentos.services.ts
import { api } from '@/config/api';

// ============================================================================
// TIPOS DA API (baseados nos DTOs do backend)
// ============================================================================

/** Evento que um ponto de alarme gera nas Notificações. "Sem comunicação" é automático, não se cadastra. */
export type EventoAlarme = 'falha' | 'alerta' | 'falta_energia';
export interface PontoAlarmeCadastro { nome: string; evento: EventoAlarme; sem_origem?: boolean; parametro?: number | null }
/** Limite ajustável do ponto. */
export interface ParametroPonto { padrao: number; min: number; max: number; antes: string; depois: string }
export interface AlarmeNativo extends Omit<PontoAlarmeCadastro, 'parametro'> { codigo: string; oleo?: boolean; parametro?: ParametroPonto | null }
/** Pontos padrão do tipo de equipamento. */
export interface PontosNativos {
  medicao?: string[];
  comando: string[];
  status: string[];
  /** Aparecem no cadastro, mas vêm desmarcados. */
  opcionais?: string[];
  /** Entradas e saídas do painel do pivô, ligadas na Topologia. */
  sinais?: string[];
  /** Prazo padrão do retorno do comando, em segundos. */
  prazo_retorno_s?: number;
  alarme?: AlarmeNativo[];
  /** Tipo com lista própria: grupo sem ponto não aparece. */
  premarcar?: boolean;
}

export interface CreateEquipamentoApiData {
  nome: string;
  classificacao: 'UC' | 'UAR';
  unidade_id?: string;
  planta_id?: string;
  proprietario_id?: string;
  equipamento_pai_id?: string;
  tipo_equipamento_id?: string;
  fabricante?: string;
  modelo?: string;
  numero_serie?: string;
  tag?: string;
  status?: string;
  criticidade: '1' | '2' | '3' | '4' | '5';
  tipo_equipamento?: string;
  em_operacao?: 'sim' | 'nao';
  tipo_depreciacao?: 'linear' | 'uso';
  data_imobilizacao?: string;
  data_instalacao?: string;
  valor_imobilizado?: number;
  valor_depreciacao?: number;
  valor_contabil?: number;
  vida_util?: number;
  fornecedor?: string;
  centro_custo?: string;
  plano_manutencao?: string;
  localizacao?: string;
  localizacao_especifica?: string;
  observacoes?: string;
  mcpse?: boolean;
  mqtt_habilitado?: boolean;
  topico_mqtt?: string;
  automacao?: boolean;
  /** NEXON-245: onde aparece. 'iot' = só na Topologia; 'ambos' = nos dois. */
  origem?: 'unifilar' | 'iot' | 'ambos';
  tuc?: string;
  a1?: string;
  a2?: string;
  a3?: string;
  a4?: string;
  a5?: string;
  a6?: string;
  foto_url?: string;
  dados_tecnicos?: {
    campo: string;
    valor: string;
    tipo: string;
    unidade?: string;
  }[];

  /** Pontos de automacao (PR3). id opcional em UPDATE; create sempre ignora id. */
  pontos?: {
    id?: string;
    tipo: 'comando' | 'status' | 'medicao';
    nome: string;
    unidade?: string;
    ordem?: number;
    ativo?: boolean;
  }[];
}

export interface UpdateEquipamentoApiData extends Partial<CreateEquipamentoApiData> {}

export interface EquipamentoApiResponse {
  id: string;
  nome: string;
  classificacao: 'UC' | 'UAR';
  unidade_id?: string;
  planta_id?: string;
  proprietario_id?: string;
  equipamento_pai_id?: string;
  tipo_equipamento_id?: string;
  fabricante?: string;
  modelo?: string;
  numero_serie?: string;
  tag?: string;
  status?: string;
  criticidade: '1' | '2' | '3' | '4' | '5';
  tipo_equipamento?: string;
  em_operacao?: string;
  tipo_depreciacao?: string;
  data_imobilizacao?: Date;
  data_instalacao?: Date;
  valor_imobilizado?: number;
  valor_depreciacao?: number;
  valor_contabil?: number;
  vida_util?: number;
  fornecedor?: string;
  centro_custo?: string;
  plano_manutencao?: string;
  localizacao?: string;
  localizacao_especifica?: string;
  observacoes?: string;
  mcpse?: boolean;
  mqtt_habilitado?: boolean;
  topico_mqtt?: string;
  automacao?: boolean;
  /** NEXON-245: onde aparece. 'iot' = só na Topologia; 'ambos' = nos dois. */
  origem?: 'unifilar' | 'iot' | 'ambos';
  tuc?: string;
  a1?: string;
  a2?: string;
  a3?: string;
  a4?: string;
  a5?: string;
  a6?: string;
  foto_url?: string;
  created_at: Date;
  updated_at: Date;
  deleted_at?: Date;

  // Campos opcionais relacionados ao layout do diagrama
  posicao_x?: number;
  posicao_y?: number;
  rotacao?: number;
  propriedades?: Record<string, any>;

  // Relacionamentos
  unidade?: {
    id: string;
    nome: string;
    planta?: {
      id: string;
      nome: string;
      proprietario?: {
        id: string;
        nome: string;
        cpf_cnpj: string;
        tipo: 'pessoa_fisica' | 'pessoa_juridica';
      };
    };
  };
  planta?: {
    id: string;
    nome: string;
  };
  proprietario?: {
    id: string;
    nome: string;
    cpf_cnpj: string;
  };
  equipamento_pai?: {
    id: string;
    nome: string;
    classificacao: string;
    criticidade: string;
  };
  componentes_uar?: {
    id: string;
    nome: string;
    classificacao: string;
  }[];
  dados_tecnicos?: {
    id: string;
    campo: string;
    valor: string;
    tipo: string;
    unidade?: string;
  }[];
  totalComponentes?: number;

  // ✅ Tipo de equipamento (via relação tipo_equipamento_rel)
  tipoEquipamento?: {
    id: string;
    codigo: string;  // Ex: "INVERSOR_FRONIUS", "M160_SCHNEIDER"
    nome: string;
    categoria?: any;
    largura_padrao?: number;
    altura_padrao?: number;
    icone_svg?: string;
  };
  tipo_equipamento_rel?: {
    id: string;
    codigo: string;
    nome: string;
    categoria?: any;
    largura_padrao?: number;
    altura_padrao?: number;
    icone_svg?: string;
  };
}

export interface EquipamentosQueryParams {
  page?: number;
  limit?: number;
  search?: string;
  unidade_id?: string;
  planta_id?: string;
  proprietario_id?: string;
  classificacao?: 'UC' | 'UAR';
  criticidade?: '1' | '2' | '3' | '4' | '5';
  equipamento_pai_id?: string;
  semPlano?: boolean;
  /** Oculta PONTO e BARRAMENTO, os componentes visuais do diagrama. */
  ocultarVirtuais?: boolean;
  /** NEXON-245: 'unifilar' esconde os da Topologia; 'topologia' traz só os dela (e os 'ambos'). */
  origem?: 'unifilar' | 'topologia';
  mqtt_habilitado?: boolean;
  orderBy?: 'nome' | 'criticidade' | 'created_at' | 'fabricante' | 'valor_contabil';
  orderDirection?: 'asc' | 'desc';
}

export interface EquipamentosListApiResponse {
  data: EquipamentoApiResponse[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    pages: number;
  };
}

export interface PlantaEquipamentosResponse extends EquipamentosListApiResponse {
  planta: {
    id: string;
    nome: string;
    localizacao: string;
  };
}

export interface EstatisticasPlantaResponse {
  planta: {
    id: string;
    nome: string;
    localizacao: string;
  };
  totais: {
    equipamentos: number;
    equipamentosUC: number;
    componentesUAR: number;
  };
  porCriticidade: Record<string, number>;
  financeiro: {
    valorTotalContabil: number;
  };
}

/**
 * Resposta do POST /equipamentos/:id/cmd.
 * Espelha CommandResultDto do backend (apos desempacotar pelo interceptor).
 *
 * Mapeamento de status HTTP no backend:
 *  - 200: TON respondeu ok ou duplicate (este shape)
 *  - 400: equipamento sem mqtt_habilitado/topico_mqtt
 *  - 404: equipamento nao encontrado
 *  - 502: TON respondeu com error (cai no catch do axios)
 *  - 504: timeout (cai no catch)
 */
export interface CommandResult {
  cmd_id: string;
  status: 'ok' | 'duplicate';
  msg: string;
  ts: number;
  latency_ms: number;
}

/** Payload do `cmd` aceito pelo endpoint — string ou objeto Modbus BO. */
export type EquipamentoCommand = string | Record<string, unknown>;

export interface ComponentesGerenciamentoResponse {
  equipamentoUC: {
    id: string;
    nome: string;
    fabricante?: string;
    modelo?: string;
    planta?: {
      id: string;
      nome: string;
    };
    proprietario?: {
      id: string;
      nome: string;
    };
  };
  componentes: EquipamentoApiResponse[];
}

// ============================================================================
// SERVIÇO DE API
// ============================================================================


/** O que muda de um equipamento para o outro dentro de um lote. */
export interface ItemDoLoteApi {
  nome: string;
  tag?: string;
  numero_serie?: string;
  localizacao_especifica?: string;
}

export interface RespostaLoteApi {
  total: number;
  equipamentos: EquipamentoApiResponse[];
}

export class EquipamentosApiService {
  private readonly baseEndpoint = '/equipamentos';

  // ============================================================================
  // CRUD BÁSICO
  // ============================================================================

  async create(data: CreateEquipamentoApiData): Promise<EquipamentoApiResponse> {
  // console.log('🚀 API SERVICE: create iniciado');
  // console.log('🚀 API SERVICE: Dados para enviar:', JSON.stringify(data, null, 2));

  try {
    const response = await api.post<EquipamentoApiResponse>(this.baseEndpoint, data);
    // console.log('✅ API SERVICE: Resposta recebida:', response.data);
    return response.data;
  } catch (error: any) {
    // console.log('💥 API SERVICE: Erro capturado:', error);
    // console.log('💥 API SERVICE: Mensagem específica da API:', error.response?.data?.message);
    // console.log('💥 API SERVICE: Data completo:', JSON.stringify(error.response?.data, null, 2));
    throw error;
  }
}

  /**
   * Cadastra vários equipamentos iguais de uma vez.
   *
   * O backend cria os N numa transação só: ou entram todos, ou não entra
   * nenhum. Disparar N chamadas de create daqui deixaria órfãos no meio do
   * caminho quando um deles falhasse.
   *
   * O plano de manutenção não vai junto de propósito — é vinculado por
   * equipamento, depois.
   */
  async createLote(
    data: CreateEquipamentoApiData,
    itens: ItemDoLoteApi[],
  ): Promise<RespostaLoteApi> {
    const response = await api.post<any>(`${this.baseEndpoint}/lote`, { ...data, itens });
    // A resposta pode vir embrulhada em { success, data } pelo interceptor.
    return response.data?.data ?? response.data;
  }

  /**
   * De onde continuar a numeracao de nomes e TAGs.
   *
   * Quem ja tem tres inversores e duplica o primeiro espera o quarto: o ponto
   * de partida sai do que existe no banco, e nao do equipamento copiado.
   */
  async proximoSequencial(params: {
    unidade_id?: string;
    base_nome?: string;
    base_tag?: string;
  }): Promise<{ proximo_nome: number; proximo_tag: number }> {
    const response = await api.get<any>(`${this.baseEndpoint}/proximo-sequencial`, {
      params,
    });
    return response.data?.data ?? response.data;
  }

  /**
   * Copia a lista de anexos de um equipamento para outros.
   *
   * Os registros são independentes, mas apontam para o mesmo arquivo no
   * servidor — o upload acontece uma vez só.
   */
  async replicarAnexos(
    origemId: string,
    destinoIds: string[],
  ): Promise<{ total: number; anexos_por_equipamento: number }> {
    const response = await api.post<any>(`${this.baseEndpoint}/anexos/replicar`, {
      origem_equipamento_id: origemId?.trim(),
      destino_equipamento_ids: destinoIds.map((id) => id?.trim()).filter(Boolean),
    });
    return response.data?.data ?? response.data;
  }

  /**
   * Cria um equipamento rapidamente com dados mínimos
   * Ideal para adicionar equipamentos durante a edição do diagrama
   * @param unidadeId ID da unidade onde o equipamento será criado
   * @param tipoEquipamentoId ID do tipo de equipamento (ex: MEDIDOR, TRANSFORMADOR)
   * @param nome Nome opcional (será gerado automaticamente se não fornecido)
   * @param tag TAG opcional de identificação
   * @returns Promise com dados do equipamento criado
   */
  async criarEquipamentoRapido(
    unidadeId: string,
    tipoEquipamentoId: string,
    nome?: string,
    tag?: string,
    extra?: {
      localizacao_especifica?: string;
      possui_medicao?: boolean;
      possui_scs?: boolean;
      scs_comando?: boolean;
      scs_status?: boolean;
      pontos_medicao?: string[];
      pontos_comando?: string[];
      pontos_status?: string[];
      prazo_retorno_s?: number;
      pontos_alarme?: Array<{ nome: string; evento: EventoAlarme; parametro?: number }>;
      isolamento?: 'seco' | 'oleo' | null;
    },
  ): Promise<{ success: boolean; message: string; data: EquipamentoApiResponse }> {
    const response = await api.post<{ success: boolean; message: string; data: EquipamentoApiResponse }>(
      `${this.baseEndpoint}/rapido`,
      {
        unidade_id: unidadeId?.trim(),
        tipo_equipamento_id: tipoEquipamentoId?.trim(),
        nome: nome?.trim() || undefined,
        tag: tag?.trim() || undefined,
        classificacao: 'UC',
        ...(extra ?? {}),
      }
    );
    return response.data;
  }

  /** Tipos disponíveis no cadastro do unifilar (disp_unifilar), com sigla e pontos nativos. */
  async tiposUnifilar(): Promise<Array<{ id: string; codigo: string; nome: string; sigla: string | null; pontos_nativos?: PontosNativos; somente_visual?: boolean }>> {
    const r = await api.get<any>(`${this.baseEndpoint}/tipos-unifilar`);
    return (r?.data?.data ?? r?.data ?? []) as any;
  }

  /** Prévia da próxima TAG pra um tipo+unidade (sigla + tag). */
  async proximaTag(tipoEquipamentoId: string, unidadeId: string): Promise<{ sigla: string | null; tag: string }> {
    const r = await api.get<any>(`${this.baseEndpoint}/proxima-tag`, {
      params: { tipo_equipamento_id: tipoEquipamentoId?.trim(), unidade_id: unidadeId?.trim() },
    });
    return (r?.data?.data ?? r?.data) as any;
  }

  /** Valores atuais do cadastro simplificado (pra edição). */
  async getCadastroUnifilar(id: string): Promise<any> {
    const r = await api.get<any>(`${this.baseEndpoint}/${id.trim()}/cadastro-unifilar`);
    return (r?.data?.data ?? r?.data) as any;
  }

  /** Salva o cadastro simplificado do unifilar (tag, localização, checks SCS). */
  async editarCadastroUnifilar(
    id: string,
    dto: {
      tag?: string; localizacao_especifica?: string; tipo_equipamento_id?: string;
      possui_medicao?: boolean; possui_scs?: boolean; scs_comando?: boolean; scs_status?: boolean;
      pontos_medicao?: string[]; pontos_comando?: string[]; pontos_status?: string[]; prazo_retorno_s?: number;
      pontos_alarme?: Array<{ nome: string; evento: EventoAlarme; parametro?: number }>; isolamento?: 'seco' | 'oleo' | null;
    },
  ): Promise<any> {
    const r = await api.patch<any>(`${this.baseEndpoint}/${id.trim()}/cadastro-unifilar`, dto);
    return (r?.data?.data ?? r?.data) as any;
  }

  async findAll(params?: EquipamentosQueryParams): Promise<EquipamentosListApiResponse> {
    const response = await api.get<EquipamentosListApiResponse>(this.baseEndpoint, {
      params: {
        page: params?.page || 1,
        limit: params?.limit || 10,
        ...params
      }
    });
    return response.data;
  }

  async findOne(id: string): Promise<EquipamentoApiResponse> {
    console.log('🌐 [API SERVICE] findOne chamado para ID:', id);
    const response = await api.get<EquipamentoApiResponse>(`${this.baseEndpoint}/${id}`);
    console.log('🌐 [API SERVICE] Resposta completa (response):', response);
    console.log('🌐 [API SERVICE] response.data:', response.data);
    console.log('🌐 [API SERVICE] response.data (os dados reais):', response.data);

    // ✅ CORRIGIDO: A API retorna { success, data, meta }, precisamos retornar apenas o "data" interno
    const equipamento = response.data;
    console.log('✅ [API SERVICE] Equipamento extraído:', equipamento);
    console.log('✅ [API SERVICE] equipamento.id:', equipamento?.id);
    console.log('✅ [API SERVICE] equipamento.nome:', equipamento?.nome);
    console.log('✅ [API SERVICE] equipamento.tipo_equipamento:', equipamento?.tipo_equipamento);
    console.log('✅ [API SERVICE] equipamento.dados_tecnicos:', equipamento?.dados_tecnicos);

    return equipamento;
  }

  async update(id: string, data: UpdateEquipamentoApiData): Promise<EquipamentoApiResponse> {
    const response = await api.patch<EquipamentoApiResponse>(`${this.baseEndpoint}/${id}`, data);
    return response.data;
  }

  async remove(id: string): Promise<void> {
    await api.delete(`${this.baseEndpoint}/${id}`);
  }

  // ============================================================================
  // OPERAÇÕES ESPECÍFICAS PARA COMPONENTES
  // ============================================================================

  async findComponentesByEquipamento(equipamentoId: string): Promise<EquipamentoApiResponse[]> {
    const response = await api.get<EquipamentoApiResponse[]>(`${this.baseEndpoint}/${equipamentoId}/componentes`);
    return response.data;
  }

  async findEquipamentosUC(): Promise<{
    id: string;
    nome: string;
    fabricante?: string;
    modelo?: string;
    planta?: { id: string; nome: string };
  }[]> {
    const response = await api.get(`${this.baseEndpoint}/ucs-disponiveis`);
    return response.data;
  }

  async findUARDetalhes(uarId: string): Promise<EquipamentoApiResponse> {
    const response = await api.get<EquipamentoApiResponse>(`${this.baseEndpoint}/uar/${uarId}/detalhes`);
    return response.data;
  }

  async findComponentesParaGerenciar(ucId: string): Promise<ComponentesGerenciamentoResponse> {
    const response = await api.get<ComponentesGerenciamentoResponse>(`${this.baseEndpoint}/${ucId}/componentes/gerenciar`);
    return response.data;
  }

  async salvarComponentesUARLote(
    ucId: string, 
    componentes: Partial<CreateEquipamentoApiData & { id?: string }>[]
  ): Promise<{
    message: string;
    componentes: EquipamentoApiResponse[];
  }> {
    const response = await api.put(`${this.baseEndpoint}/${ucId}/componentes/batch`, {
      componentes
    });
    return response.data;
  }

  // ============================================================================
  // OPERAÇÕES POR PLANTA
  // ============================================================================

  async findByPlanta(plantaId: string, params?: EquipamentosQueryParams): Promise<PlantaEquipamentosResponse> {
    const response = await api.get<PlantaEquipamentosResponse>(
      `${this.baseEndpoint}/planta/${plantaId}/equipamentos`,
      { params }
    );
    return response.data;
  }

  async getEstatisticasPlanta(plantaId: string): Promise<EstatisticasPlantaResponse> {
    const response = await api.get<EstatisticasPlantaResponse>(
      `${this.baseEndpoint}/plantas/${plantaId}/estatisticas`
    );
    return response.data;
  }

  // ============================================================================
  // COMPONENTES VISUAIS (BARRAMENTO/PONTO)
  // ============================================================================

  async criarComponenteVisual(
    unidadeId: string,
    tipo: 'BARRAMENTO' | 'PONTO',
    nome?: string
  ): Promise<{ success: boolean; data: EquipamentoApiResponse; meta?: any }> {
    const response = await api.post<{ success: boolean; data: EquipamentoApiResponse; meta?: any }>(
      `${this.baseEndpoint}/virtual/${unidadeId}/${tipo}`,
      nome ? { nome } : {}
    );
    return response.data;
  }

  // ============================================================================
  // OPERAÇÕES POR UNIDADE
  // ============================================================================

  async findByUnidade(unidadeId: string, params?: EquipamentosQueryParams): Promise<EquipamentosListApiResponse> {
    const response = await api.get<EquipamentosListApiResponse>(
      `${this.baseEndpoint}/unidade/${unidadeId}/equipamentos`,
      { params }
    );
    return response.data;
  }

  async uploadFoto(id: string, file: File): Promise<{ fotoUrl: string }> {
    const formData = new FormData();
    formData.append('file', file);
    const response = await api.post<{ fotoUrl: string }>(
      `${this.baseEndpoint}/${id.trim()}/upload-foto`,
      formData,
      { headers: { 'Content-Type': 'multipart/form-data' } }
    );
    return response.data;
  }

  async removeFoto(id: string): Promise<{ fotoUrl: null }> {
    const response = await api.delete<{ fotoUrl: null }>(
      `${this.baseEndpoint}/${id.trim()}/foto`
    );
    return response.data;
  }

  // ============================================================================
  // COMANDOS MQTT
  // ============================================================================

  /**
   * Envia comando MQTT para um equipamento e aguarda ack do TON.
   * Backend publica em <topico_mqtt>/cmd e aguarda <topico_mqtt>/cmd/ack
   * com retransmissao automatica.
   *
   * Permission necessaria: equipamentos.comandar
   *
   * @param id ID do equipamento (CUID)
   * @param cmd Comando — string para atalhos firmware ('r1 on', 'tr2 off',
   *            'status') ou objeto Modbus BO ({device, cmd}).
   * @returns CommandResult com status do TON ('ok' ou 'duplicate' = sucesso)
   * @throws AxiosError em 4xx/5xx — verificar error.response.data.error.message
   */
  async sendCommand(
    id: string,
    cmd: EquipamentoCommand,
    sim = false,
    testMac?: string,
  ): Promise<CommandResult> {
    // sim=true: backend publica em TESTE/<topico>/cmd (firmware de simulacao),
    // sem tocar o equipamento de producao. Usado pelo painel de comando do IoT.
    // testMac (remap de bancada): backend reescreve .../satellite/<MAC> pro MAC do
    // board físico de bancada, roteando o teste pra ele sem tocar no cadastro.
    const body = sim
      ? testMac
        ? { cmd, sim: true, testMac }
        : { cmd, sim: true }
      : { cmd };
    const response = await api.post<CommandResult>(
      `${this.baseEndpoint}/${id.trim()}/cmd`,
      body,
    );
    return response.data;
  }
}

// Instância única do serviço
export const equipamentosApi = new EquipamentosApiService();

// ============================================================================
// ALIASES DE COMPATIBILIDADE
// ============================================================================
// Alias para compatibilidade com imports que usam `EquipamentosService`
export const EquipamentosService = {
  getEquipamentosByUnidade: (unidadeId: string, params?: EquipamentosQueryParams) =>
    equipamentosApi.findByUnidade(unidadeId, params),
  updateEquipamento: (id: string, data: UpdateEquipamentoApiData) =>
    equipamentosApi.update(id, data),
};

// Alias de tipo (Equipamento == EquipamentoApiResponse)
export type Equipamento = EquipamentoApiResponse;