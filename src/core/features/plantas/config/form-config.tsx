// src/features/plantas/config/form-config.tsx - ATUALIZADO COM MÁSCARA CNPJ
import React from 'react';
import { FormField, FormFieldProps } from '@/core/types/base';
import { CNPJInput, CNPJUtils } from '@/core/components/ui/cnpj-input'; // ✅ Import do novo componente
import { Factory, Settings, ExternalLink } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { ProprietarioSelector } from '../components/ProprietarioSelector';
import { useEstadosIBGE, useCidadesIBGE, formatarCEP, validarCEP } from '@/core/hooks/useEstadosIBGE';
import { useViaCEP } from '@/core/hooks/useViaCEP';
import { cn } from '@/core/lib/utils';

// ✅ COMPONENTE: CNPJ com máscara personalizada
const CNPJFieldComponent = ({ value, onChange, disabled, hasError }: FormFieldProps) => {
  const [displayValue, setDisplayValue] = React.useState(() => {
    // Inicializar com valor formatado se existir
    return value ? CNPJUtils.mask(value.toString()) : '';
  });

  const handleCNPJChange = (rawValue: string) => {
    // Atualizar valor interno (sem máscara) para o formulário
    onChange(rawValue);
    
    // Atualizar valor de display (com máscara)
    setDisplayValue(CNPJUtils.mask(rawValue));
  };

  // Atualizar display value quando value prop mudar externamente
  React.useEffect(() => {
    if (value && value.toString() !== CNPJUtils.unmask(displayValue)) {
      setDisplayValue(CNPJUtils.mask(value.toString()));
    }
  }, [value, displayValue]);

  return (
    <div className="space-y-2">
      <CNPJInput
        value={CNPJUtils.unmask(displayValue)}
        onChange={handleCNPJChange}
        disabled={disabled}
        className={hasError ? 'border-destructive' : ''}
      />

      {/* Dica sobre validação: embaixo do campo, sem faixa colorida. */}
      {displayValue.length > 0 && !CNPJUtils.isValidCNPJ(displayValue) && (
        <p className="text-xs nx-tom-aviso nx-tom-texto">
          Confira o CNPJ: os dígitos verificadores não batem.
        </p>
      )}
    </div>
  );
};

// ✅ COMPONENTE COMPLETO: UF, Cidade e CEP com busca automática
const EnderecoCompleto = ({ onChange, disabled, entity, value }: FormFieldProps & { entity?: any }) => {
  const [selectedUF, setSelectedUF] = React.useState<string>('');
  const [selectedCidade, setSelectedCidade] = React.useState<string>('');
  const [cep, setCep] = React.useState<string>('');
  const [logradouro, setLogradouro] = React.useState<string>('');
  const [bairro, setBairro] = React.useState<string>('');
  const [lastCEP, setLastCEP] = React.useState('');
  const [initialized, setInitialized] = React.useState(false);
  const [isLoadingInitialData, setIsLoadingInitialData] = React.useState(false);
  const pendingCidadeRef = React.useRef<string | null>(null);

  const { estados, loading: loadingEstados } = useEstadosIBGE();
  const estadoSelecionado = estados.find(e => e.sigla === selectedUF);
  const { cidades, loading: loadingCidades } = useCidadesIBGE(estadoSelecionado?.id || null);
  const { buscarCEP, loading: loadingCEP, error: errorCEP } = useViaCEP();

  // Carregar valores quando value ou entity mudar
  React.useEffect(() => {
    if (!initialized) {
      const endereco = value || entity?.endereco;
      setIsLoadingInitialData(true);

      // Se há endereço, carregar os valores
      if (endereco && typeof endereco === 'object') {
        setSelectedUF(endereco.uf || '');
        setSelectedCidade(endereco.cidade || '');
        pendingCidadeRef.current = endereco.cidade || null;
        setCep(endereco.cep || '');
        setLastCEP(endereco.cep || ''); // Marcar CEP inicial para evitar auto-busca
        setLogradouro(endereco.logradouro || '');
        setBairro(endereco.bairro || '');
      } else {
        // Se não há endereço, inicializar com valores vazios
        setSelectedUF('');
        setSelectedCidade('');
        setCep('');
        setLastCEP('');
        setLogradouro('');
        setBairro('');
      }

      setInitialized(true);
      // Dar tempo para os estados serem definidos antes de permitir auto-busca
      setTimeout(() => setIsLoadingInitialData(false), 100);
    }
  }, [value, entity?.endereco, initialized]);

  // Reconciliar cidade pendente após lista de cidades carregar
  React.useEffect(() => {
    if (pendingCidadeRef.current && cidades.length > 0 && !loadingCidades) {
      const cidadeDesejada = pendingCidadeRef.current;
      const cidadeEncontrada = cidades.find(
        c => c.nome.toLowerCase() === cidadeDesejada.toLowerCase()
      );
      if (cidadeEncontrada) {
        setSelectedCidade(cidadeEncontrada.nome);
      }
      pendingCidadeRef.current = null;
    }
  }, [cidades, loadingCidades]);

  const onChangeRef = React.useRef(onChange);
  onChangeRef.current = onChange;

  // Sempre que os campos mudarem, atualizar o objeto de endereço
  React.useEffect(() => {
    if (initialized) {
      const enderecoAtualizado = {
        uf: selectedUF || '',
        cidade: selectedCidade || '',
        cep: cep || '',
        logradouro: logradouro || '',
        bairro: bairro || ''
      };
      onChangeRef.current(enderecoAtualizado);
    }
  }, [selectedUF, selectedCidade, cep, logradouro, bairro, initialized]);

  const handleUFChange = (newUF: string) => {
    setSelectedUF(newUF);
    setSelectedCidade('');
  };

  const handleCEPChange = (novoCEP: string) => {
    const cepFormatado = formatarCEP(novoCEP);
    setCep(cepFormatado);
  };

  const handleBuscarCEP = async () => {
    if (!validarCEP(cep)) {
      return;
    }

    const endereco = await buscarCEP(cep);
    if (endereco) {
      setLogradouro(endereco.logradouro);
      setBairro(endereco.bairro);
      setSelectedUF(endereco.uf);
      // Cidade será reconciliada após cidades do novo UF carregarem
      pendingCidadeRef.current = endereco.localidade;
      setSelectedCidade(endereco.localidade);
    }
  };

  React.useEffect(() => {
    // Só busca CEP automaticamente se:
    // 1. O componente já estiver inicializado
    // 2. NÃO estiver carregando dados iniciais
    // 3. CEP for válido e diferente do último
    if (initialized && !isLoadingInitialData && validarCEP(cep) && cep.length === 9 && cep !== lastCEP) {
      setLastCEP(cep);
      handleBuscarCEP();
    }
  }, [cep, lastCEP, initialized, isLoadingInitialData]);

  return (
    <div className="flex flex-wrap gap-x-2 gap-y-4">
      {/* Campo CEP com busca automática - FULL WIDTH */}
      <div className="w-full space-y-2">
        <label className="text-sm font-medium">CEP</label>
        <div className="flex gap-2">
          <input
            type="text"
            placeholder="00000-000"
            value={cep}
            onChange={(e) => handleCEPChange(e.target.value)}
            disabled={disabled}
            maxLength={9}
            className={cn('input-minimal', errorCEP && 'border-destructive')}
          />
          <button
            type="button"
            onClick={handleBuscarCEP}
            disabled={disabled || !validarCEP(cep) || loadingCEP}
            className="btn-minimal-outline shrink-0"
          >
            {loadingCEP ? (
              <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-current" />
            ) : (
              <Settings className="h-4 w-4" />
            )}
            {loadingCEP ? 'Buscando...' : 'Buscar'}
          </button>
        </div>

        {errorCEP && (
          <p className="text-xs text-destructive">{errorCEP}</p>
        )}
      </div>

      {/* Logradouro - 50% */}
      <div className="basis-full sm:basis-[calc(50%-4px)] flex-shrink-0 flex-grow-0 space-y-2">
        <label className="text-sm font-medium">Logradouro</label>
        <input
          type="text"
          placeholder="Ex: Av. Industrial, 1000"
          value={logradouro}
          onChange={(e) => setLogradouro(e.target.value)}
          disabled={disabled}
          className="input-minimal"
        />
      </div>

      {/* Bairro - 50% */}
      <div className="basis-full sm:basis-[calc(50%-4px)] flex-shrink-0 flex-grow-0 space-y-2">
        <label className="text-sm font-medium">Bairro</label>
        <input
          type="text"
          placeholder="Ex: Distrito Industrial"
          value={bairro}
          onChange={(e) => setBairro(e.target.value)}
          disabled={disabled}
          className="input-minimal"
        />
      </div>

      {/* UF - 50% */}
      <div className="basis-full sm:basis-[calc(50%-4px)] flex-shrink-0 flex-grow-0 space-y-2">
        <label className="text-sm font-medium">UF</label>
        <select
          value={selectedUF}
          onChange={(e) => handleUFChange(e.target.value)}
          disabled={disabled || loadingEstados}
          className="select-minimal"
        >
          <option value="">
            {loadingEstados ? "Carregando estados..." : "Selecione um estado"}
          </option>
          {estados.map((estado) => (
            <option key={estado.id} value={estado.sigla}>
              {estado.sigla} - {estado.nome}
            </option>
          ))}
        </select>
      </div>

      {/* Cidade - 50% */}
      <div className="basis-full sm:basis-[calc(50%-4px)] flex-shrink-0 flex-grow-0 space-y-2">
        <label className="text-sm font-medium">Cidade</label>
        <select
          value={selectedCidade}
          onChange={(e) => setSelectedCidade(e.target.value)}
          disabled={disabled || loadingCidades || !selectedUF}
          className="select-minimal"
        >
          <option value="">
            {!selectedUF
              ? "Selecione um estado primeiro"
              : loadingCidades
              ? "Carregando cidades..."
              : "Selecione uma cidade"
            }
          </option>
          {cidades.map((cidade) => (
            <option key={cidade.id} value={cidade.nome}>
              {cidade.nome}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
};

// ✅ COMPONENTE ATUALIZADO: Gestão de Equipamentos com navegação inteligente (SEM MUDANÇAS)
const GestaoEquipamentosButton = ({ entity, mode }: { entity?: any; mode?: 'create' | 'edit' | 'view' }) => {
  const navigate = useNavigate();

  const handleOpenEquipamentos = () => {
    if (entity && entity.id && (mode === 'view' || mode === 'edit')) {
      const plantaId = entity.id;
      const plantaNome = encodeURIComponent(entity.nome || `Planta ${plantaId}`);
      
      navigate(`/equipamentos?plantaId=${plantaId}&plantaNome=${plantaNome}`);
    } else {
      navigate('/equipamentos');
    }
  };

  const isPlantaExistente = entity && entity.id && (mode === 'view' || mode === 'edit');
  
  return (
    <div className="rounded-md border bg-muted/30 p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1">
          <h4 className="flex items-center gap-2 text-sm font-medium text-foreground">
            <Settings className="h-4 w-4 text-muted-foreground" />
            Equipamentos
          </h4>

          {isPlantaExistente ? (
            <div className="mt-2 space-y-1">
              <p className="text-sm text-muted-foreground">Equipamentos cadastrados nesta planta:</p>
              <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                <Factory className="h-3 w-3 shrink-0" />
                <span className="truncate">{entity.nome}</span>
              </div>
            </div>
          ) : (
            <p className="mt-1 text-sm text-muted-foreground">
              {mode === 'create'
                ? 'Salve a planta primeiro para cadastrar os equipamentos dela.'
                : 'Abra a lista completa de equipamentos.'}
            </p>
          )}
        </div>

        <button
          type="button"
          className="btn-minimal-outline shrink-0"
          onClick={handleOpenEquipamentos}
          disabled={mode === 'create' && !entity?.id}
        >
          {isPlantaExistente ? (
            <>
              <ExternalLink className="h-4 w-4 mr-2" />
              Ver equipamentos
            </>
          ) : (
            <>
              <Settings className="h-4 w-4 mr-2" />
              Ir para equipamentos
            </>
          )}
        </button>
      </div>
    </div>
  );
};

export const plantasFormFields: FormField[] = [
  // Informações Básicas
  {
    key: 'nome',
    label: 'Nome da planta',
    type: 'text',
    required: true,
    placeholder: 'Ex: Planta Industrial São Paulo',
  },
  {
    key: 'numeroUc',
    label: 'Número da unidade consumidora',
    type: 'text',
    required: false,
    placeholder: 'Ex: 123456789',
  },
  // ✅ ATUALIZADO: Campo CNPJ com máscara automática
  {
    key: 'cnpj',
    label: 'CNPJ / CPF',
    type: 'custom',
    // Opcional desde nov/2026 (muitas plantas sao cadastradas sem o CNPJ);
    // quando preenchido, o numero ainda e conferido
    required: false,
    render: CNPJFieldComponent,
    validation: (value) => {
      if (!value || CNPJUtils.unmask(value.toString()) === '') return null;

      const cleanValue = CNPJUtils.unmask(value.toString());

      if (cleanValue.length !== 11 && cleanValue.length !== 14) {
        return 'Informe um CPF (11 dígitos) ou CNPJ (14 dígitos)';
      }

      if (!CNPJUtils.isValidCNPJ(value.toString())) {
        return cleanValue.length === 11
          ? 'CPF inválido. Verifique os dígitos verificadores.'
          : 'CNPJ inválido. Verifique os dígitos verificadores.';
      }

      return null;
    },
  },
  // Campo customizado para seleção de proprietário
  {
    key: 'proprietarioId',
    label: 'Proprietário',
    type: 'custom',
    required: false,
    render: ({ value, onChange, disabled, mode }) => (
      <ProprietarioSelector
        value={value as string | null}
        onChange={onChange}
        disabled={disabled}
      />
    ),
  },
  {
    key: 'horarioFuncionamento',
    label: 'Horário de funcionamento',
    type: 'text',
    required: false,
    placeholder: 'Ex: 08:00 às 18:00 (opcional)',
  },

  // Localização
  {
    key: 'localizacao',
    label: 'Localização',
    type: 'text',
    required: false,
    placeholder: 'Ex: Zona Sul - Galpão 1',
  },

  // Endereço
  {
    key: 'endereco',
    label: 'Endereço',
    type: 'custom',
    // Nenhum campo do endereco e obrigatorio desde nov/2026; o que vier
    // preenchido ainda tem o formato conferido (a API confere o mesmo)
    required: false,
    colSpan: 2,
    render: EnderecoCompleto,
    validation: (value) => {
      if (!value || typeof value !== 'object') return null;

      const logradouro = (value.logradouro ?? '').trim();
      const uf = (value.uf ?? '').trim();
      const cep = (value.cep ?? '').trim();

      if (logradouro && logradouro.length < 5) {
        return 'Logradouro deve ter pelo menos 5 caracteres';
      }

      if (uf && uf.length !== 2) {
        return 'UF deve ter exatamente 2 caracteres';
      }

      if (cep && !cep.match(/^\d{5}-\d{3}$/)) {
        return 'CEP deve estar no formato XXXXX-XXX';
      }

      return null;
    },
  },

  // Gestão de Equipamentos
  {
    key: 'gestaoEquipamentos',
    label: 'Equipamentos',
    type: 'custom',
    required: false,
    render: ({ entity, mode }) => (
      <GestaoEquipamentosButton entity={entity} mode={mode as 'view' | 'create' | 'edit'} />
    ),
  }
];