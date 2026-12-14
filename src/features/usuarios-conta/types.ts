/**
 * Conta do cliente (tenant, ADR 0008 / NEXON-152): fazenda, condomínio. O
 * titular (papel `proprietario`) é o super usuário; ele cria Administradores,
 * e titular e administradores criam Operadores e Moradores.
 * Espelho das respostas de `/contas` em aupus-nexon-api.
 */

/** Papel do membro dentro da conta. */
export type PapelNaConta = 'titular' | 'admin' | 'operador' | 'morador';

/** Papéis que se cadastram pela conta (o titular nasce com ela). */
export type PapelNovoMembro = Exclude<PapelNaConta, 'titular'>;

export interface ContaResumo {
  id: string;
  nome: string;
  documento: string | null;
  ativo: boolean;
  titular_id: string;
  titular_nome: string;
  titular_email: string;
  plantas: number;
  admins: number;
  operadores: number;
  moradores: number;
}

export interface PlantaDaConta {
  id: string;
  nome: string;
  carregador: boolean;
  unidades: { id: string; nome: string }[];
}

export interface Moradia {
  id: string;
  planta_id: string;
  unidade_id: string | null;
  apartamento: string | null;
  validade: string | null;
  ativo: boolean;
}

export interface MembroDaConta {
  id: string;
  nome: string;
  email: string;
  telefone: string | null;
  status: string | null;
  papel: PapelNaConta;
  criado_em: string;
  criado_por: string | null;
  /** Ids das plantas: alocadas (admin), com equipamento liberado (operador) ou da moradia. */
  plantas: string[];
  equipamentos: number;
  validade: string | null;
  moradias: Moradia[];
}

export interface ContaDetalhe {
  conta: { id: string; nome: string; documento: string | null; ativo: boolean; titular_id: string };
  /** Papel de quem está vendo (proprietario, admin_conta ou um papel global). */
  meu_papel: string;
  pode_cadastrar: PapelNovoMembro[];
  plantas: PlantaDaConta[];
  membros: MembroDaConta[];
}

export interface NovoMembroDto {
  nome: string;
  email: string;
  telefone?: string;
  papel: PapelNovoMembro;
  plantaIds?: string[];
  morador?: { plantaId: string; unidadeId?: string; apartamento?: string; validade?: string };
  /** Usuário que já existe: aceite para mudar nome/telefone em todos os proprietários dele. */
  atualizarDados?: boolean;
}

/** Usuário já cadastrado com o e-mail digitado (NEXON-224). */
export interface UsuarioPorEmail {
  existe: boolean;
  id?: string;
  nome?: string;
  email?: string;
  telefone?: string | null;
  papel?: PapelNovoMembro | null;
  /** Papéis em que ele pode entrar neste proprietário. */
  papeis?: PapelNovoMembro[];
  /** Papel que ele já tem no NexON. */
  papelAtual?: 'proprietario' | 'admin' | 'operador' | 'morador' | null;
  jaNaConta?: boolean;
  outrosProprietarios?: number;
  podeAdicionar?: boolean;
  motivo?: string | null;
}

export interface NovoMembroResposta {
  id: string;
  existente: boolean;
  papel: PapelNovoMembro;
}

export const ROTULO_PAPEL_CONTA: Record<PapelNaConta, string> = {
  titular: 'Proprietário',
  admin: 'Administrador',
  operador: 'Operador',
  morador: 'Morador',
};

export const EXPLICACAO_PAPEL: Record<PapelNovoMembro, string> = {
  admin: 'Mesmos poderes do proprietário, só nas plantas escolhidas',
  operador: 'Vê e comanda só os equipamentos liberados',
  morador: 'Só a própria recarga no carregador',
};
