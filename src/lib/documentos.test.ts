import { describe, expect, it } from 'vitest';
import {
  cnpjValido,
  cpfCnpjValido,
  cpfValido,
  erroCpfCnpj,
  erroTelefone,
  exibirCpfCnpj,
  exibirTelefone,
  mascararCpfCnpj,
  mascararTelefone,
  telefoneValido,
} from './documentos';

describe('CPF/CNPJ', () => {
  it('mascara CPF e CNPJ conforme digita', () => {
    expect(mascararCpfCnpj('529')).toBe('529');
    expect(mascararCpfCnpj('5299822')).toBe('529.982.2');
    expect(mascararCpfCnpj('52998224725')).toBe('529.982.247-25');
    expect(mascararCpfCnpj('112223330001')).toBe('11.222.333/0001');
    expect(mascararCpfCnpj('11222333000181')).toBe('11.222.333/0001-81');
    expect(mascararCpfCnpj('11.222.333/0001-8199')).toBe('11.222.333/0001-81');
  });

  it('confere dígitos verificadores', () => {
    expect(cpfValido('529.982.247-25')).toBe(true);
    expect(cpfValido('529.982.247-26')).toBe(false);
    expect(cpfValido('111.111.111-11')).toBe(false);
    expect(cnpjValido('11.222.333/0001-81')).toBe(true);
    expect(cnpjValido('11.222.333/0001-82')).toBe(false);
    expect(cnpjValido('00000000000000')).toBe(false);
    expect(cpfCnpjValido('52998224725')).toBe(true);
    expect(cpfCnpjValido('123')).toBe(false);
  });

  it('mensagens de erro', () => {
    expect(erroCpfCnpj('')).toBeNull();
    expect(erroCpfCnpj('123')).toMatch(/CPF \(11/);
    expect(erroCpfCnpj('52998224726')).toBe('CPF inválido');
    expect(erroCpfCnpj('11222333000182')).toBe('CNPJ inválido');
    expect(erroCpfCnpj('11222333000181')).toBeNull();
  });

  it('exibição não estraga valor fora do padrão', () => {
    expect(exibirCpfCnpj('52998224725')).toBe('529.982.247-25');
    expect(exibirCpfCnpj('ABC-1')).toBe('ABC-1');
    expect(exibirCpfCnpj(null)).toBe('');
  });
});

describe('Telefone', () => {
  it('mascara fixo e celular', () => {
    expect(mascararTelefone('62')).toBe('(62');
    expect(mascararTelefone('6299')).toBe('(62) 99');
    expect(mascararTelefone('6233334444')).toBe('(62) 3333-4444');
    expect(mascararTelefone('62999998888')).toBe('(62) 99999-8888');
    expect(mascararTelefone('5562999998888')).toBe('(62) 99999-8888');
  });

  it('valida DDD e nono dígito', () => {
    expect(telefoneValido('(62) 99999-8888')).toBe(true);
    expect(telefoneValido('6233334444')).toBe(true);
    expect(telefoneValido('+55 62 99999-8888')).toBe(true);
    expect(telefoneValido('62899998888')).toBe(false);
    expect(telefoneValido('0299998888')).toBe(false);
    expect(telefoneValido('629999')).toBe(false);
  });

  it('mensagens e exibição', () => {
    expect(erroTelefone('')).toBeNull();
    expect(erroTelefone('6299')).toMatch(/incompleto/);
    expect(erroTelefone('62899998888')).toBe('Telefone inválido');
    expect(exibirTelefone('62999998888')).toBe('(62) 99999-8888');
    expect(exibirTelefone('ramal 12')).toBe('ramal 12');
  });
});
