// src/features/usuarios/config/form-config.tsx - ATUALIZADO PARA DTO
import { useEffect, useMemo } from 'react';
import { FormField } from '@/core/types/base';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/core/components/ui/select';
import { EstadoSelect } from '@/core/components/common/EstadoSelect';
import { CidadeSelect } from '@/core/components/common/CidadeSelect';
import { CEPInput } from '@/core/components/common/CEPInput';
import { CpfCnpjInput, TelefoneInput } from '@/components/ui/input-documento';
import { erroCpfCnpj, erroTelefone } from '@/lib/documentos';

type CampoDocumentoProps = { value?: string | null; onChange: (v: string) => void; disabled?: boolean };
import { GerenteSelect } from '@/core/components/common/GerenteSelect';
import { ConcessionariaSelect } from '@/core/components/common/ConcessionariaSelect';
import { OrganizacaoSelect } from '@/core/components/common/OrganizacaoSelect';
import { useRoles, useUserStore } from '@/core/context/hooks';
import { PAPEIS, ROTULO_PAPEL, papelCanonico, rotuloDaRole } from '@/store/papeis';

// SELETOR DE PAPEL (NEXON-20, seção 3 "quem cadastra quem").
// Mostra só os 5 papéis da spec, limitados ao que o usuário logado pode
// cadastrar (`capacidades.cadastra`, do /auth/me). Os nomes legados (gerente,
// analista, super_admin) não aparecem para criação, mas um usuário antigo com
// esses papéis continua exibido com o rótulo do papel que vale hoje.
const PAPEIS_SO_NA_CONTA: readonly string[] = ['admin_conta', 'morador'];

const RoleSelector = ({ value, onChange, disabled, mode }: any) => {
  const { roles, loading, error } = useRoles();
  const { capacidades } = useUserStore();
  const cadastra: string[] = capacidades?.cadastra ?? [];

  const opcoes = useMemo(() => {
    const nomesNoBanco = new Set(roles.map((r: any) => String(r.value).toLowerCase()));
    return PAPEIS.filter((p) => cadastra.includes(p))
      // Administrador e morador nascem dentro de uma conta (ADR 0008): são
      // criados na aba da conta, que já liga a conta e as plantas.
      .filter((p) => !PAPEIS_SO_NA_CONTA.includes(p))
      // Papel que ainda não existe na tabela `roles` (migração não rodou) fica de fora.
      .filter((p) => roles.length === 0 || nomesNoBanco.has(p))
      .map((p) => ({ value: p as string, label: ROTULO_PAPEL[p] }));
  }, [roles, cadastra]);

  const valorAtual = value && String(value).trim() !== '' ? String(value) : undefined;
  const papelAtual = valorAtual ? papelCanonico(valorAtual) : undefined;
  // Legado (gerente → analista_operacao) aponta para a opção do papel equivalente.
  const opcaoAtual = papelAtual ? opcoes.find((o) => o.value === papelAtual) : undefined;

  // Quem só cadastra um papel (proprietário → operador) já sai com ele marcado.
  useEffect(() => {
    if (mode === 'create' && !disabled && !valorAtual && opcoes.length === 1) {
      onChange(opcoes[0].value);
    }
  }, [mode, disabled, valorAtual, opcoes, onChange]);

  if (loading) {
    return (
      <Select disabled>
        <SelectTrigger>
          <SelectValue placeholder="Carregando tipos de usuário..." />
        </SelectTrigger>
      </Select>
    );
  }

  if (error && roles.length === 0 && opcoes.length === 0) {
    return (
      <div className="flex items-center p-3 border border-red-200 rounded-md bg-red-50 dark:bg-red-950 dark:border-red-800">
        <div className="text-sm text-red-600 dark:text-red-300">
          Erro ao carregar tipos de usuário: {error}
        </div>
      </div>
    );
  }

  // Visualização, ou papel do usuário editado fora do que quem edita pode dar:
  // texto, não select (o backend recusaria a troca de qualquer jeito).
  if (disabled || (mode !== 'create' && valorAtual && !opcaoAtual)) {
    return (
      <div className="flex items-center p-3 border rounded-md bg-muted/30">
        <span className="font-medium text-sm">
          {valorAtual ? rotuloDaRole(valorAtual) : 'Não definido'}
        </span>
      </div>
    );
  }

  if (opcoes.length === 0) {
    return (
      <div className="flex items-center p-3 border border-amber-200 rounded-md bg-amber-50 dark:bg-amber-950 dark:border-amber-800">
        <div className="text-sm text-amber-700 dark:text-amber-300">
          Seu perfil não cadastra usuários.
        </div>
      </div>
    );
  }

  const selectValue = opcaoAtual?.value;

  return (
    <Select
      key={`role-select-${selectValue || 'empty'}`}
      value={selectValue}
      onValueChange={onChange}
      disabled={disabled}
    >
      <SelectTrigger>
        <SelectValue placeholder="Selecione um tipo de usuário" />
      </SelectTrigger>
      <SelectContent>
        {opcoes.map((role) => (
          <SelectItem key={role.value} value={role.value}>
            <span className="font-medium">{role.label}</span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
};

// Componente para seleção de estado com IBGE
const EstadoSelector = ({ value, onChange, disabled, onMultipleChange, formData }: any) => {
  const handleEstadoChange = (estado: { id: string; nome: string; sigla: string }) => {

    // Atualizar estadoId (para o CidadeSelect depender)
    if (onChange) {
      onChange(estado.id);
    }

    // ✅ Atualizar campo de estado (nome) para enviar ao backend
    if (onMultipleChange) {
      onMultipleChange({
        estadoId: estado.id,
        estado: estado.sigla // Backend espera a sigla (ex: "GO", "SP")
      });
    }
  };

  return (
    <EstadoSelect
      value={value}
      displayValue={formData?.estado}
      onEstadoChange={handleEstadoChange}
      disabled={disabled}
      placeholder="Selecione um estado"
    />
  );
};

// Componente para seleção de cidade com IBGE
const CidadeSelector = ({ value, onChange, disabled, estadoId, onMultipleChange, formData }: any) => {
  const handleCidadeChange = (cidade: { id: string; nome: string }) => {

    // Atualizar cidadeId
    if (onChange) {
      onChange(cidade.id);
    }

    // ✅ Atualizar campo de cidade (nome) para enviar ao backend
    if (onMultipleChange) {
      onMultipleChange({
        cidadeId: cidade.id,
        cidade: cidade.nome // Backend espera o nome da cidade
      });
    }
  };

  return (
    <CidadeSelect
      value={value}
      displayValue={formData?.cidade}
      onCidadeChange={handleCidadeChange}
      estadoId={estadoId ? parseInt(estadoId) : null}
      disabled={disabled}
      placeholder="Selecione uma cidade"
    />
  );
};

// Componente para CEP com busca automática
const CEPSelector = ({ value, onChange, disabled, onMultipleChange }: any) => {
  const handleEnderecoChange = (endereco: any) => {
    // Atualizar campo de endereço completo quando CEP for encontrado
    if (onMultipleChange && endereco) {
      // Concatenar endereço e bairro em um único campo
      const enderecoCompleto = [
        endereco.endereco,
        endereco.bairro
      ].filter(Boolean).join(' - ');

      // ✅ Incluir TODOS os dados do endereço + IDs do IBGE
      const dataToSend = {
        cep: endereco.cep || value, // Priorizar o CEP que veio da busca
        endereco: enderecoCompleto || endereco.endereco,
        // ✅ Incluir dados de estado e cidade do ViaCEP + IDs do IBGE
        estado: endereco.estado, // Sigla (ex: "GO")
        estadoId: endereco.estadoId, // ID do IBGE (ex: "52")
        cidade: endereco.cidade, // Nome (ex: "Goiânia")
        cidadeId: endereco.cidadeId, // ID do IBGE (ex: "5208707")
      };

      onMultipleChange(dataToSend);
    }
  };

  return (
    <CEPInput
      value={value}
      onChange={onChange}
      onEnderecoChange={handleEnderecoChange}
      disabled={disabled}
      placeholder="Digite o CEP (ex: 01234-567)"
      autoSearch={true}
    />
  );
};

// Componente para seleção de gerente responsável
const GerenteSelector = ({ value, onChange, disabled }: any) => {
  return (
    <GerenteSelect
      value={value}
      onValueChange={onChange}
      disabled={disabled}
      placeholder="Selecione o gerente responsável"
    />
  );
};

// Componente para seleção de concessionária
const ConcessionariaSelector = ({ value, onChange, disabled }: any) => {
  return (
    <ConcessionariaSelect
      value={value}
      onValueChange={onChange}
      disabled={disabled}
      placeholder="Selecione a concessionária"
    />
  );
};

// Componente para seleção de organização
const OrganizacaoSelector = ({ value, onChange, disabled }: any) => {
  return (
    <OrganizacaoSelect
      value={value}
      onValueChange={onChange}
      disabled={disabled}
      placeholder="Selecione a organização"
    />
  );
};

export const usuariosFormFields: FormField[] = [
  // ✅ INFORMAÇÕES BÁSICAS
  {
    key: 'nome',
    label: 'Nome Completo',
    type: 'text',
    required: true,
    placeholder: 'Ex: João Silva Santos',
    group: 'informacoes_basicas'
  },
  {
    key: 'email',
    label: 'E-mail',
    type: 'email',
    required: true,
    placeholder: 'joao@email.com',
    group: 'informacoes_basicas',
    validation: (value) => {
      if (!value) return null;
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(String(value))) {
        return 'E-mail deve ter um formato válido';
      }
      return null;
    },
  },
  {
    key: 'telefone',
    label: 'Telefone',
    type: 'custom',
    render: ({ value, onChange, disabled }: CampoDocumentoProps) => (
      <TelefoneInput value={value ?? ''} onChange={onChange} disabled={disabled} mostrarErro={false} />
    ),
    group: 'informacoes_basicas',
    validation: (value) => erroTelefone(value as string),
  },
  {
    key: 'cpfCnpj',
    label: 'CPF/CNPJ',
    type: 'custom',
    render: ({ value, onChange, disabled }: CampoDocumentoProps) => (
      <CpfCnpjInput value={value ?? ''} onChange={onChange} disabled={disabled} mostrarErro={false} />
    ),
    group: 'informacoes_basicas',
    validation: (value) => erroCpfCnpj(value as string),
  },
  
  // ✅ LOCALIZAÇÃO
  {
    key: 'cep',
    label: 'CEP',
    type: 'custom',
    required: false,
    render: CEPSelector,
    group: 'localizacao'
  },
  {
    key: 'estadoId',
    label: 'Estado',
    type: 'custom',
    required: false,
    render: EstadoSelector,
    group: 'localizacao'
  },
  {
    key: 'cidadeId',
    label: 'Cidade',
    type: 'custom',
    required: false,
    render: CidadeSelector,
    group: 'localizacao',
    dependencies: ['estadoId']
  },
  {
    key: 'endereco',
    label: 'Endereço Completo',
    type: 'text',
    placeholder: 'Rua das Flores, 123 - Centro - Apto 101',
    group: 'localizacao',
    help: 'Inclua rua, número, bairro e complemento'
  },
  
  // ✅ CONFIGURAÇÕES DO SISTEMA
  {
    key: 'roleNames',
    label: 'Tipo de Usuário',
    type: 'custom',
    required: true,
    render: RoleSelector,
    group: 'configuracoes',
    help: 'O papel define o que o usuário pode fazer; o acesso do operador se define na aba Acesso'
  },
  {
    key: 'status',
    label: 'Status',
    type: 'select',
    required: true,
    defaultValue: 'Ativo',
    options: [
      { value: 'Ativo', label: 'Ativo' },
      { value: 'Inativo', label: 'Inativo' }
    ],
    group: 'configuracoes'
  }
];