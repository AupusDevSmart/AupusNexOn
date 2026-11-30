/**
 * Papéis do NexON e o que cada um pode (spec "NexON — Permissões e controle de
 * acesso", NEXON-20). Espelho de `aupus-nexon-api/src/core/modules/auth/papeis.ts`.
 *
 * O backend manda `papel` e `capacidades` no login e no `/auth/me`; esta cópia só
 * serve de fallback quando a resposta não trouxe (sessão salva antes da mudança,
 * API antiga). O front usa para esconder botão — quem protege é o backend.
 */
export type Papel =
  | 'admin'
  | 'analista_automacao'
  | 'analista_operacao'
  | 'proprietario'
  | 'admin_conta'
  | 'operador'
  | 'morador'
  | 'outro';

export const PAPEIS: readonly Exclude<Papel, 'outro'>[] = [
  'admin',
  'analista_automacao',
  'analista_operacao',
  'proprietario',
  'admin_conta',
  'operador',
  'morador',
];

export const ROTULO_PAPEL: Record<Papel, string> = {
  admin: 'Admin',
  analista_automacao: 'Analista de automação',
  analista_operacao: 'Analista de operação',
  proprietario: 'Proprietário',
  admin_conta: 'Administrador',
  operador: 'Operador',
  morador: 'Morador',
  outro: 'Sem papel',
};

export interface Capacidades {
  global: boolean;
  cadastroTecnico: boolean;
  verUnifilar: boolean;
  verComunicacao: boolean;
  contadorFalhas: boolean;
  verNomeProprietario: boolean;
  comandar: boolean;
  configTecnica: boolean;
  configOperacional: boolean;
  configUsina: boolean;
  tarifas: boolean;
  analiseGeracao: boolean;
  verValores: boolean;
  marcarPlantaTeste: boolean;
  liberarVerGeracao: boolean;
  gerirAcessoOperador: boolean;
  exportarRecargas: boolean;
  cadastra: Papel[];
}

/** Nome da tabela `roles` (ou legado) → papel canônico. */
export function papelCanonico(role?: string | null): Papel {
  const r = String(role ?? '').trim().toLowerCase().replace(/[-\s]/g, '_');
  switch (r) {
    case 'super_admin':
    case 'superadmin':
    case 'admin':
      return 'admin';
    case 'analista_automacao':
    case 'analista':
      return 'analista_automacao';
    case 'analista_operacao':
    case 'gerente':
      return 'analista_operacao';
    case 'proprietario':
    case 'propietario':
      return 'proprietario';
    case 'admin_conta':
      return 'admin_conta';
    case 'operador':
      return 'operador';
    case 'morador':
      return 'morador';
    default:
      return 'outro';
  }
}

/** Rótulo para exibir um nome de role, inclusive os legados. */
export function rotuloDaRole(role?: string | null): string {
  const p = papelCanonico(role);
  if (p === 'outro') return role ? String(role) : ROTULO_PAPEL.outro;
  return ROTULO_PAPEL[p];
}

const CADASTRA: Record<Papel, readonly Papel[]> = {
  admin: ['admin', 'analista_automacao', 'analista_operacao', 'proprietario', 'admin_conta', 'operador', 'morador'],
  analista_automacao: ['analista_operacao', 'proprietario', 'admin_conta', 'operador', 'morador'],
  analista_operacao: ['proprietario', 'admin_conta', 'operador', 'morador'],
  // ADR 0008: o titular da conta cria admins, operadores e moradores; o admin, operadores e moradores.
  proprietario: ['admin_conta', 'operador', 'morador'],
  admin_conta: ['operador', 'morador'],
  operador: [],
  morador: [],
  outro: [],
};

export function isGlobal(papel: Papel): boolean {
  return papel === 'admin' || papel === 'analista_automacao' || papel === 'analista_operacao';
}

/**
 * Quem administra uma conta do lado do cliente (ADR 0008): o proprietário
 * (titular, super usuário) e o Administrador da conta (só nas plantas alocadas).
 */
export function isGestorConta(papel: Papel): boolean {
  return papel === 'proprietario' || papel === 'admin_conta';
}

export function capacidadesDoPapel(papel: Papel): Capacidades {
  const global = isGlobal(papel);
  // Administrador da conta tem os poderes do proprietário, nas plantas alocadas.
  const dono = global || isGestorConta(papel);
  const operador = papel === 'operador';
  return {
    global,
    cadastroTecnico: papel === 'admin' || papel === 'analista_automacao',
    verUnifilar: dono,
    verComunicacao: dono,
    contadorFalhas: global,
    verNomeProprietario: !isGestorConta(papel),
    comandar: dono || operador,
    configTecnica: global,
    configOperacional: dono || operador,
    configUsina: global,
    tarifas: global,
    analiseGeracao: dono || operador,
    verValores: dono || operador,
    marcarPlantaTeste: papel === 'admin' || papel === 'analista_automacao',
    liberarVerGeracao: dono,
    gerirAcessoOperador: dono,
    exportarRecargas: dono,
    cadastra: [...CADASTRA[papel]],
  };
}

const PAPEIS_VALIDOS = new Set<string>([...PAPEIS, 'outro']);

/** Primeiro nome de role de um usuário, aceitando os vários formatos do backend. */
export function roleDoUsuario(user: unknown): string {
  const u = (user ?? {}) as {
    role?: unknown;
    role_details?: { name?: string } | null;
    roles?: unknown[];
  };
  const primeiro = Array.isArray(u.roles) && u.roles.length > 0 ? u.roles[0] : undefined;
  const doArray =
    typeof primeiro === 'string' ? primeiro : (primeiro as { name?: string } | undefined)?.name;
  return (
    doArray ||
    u.role_details?.name ||
    (typeof u.role === 'string' ? u.role : '') ||
    ''
  );
}

/**
 * Papel e capacidades de um usuário vindo da API. Usa o que o backend mandou
 * (`papel`/`capacidades`) e completa o que faltar pela role.
 */
export function papelECapacidades(user: unknown): { papel: Papel; capacidades: Capacidades } {
  const u = (user ?? {}) as { papel?: unknown; capacidades?: unknown };
  const papel: Papel =
    typeof u.papel === 'string' && PAPEIS_VALIDOS.has(u.papel)
      ? (u.papel as Papel)
      : papelCanonico(roleDoUsuario(user));
  const base = capacidadesDoPapel(papel);
  const vindas =
    u.capacidades && typeof u.capacidades === 'object'
      ? (u.capacidades as Partial<Capacidades>)
      : {};
  return {
    papel,
    capacidades: {
      ...base,
      ...vindas,
      cadastra: Array.isArray(vindas.cadastra) ? vindas.cadastra : base.cadastra,
    },
  };
}

/**
 * Conta (tenant, ADR 0008) do usuário logado, vinda do `/auth/me`. `titular` é
 * o proprietário (super usuário); `admin` é o Administrador da conta, que só vê
 * as `plantas` alocadas a ele. Equipe Aupus e operadores não têm conta aqui.
 */
export interface ContaDoUsuario {
  id: string;
  nome: string;
  papel: 'titular' | 'admin';
  titular_id: string;
  plantas: string[];
}

/** Conta que veio no usuário da API, ou null quando não veio/está malformada. */
export function contaDoUsuario(user: unknown): ContaDoUsuario | null {
  const c = (user as { conta?: unknown } | null)?.conta as Partial<ContaDoUsuario> | null | undefined;
  if (!c || typeof c !== 'object' || typeof c.id !== 'string') return null;
  return {
    id: c.id,
    nome: typeof c.nome === 'string' ? c.nome : '',
    papel: c.papel === 'titular' ? 'titular' : 'admin',
    titular_id: typeof c.titular_id === 'string' ? c.titular_id : '',
    plantas: Array.isArray(c.plantas) ? c.plantas.filter((p): p is string => typeof p === 'string') : [],
  };
}

export const MSG_SOMENTE_LEITURA = 'Somente leitura para este perfil';
