// Máscara e validação de telefone e CPF/CNPJ — fonte única para todo o web NexON.
// O valor guardado/enviado à API é só dígitos; a máscara é só de exibição.

export const somenteDigitos = (valor: string | null | undefined): string =>
  (valor ?? '').replace(/\D/g, '');

// ---------------------------------------------------------------- CPF / CNPJ

/** CPF até 11 dígitos (000.000.000-00), CNPJ de 12 a 14 (00.000.000/0000-00). */
export function mascararCpfCnpj(valor: string | null | undefined): string {
  const d = somenteDigitos(valor).slice(0, 14);
  if (d.length <= 11) {
    if (d.length <= 3) return d;
    if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
    if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
    return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
  }
  if (d.length <= 12) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8)}`;
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}

export function cpfValido(valor: string | null | undefined): boolean {
  const n = somenteDigitos(valor);
  if (n.length !== 11 || /^(\d)\1+$/.test(n)) return false;
  const dv = (base: string, peso: number) => {
    let soma = 0;
    for (let i = 0; i < base.length; i++) soma += Number(base[i]) * (peso - i);
    const r = 11 - (soma % 11);
    return r >= 10 ? 0 : r;
  };
  return dv(n.slice(0, 9), 10) === Number(n[9]) && dv(n.slice(0, 10), 11) === Number(n[10]);
}

export function cnpjValido(valor: string | null | undefined): boolean {
  const n = somenteDigitos(valor);
  if (n.length !== 14 || /^(\d)\1+$/.test(n)) return false;
  const dv = (base: string) => {
    let soma = 0;
    let peso = base.length - 7;
    for (let i = 0; i < base.length; i++) {
      soma += Number(base[i]) * peso;
      peso = peso === 2 ? 9 : peso - 1;
    }
    const r = soma % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return dv(n.slice(0, 12)) === Number(n[12]) && dv(n.slice(0, 13)) === Number(n[13]);
}

export const cpfCnpjValido = (valor: string | null | undefined): boolean => {
  const n = somenteDigitos(valor);
  return n.length === 11 ? cpfValido(n) : n.length === 14 ? cnpjValido(n) : false;
};

/** Mensagem de erro para o campo, ou null se estiver ok (vazio é ok: obrigatoriedade é do form). */
export function erroCpfCnpj(valor: string | null | undefined): string | null {
  const n = somenteDigitos(valor);
  if (!n) return null;
  if (n.length !== 11 && n.length !== 14) return 'Informe um CPF (11 dígitos) ou CNPJ (14 dígitos)';
  if (n.length === 11 && !cpfValido(n)) return 'CPF inválido';
  if (n.length === 14 && !cnpjValido(n)) return 'CNPJ inválido';
  return null;
}

// ------------------------------------------------------------------ Telefone

/**
 * Telefone brasileiro com DDD: (62) 3333-4444 ou (62) 99999-8888.
 * Se vier com o 55 do país (12–13 dígitos), o 55 é descartado.
 */
export function mascararTelefone(valor: string | null | undefined): string {
  let d = somenteDigitos(valor);
  if (d.length > 11 && d.startsWith('55')) d = d.slice(2);
  d = d.slice(0, 11);
  if (!d) return '';
  if (d.length <= 2) return `(${d}`;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

/** Dígitos do telefone sem o 55 do país. */
export function normalizarTelefone(valor: string | null | undefined): string {
  let d = somenteDigitos(valor);
  if (d.length > 11 && d.startsWith('55')) d = d.slice(2);
  return d;
}

export function telefoneValido(valor: string | null | undefined): boolean {
  const d = normalizarTelefone(valor);
  if (d.length !== 10 && d.length !== 11) return false;
  if (d[0] === '0' || d[1] === '0') return false; // DDD 11–99
  if (d.length === 11 && d[2] !== '9') return false; // celular começa com 9
  return true;
}

export function erroTelefone(valor: string | null | undefined): string | null {
  const d = normalizarTelefone(valor);
  if (!d) return null;
  if (d.length < 10) return 'Telefone incompleto: informe DDD + número';
  if (!telefoneValido(d)) return 'Telefone inválido';
  return null;
}

// ---------------------------------------------------------------- Exibição

/** Para tabelas e detalhes: formata quando o valor tem tamanho conhecido, senão devolve como veio. */
export function exibirCpfCnpj(valor: string | null | undefined): string {
  const n = somenteDigitos(valor);
  return n.length === 11 || n.length === 14 ? mascararCpfCnpj(n) : (valor ?? '');
}

export function exibirTelefone(valor: string | null | undefined): string {
  const n = normalizarTelefone(valor);
  return n.length === 10 || n.length === 11 ? mascararTelefone(n) : (valor ?? '');
}
