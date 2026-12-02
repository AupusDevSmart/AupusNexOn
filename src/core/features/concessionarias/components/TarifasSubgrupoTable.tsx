// src/features/concessionarias/components/TarifasSubgrupoTable.tsx
import { useState } from 'react';
import { Input } from '@/core/components/ui/input';
import { Label } from '@/core/components/ui/label';
import { Button } from '@/core/components/ui/button';
import { Card } from '@/core/components/ui/card';
import { X, Check } from 'lucide-react';
import { SubgrupoInfo } from '../types';

interface TarifasSubgrupoTableProps {
  subgrupo: SubgrupoInfo;
  valores: Record<string, number | undefined>;
  onChange: (valores: Record<string, number | undefined>) => void;
  disabled?: boolean;
}

export function TarifasSubgrupoTable({
  subgrupo,
  valores,
  onChange,
  disabled = false
}: TarifasSubgrupoTableProps) {
  const [tempValores, setTempValores] = useState<Record<string, string>>(
    Object.fromEntries(
      subgrupo.campos.map(campo => [
        campo.key,
        valores[campo.key]?.toString() || ''
      ])
    )
  );

  const handleInputChange = (key: string, value: string) => {
    // Permitir apenas números e ponto decimal
    const sanitized = value.replace(/[^0-9.]/g, '');

    // Garantir apenas um ponto decimal
    const parts = sanitized.split('.');
    const formattedValue = parts.length > 2
      ? `${parts[0]}.${parts.slice(1).join('')}`
      : sanitized;

    setTempValores(prev => ({
      ...prev,
      [key]: formattedValue
    }));
  };

  const handleBlur = (key: string) => {
    const value = tempValores[key];
    const numericValue = value ? parseFloat(value) : undefined;

    onChange({
      ...valores,
      [key]: numericValue
    });
  };

  const handleClear = () => {
    const emptyValues = Object.fromEntries(
      subgrupo.campos.map(campo => [campo.key, ''])
    );
    setTempValores(emptyValues);
    onChange(
      Object.fromEntries(
        subgrupo.campos.map(campo => [campo.key, undefined])
      )
    );
  };

  const hasAnyValue = Object.values(tempValores).some(v => v !== '');

  return (
    <Card className="p-4">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="font-semibold text-foreground flex items-center gap-2">
            {subgrupo.label}
            <span className="text-xs font-normal text-muted-foreground">
              (Grupo {subgrupo.grupo})
            </span>
          </h3>
          <p className="text-xs text-muted-foreground mt-1">
            Preencha os valores das tarifas em R$/kWh
          </p>
        </div>
        {hasAnyValue && !disabled && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleClear}
            className="text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4 mr-1" />
            Limpar
          </Button>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {subgrupo.campos.map((campo) => (
          <div key={campo.key} className="space-y-2">
            <Label htmlFor={`${subgrupo.id}_${campo.key}`} className="text-sm font-medium">
              {campo.label}
            </Label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground text-sm">
                R$
              </span>
              <Input
                id={`${subgrupo.id}_${campo.key}`}
                type="text"
                value={tempValores[campo.key] || ''}
                onChange={(e) => handleInputChange(campo.key, e.target.value)}
                onBlur={() => handleBlur(campo.key)}
                placeholder={campo.placeholder}
                disabled={disabled}
                className="pl-10 font-mono text-sm"
              />
              {tempValores[campo.key] && !disabled && (
                <Check className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 nx-tom-sucesso nx-tom-texto" />
              )}
            </div>
          </div>
        ))}
      </div>

      {subgrupo.id !== 'B' && (
        <div className="mt-4">
          <div className="text-xs text-muted-foreground">
            <p className="mb-1">Legendas:</p>
            <p className="space-y-0.5">
              TUSD: Tarifa de Uso do Sistema de Distribuição •
              TE: Tarifa de Energia •
              D: Demanda • P: Ponta • FP: Fora Ponta
            </p>
          </div>
        </div>
      )}
    </Card>
  );
}
