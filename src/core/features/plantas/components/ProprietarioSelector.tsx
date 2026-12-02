// src/features/plantas/components/ProprietarioSelector.tsx - ATUALIZADO COM COMBOBOX
import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Aviso } from '@/core/components/common/padrao';
import { Button } from '@/core/components/ui/button';
import { Combobox, ComboboxOption } from '@/core/components/ui/combobox';
import { useProprietariosForPlantas, useHttpClient } from '@/core/context/hooks';
import { ProprietarioBasico } from '@/core/types/contracts';

interface ProprietarioSelectorProps {
  value: string | null;
  onChange: (value: string | null) => void;
  disabled?: boolean;
}

export function ProprietarioSelector({ value, onChange, disabled }: ProprietarioSelectorProps) {
  const { proprietarios: hookProprietarios, loading: hookLoading, error: hookError } = useProprietariosForPlantas();
  const httpClient = useHttpClient();
  const [proprietarios, setProprietarios] = useState<ProprietarioBasico[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [currentProprietario, setCurrentProprietario] = useState<ProprietarioBasico | null>(null);

  // Sync from hook
  useEffect(() => {
    if (!hookLoading) {
      const data = hookProprietarios || [];
      setProprietarios(data);
      setLoading(false);
      setError(hookError);

      // Se há um value, buscar o proprietário atual (pode não estar na lista inicial)
      if (value) {
        const proprietarioNaLista = data.find((p: any) => p.id === value);
        if (proprietarioNaLista) {
          setCurrentProprietario(proprietarioNaLista as ProprietarioBasico);
        } else {
          // Se o proprietário atual não está na lista, buscar seus dados
          httpClient.get('/plantas', {
            params: { proprietarioId: value, page: 1, limit: 1 }
          }).then((response) => {
            const plantaData = response.data;
            if (plantaData.data?.[0]?.proprietario) {
              const prop = plantaData.data[0].proprietario;
              setCurrentProprietario({
                id: prop.id,
                nome: prop.nome,
                cpf_cnpj: prop.cpfCnpj || ''
              } as ProprietarioBasico);

              // Adicionar à lista se não estiver presente
              const proprietarioJaExiste = data.some((p: any) => p.id === prop.id);
              if (!proprietarioJaExiste) {
                setProprietarios(prev => [
                  {
                    id: prop.id,
                    nome: prop.nome,
                    cpf_cnpj: prop.cpfCnpj || ''
                  } as ProprietarioBasico,
                  ...prev
                ]);
              }
            }
          }).catch((err) => {
          });
        }
      }
    } else {
      setLoading(true);
    }
  }, [hookProprietarios, hookLoading, hookError, value]);

  // ✅ Converter proprietários para opções do combobox
  const comboboxOptions: ComboboxOption[] = React.useMemo(() => {
    return proprietarios.map(p => ({
      value: p.id,
      label: `${p.nome} - ${p.cpf_cnpj}`
    }));
  }, [proprietarios]);

  // ✅ Handler para mudança de seleção
  const handleChange = (selectedValue: string) => {
    onChange(selectedValue === '' ? null : selectedValue);
  };

  // ✅ Handler para recarregar proprietários
  const handleReload = () => {
    setProprietarios([]);
    setCurrentProprietario(null);
    setLoading(true);
    setError(null);

    // Re-executar o useEffect forçando uma re-renderização
    window.location.reload();
  };

  if (loading) {
    return (
      <div className="space-y-2">
        <div className="flex items-center gap-2 p-3 border border-input rounded-md bg-background">
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
          <span className="text-sm text-muted-foreground">
            Carregando proprietários...
          </span>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-2">
        <Aviso
          tom="perigo"
          titulo="Não foi possível carregar os proprietários"
          acao={
            <Button type="button" variant="outline" size="sm" onClick={handleReload}>
              Tentar de novo
            </Button>
          }
        >
          {error}
        </Aviso>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <Combobox
        options={comboboxOptions}
        value={value || ''}
        onValueChange={handleChange}
        placeholder="Selecione um proprietário"
        searchPlaceholder="Buscar por nome ou CPF/CNPJ..."
        emptyText="Nenhum proprietário encontrado"
        disabled={disabled || proprietarios.length === 0}
      />

      {/* ✅ Aviso se não houver proprietários */}
      {proprietarios.length === 0 && !loading && !error && (
        <Aviso tom="aviso" titulo="Nenhum proprietário cadastrado">
          Cadastre o proprietário em Usuários e permissões antes de criar a planta.
        </Aviso>
      )}
    </div>
  );
}
