import { describe, expect, it } from 'vitest';
import {
  capacidadesDoPapel,
  contaDoUsuario,
  isGestorConta,
  papelCanonico,
  papelECapacidades,
  rotuloDaRole,
} from './papeis';

describe('papéis (NEXON-20)', () => {
  it('nomes legados viram o papel de hoje', () => {
    expect(papelCanonico('super_admin')).toBe('admin');
    expect(papelCanonico('analista')).toBe('analista_automacao');
    expect(papelCanonico('gerente')).toBe('analista_operacao');
    expect(papelCanonico('propietario')).toBe('proprietario');
    expect(papelCanonico('cativo')).toBe('outro');
    expect(rotuloDaRole('gerente')).toBe('Analista de operação');
    expect(rotuloDaRole('super_admin')).toBe('Admin');
    expect(rotuloDaRole('vendedor')).toBe('vendedor');
  });

  it('matriz de quem cadastra quem', () => {
    expect(capacidadesDoPapel('admin').cadastra).toHaveLength(7);
    expect(capacidadesDoPapel('analista_automacao').cadastra).toEqual([
      'analista_operacao',
      'proprietario',
      'admin_conta',
      'operador',
      'morador',
    ]);
    expect(capacidadesDoPapel('analista_operacao').cadastra).toEqual(['proprietario', 'admin_conta', 'operador', 'morador']);
    expect(capacidadesDoPapel('proprietario').cadastra).toEqual(['admin_conta', 'operador', 'morador']);
    expect(capacidadesDoPapel('admin_conta').cadastra).toEqual(['operador', 'morador']);
    expect(capacidadesDoPapel('operador').cadastra).toEqual([]);
    expect(capacidadesDoPapel('morador').cadastra).toEqual([]);
  });

  it('o que cada papel vê', () => {
    const op = capacidadesDoPapel('operador');
    expect(op.verUnifilar || op.verComunicacao || op.configTecnica).toBe(false);
    expect(op.comandar && op.configOperacional).toBe(true);
    const prop = capacidadesDoPapel('proprietario');
    expect(prop.verNomeProprietario).toBe(false);
    expect(prop.verUnifilar && prop.comandar && prop.gerirAcessoOperador).toBe(true);
    expect(prop.configTecnica || prop.contadorFalhas || prop.global).toBe(false);
    expect(capacidadesDoPapel('analista_operacao').cadastroTecnico).toBe(false);
  });

  it('usa o que a API mandou e deriva da role quando falta', () => {
    expect(papelECapacidades({ roles: ['gerente'] }).papel).toBe('analista_operacao');
    expect(papelECapacidades({ roles: [{ name: 'operador' }] }).capacidades.verUnifilar).toBe(false);
    expect(papelECapacidades({ role_details: { name: 'admin' } }).capacidades.global).toBe(true);
    const r = papelECapacidades({ papel: 'proprietario', capacidades: { verUnifilar: false } });
    expect(r.papel).toBe('proprietario');
    expect(r.capacidades.verUnifilar).toBe(false);
    expect(r.capacidades.cadastra).toEqual(['admin_conta', 'operador', 'morador']);
    expect(papelECapacidades(null).papel).toBe('outro');
  });

  it('administrador da conta e morador (ADR 0008)', () => {
    expect(papelCanonico('admin_conta')).toBe('admin_conta');
    expect(papelCanonico('morador')).toBe('morador');
    expect(rotuloDaRole('admin_conta')).toBe('Administrador');
    expect(rotuloDaRole('morador')).toBe('Morador');
    expect(isGestorConta('proprietario') && isGestorConta('admin_conta')).toBe(true);
    expect(isGestorConta('operador') || isGestorConta('admin')).toBe(false);

    const adm = capacidadesDoPapel('admin_conta');
    const prop = capacidadesDoPapel('proprietario');
    expect({ ...adm, cadastra: [] }).toEqual({ ...prop, cadastra: [] });
    expect(adm.global).toBe(false);

    const mor = capacidadesDoPapel('morador');
    expect(mor.comandar || mor.verUnifilar || mor.analiseGeracao || mor.global).toBe(false);
    expect(papelECapacidades({ papel: 'admin_conta' }).papel).toBe('admin_conta');
  });

  it('conta do usuário vem do /auth/me', () => {
    expect(contaDoUsuario(null)).toBeNull();
    expect(contaDoUsuario({ conta: null })).toBeNull();
    expect(
      contaDoUsuario({ conta: { id: 'c1', nome: 'Fazenda', papel: 'titular', titular_id: 'u1', plantas: ['p1'] } }),
    ).toEqual({ id: 'c1', nome: 'Fazenda', papel: 'titular', titular_id: 'u1', plantas: ['p1'] });
    expect(contaDoUsuario({ conta: { id: 'c2', papel: 'admin' } })?.plantas).toEqual([]);
  });
});
