// src/components/common/base-modal/BaseForm.tsx - VERSÃO CORRIGIDA
import React, { useCallback, useRef, useEffect } from 'react';
import { Input } from '@/core/components/ui/input';
import { Label } from '@/core/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/core/components/ui/select';
import { Textarea } from '@/core/components/ui/textarea';
import { Checkbox } from '@/core/components/ui/checkbox';
import { Separator } from '@/core/components/ui/separator';
import { DateTimePicker } from '@/core/components/ui/datetime-picker';
import { Combobox } from '@/core/components/ui/combobox';
import { cn } from '@/core/lib/utils';
import { FormField, ModalMode, BaseEntity, ModalEntity } from '@/core/types/base';
import { parse, format, isValid } from 'date-fns';

interface FormFieldProps {
  value: any;
  onChange: (value: any) => void;
  onMultipleChange?: (updates: Record<string, unknown>) => void;
  disabled: boolean;
  error?: string;
  mode?: ModalMode;
  entity?: ModalEntity<BaseEntity>;
  [key: string]: any;
}

interface BaseFormProps {
  fields: FormField[];
  data: Record<string, unknown>;
  errors: Record<string, string>;
  disabled: boolean;
  onChange: (data: Record<string, unknown>) => void;
  mode?: ModalMode;
  entity?: ModalEntity<BaseEntity>;
  groups?: {
    key: string;
    title: string;
    fields?: string[];
    conditional?: any;
    /** Colunas da grade do grupo. Duas por padrao; tres para linhas de campos curtos. */
    columns?: 2 | 3;
  }[];
}

export function BaseForm({
  fields,
  data,
  errors,
  disabled,
  onChange,
  mode,
  entity,
  groups
}: BaseFormProps) {
  // ✅ CORREÇÃO: Ref para sempre ter o estado mais atual
  const latestDataRef = useRef(data);
  
  // Sempre atualizar o ref quando data muda
  useEffect(() => {
    latestDataRef.current = data;
  }, [data]);

  // ✅ handleOrigemChange corrigido - atualiza ref imediatamente
  const handleOrigemChange = useCallback((newValue: any) => {
    // console.log('🔄 BaseForm: handleOrigemChange chamado:', newValue);
    // console.log('🔍 BaseForm: Data atual:', latestDataRef.current);
    
    const newData: Record<string, unknown> = {
      ...latestDataRef.current, // ✅ Usa ref que sempre tem estado atual
      origem: { ...newValue } // Clone profundo para evitar mutação
    };
    
    // ✅ CORREÇÃO CRÍTICA: Atualizar ref IMEDIATAMENTE antes de chamar onChange
    latestDataRef.current = newData;
    
    // console.log('📤 BaseForm: Enviando newData para onChange (origem):', newData);
    // console.log('🔍 BaseForm: Ref atualizada imediatamente com:', newData.origem);
    onChange(newData);
  }, [onChange]); // ✅ Só onChange como dependência

  // ✅ handleLocalAtivoChange corrigido - agora usa ref sempre atualizada
  const handleLocalAtivoChange = useCallback((local: string, ativo: string) => {
    // console.log('🏠 BaseForm: Recebeu local/ativo:', { local, ativo });
    // console.log('🔍 BaseForm: Data mais atual (ref):', latestDataRef.current);
    // console.log('🔍 BaseForm: Origem no ref:', latestDataRef.current?.origem);
    
    const newData = {
      ...latestDataRef.current, // ✅ Agora sempre tem a origem atualizada
      local,
      ativo
    };
    
    // console.log('📤 BaseForm: Enviando newData para onChange (local/ativo):', newData);
    // console.log('🔍 BaseForm: Origem preservada:', newData.origem);
    onChange(newData);
  }, [onChange]); // ✅ Só onChange como dependência

  const handleFieldChange = (key: string, value: unknown) => {
    // Mescla sobre o latestDataRef, e nao sobre o `data` do closure.
    //
    // Um campo pode disparar onChange ainda no MOUNT — efeito de filho roda
    // antes do efeito do pai que semeia o formData. Mesclando sobre o `data`
    // capturado (nesse instante ainda {}), a escrita APAGAVA a semeadura que
    // vinha logo depois, e o formulario ficava com aquele unico campo.
    //
    // Era o caso do ProprietarioSelector, que sincroniza o dono derivado da
    // planta: o sheet da instalacao abria mostrando so o proprietario.
    const atual = latestDataRef.current ?? data;
    let newData: Record<string, unknown>;

    if (key.includes('.')) {
      const [parent, child] = key.split('.');
      newData = {
        ...atual,
        [parent]: {
          ...(atual[parent] as Record<string, unknown>),
          [child]: value
        }
      };
    } else {
      newData = {
        ...atual,
        [key]: value
      };
    }

    // Atualiza o ref na hora: duas escritas no mesmo tick precisam se somar.
    latestDataRef.current = newData;
    onChange(newData);
  };

  const handleMultipleFieldsChange = (updates: Record<string, unknown>) => {
    const preservedFields = ['status', 'criticidade', 'categoria', 'tipo_manutencao'];
    const preserved: Record<string, unknown> = {};

    // Apenas preservar campos que NÃO estão sendo atualizados explicitamente
    preservedFields.forEach(field => {
      if (!(field in updates) && data[field] !== undefined && data[field] !== null && data[field] !== '') {
        preserved[field] = data[field];
      }
    });

    const newData = {
      ...data,
      ...updates,
      ...preserved
    };

    onChange(newData);
  };

  const getValue = (key: string, field?: FormField): unknown => {
    let value: unknown;

    if (key.includes('.')) {
      const [parent, child] = key.split('.');
      value = (data[parent] as Record<string, unknown>)?.[child];
    } else {
      value = data[key];
    }

    if ((value === undefined || value === null) && field?.defaultValue !== undefined) {
      return field.defaultValue;
    }

    // For text inputs, return empty string; for selects/other types, return actual value or undefined
    if (field?.type === 'text' || field?.type === 'email' || field?.type === 'number' || field?.type === 'password' || field?.type === 'textarea') {
      return value !== undefined && value !== null ? value : '';
    }

    return value !== undefined && value !== null ? value : undefined;
  };

  const visibleFields = fields.filter((field) => {
    // ✅ CORREÇÃO: Acumular todas as condições em vez de retornar imediatamente
    let shouldShow = true;

    // Check conditionalRender (new property for dynamic visibility)
    if ((field as any).conditionalRender) {
      try {
        shouldShow = shouldShow && (field as any).conditionalRender(data);
      } catch (error) {
        return false;
      }
    }

    // Check showOnlyOnMode
    if ((field as any).showOnlyOnMode && mode) {
      const showOnlyOnMode = Array.isArray((field as any).showOnlyOnMode)
        ? (field as any).showOnlyOnMode
        : [(field as any).showOnlyOnMode];
      shouldShow = shouldShow && showOnlyOnMode.includes(mode);
    }

    // Check hideOnMode
    if ((field as any).hideOnMode && mode) {
      const hideOnMode = Array.isArray((field as any).hideOnMode)
        ? (field as any).hideOnMode
        : [(field as any).hideOnMode];
      shouldShow = shouldShow && !hideOnMode.includes(mode);
    }

    // Check showOnlyWhen
    if ((field as any).showOnlyWhen) {
      const condition = (field as any).showOnlyWhen;
      const dependentFieldValue = data[condition.field];
      const conditionMet = dependentFieldValue === condition.value;

      shouldShow = shouldShow && conditionMet;
    }

    // Check condition function
    if ((field as any).condition) {
      const conditionFn = (field as any).condition;
      try {
        shouldShow = shouldShow && conditionFn(entity, data);
      } catch (error) {
        // console.warn('Erro ao avaliar condição do campo:', field.key, error);
        shouldShow = shouldShow && true;
      }
    }

    return shouldShow;
  });

  const shouldShowGroup = (group: any): boolean => {
    if (!group.conditional) return true;

    const { field, value } = group.conditional;

    if (field === 'mode') {
      return mode === value;
    }

    // Se value é uma função, executá-la com a entity
    if (typeof value === 'function') {
      try {
        return value(entity);
      } catch (error) {
        return false;
      }
    }

    const currentValue = getValue(field);
    return currentValue === value;
  };

  const groupedFields = (() => {
    if (groups && groups.length > 0) {
      const result: Record<string, FormField[]> = {};

      groups.forEach(group => {
        if (!shouldShowGroup(group)) {
          // console.log(`🚫 Grupo '${group.key}' oculto pela condição:`, group.conditional);
          return;
        }

        // console.log(`✅ Grupo '${group.key}' visível`);
        result[group.key] = [];
        
        if (group.fields) {
          group.fields.forEach(fieldKey => {
            const field = visibleFields.find(f => f.key === fieldKey);
            if (field) {
              result[group.key].push(field);
            }
          });
        }
      });

      return result;
    } else {
      const grouped = visibleFields.reduce((acc, field) => {
        const group = field.group || 'main';
        if (!acc[group]) acc[group] = [];
        acc[group].push(field);
        return acc;
      }, {} as Record<string, FormField[]>);

      return grouped;
    }
  })();

  const renderField = (field: FormField) => {
    const value = getValue(field.key, field);
    const error = errors[field.key];

    let fieldDisabled = disabled || field.disabled;
    if ((field as any).computeDisabled) {
      fieldDisabled = fieldDisabled || (field as any).computeDisabled(entity, data);
    }

    const fieldProps: FormFieldProps = {
      value,
      onChange: (newValue) => handleFieldChange(field.key, newValue),
      onMultipleChange: handleMultipleFieldsChange,
      disabled: fieldDisabled,
      error,
      mode,
      entity,
      field, // Expose field definition to custom renders (options, etc.)
      formData: data, // Add formData for conditional logic
      geral: getValue('geral'),
      recorrente: getValue('recorrente'),
      ...((field as any).dependencies && {
        ...(field as any).dependencies.reduce((acc: Record<string, unknown>, dep: string) => {
          acc[dep] = getValue(dep);
          return acc;
        }, {} as Record<string, unknown>)
      })
    };

    if (field.render) {
      try {
        return React.createElement(field.render as any, fieldProps);
      } catch (error) {
        // console.error(`❌ Erro ao renderizar campo customizado ${field.key}:`, error);
        return (
          <div className="p-2 border border-dashed rounded-md text-sm nx-tom-perigo nx-tom-fundo">
            Erro ao renderizar "{field.label}": {(error as Error).message}
          </div>
        );
      }
    }

    switch (field.type) {
      case 'text':
      case 'email':
        return (
          <Input
            type={field.type === 'email' ? 'email' : 'text'}
            value={value as string}
            onChange={(e) => handleFieldChange(field.key, e.target.value)}
            disabled={fieldDisabled}
            placeholder={field.placeholder}
            className={cn('input-minimal', error ? 'border-destructive' : '')}
          />
        );
      
      case 'number':
        return (
          <Input
            type="number"
            value={value as string}
            onChange={(e) => handleFieldChange(field.key, e.target.value)}
            disabled={fieldDisabled}
            placeholder={field.placeholder}
            className={cn('input-minimal', error ? 'border-destructive' : '')}
            min={field.min}
            max={field.max}
          />
        );
      
      case 'password':
        return (
          <Input
            type="password"
            value={value as string}
            onChange={(e) => handleFieldChange(field.key, e.target.value)}
            disabled={fieldDisabled}
            placeholder={field.placeholder}
            className={cn('input-minimal', error ? 'border-destructive' : '')}
          />
        );
      
      case 'textarea':
        return (
          <Textarea
            value={value as string}
            onChange={(e) => handleFieldChange(field.key, e.target.value)}
            disabled={fieldDisabled}
            placeholder={field.placeholder}
            className={error ? 'border-destructive' : ''}
            rows={3}
          />
        );
      
      case 'select':
        // Get options dynamically if getOptions is defined, otherwise use static options
        const selectOptions = (field as any).getOptions
          ? (field as any).getOptions(data)
          : field.options || [];

        // Ensure value is always defined (undefined or string) to keep Select controlled
        // Convert empty strings to undefined to prevent controlled/uncontrolled warnings
        const selectValue = value !== undefined && value !== null && value !== '' && String(value).trim() !== ''
          ? String(value)
          : undefined;

        return (
          <Select
            key={`${field.key}-${entity?.id || 'new'}-${selectValue || 'empty'}`}
            value={selectValue}
            onValueChange={(newValue) => {
              handleFieldChange(field.key, newValue);
            }}
            disabled={fieldDisabled}
          >
            <SelectTrigger className={cn('select-minimal', error ? 'border-destructive' : '')}>
              <SelectValue placeholder={field.placeholder || `Selecione ${field.label}`} />
            </SelectTrigger>
            <SelectContent>
              {selectOptions.map((option: any) => (
                <SelectItem key={String(option.value)} value={String(option.value)}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        );

      case 'combobox':
        // Get options dynamically if getOptions is defined, otherwise use static options
        const comboboxOptions = (field as any).getOptions
          ? (field as any).getOptions(data)
          : field.options || [];

        // Ensure value is string or undefined
        const comboboxValue = value !== undefined && value !== null && value !== '' && String(value).trim() !== ''
          ? String(value)
          : undefined;

        return (
          <Combobox
            options={comboboxOptions}
            value={comboboxValue}
            onValueChange={(newValue) => {
              handleFieldChange(field.key, newValue || undefined);
            }}
            placeholder={field.placeholder || `Selecione ${field.label}`}
            searchPlaceholder={(field as any).searchPlaceholder || `Buscar ${field.label?.toLowerCase()}...`}
            emptyText={(field as any).emptyText || "Nenhum resultado encontrado"}
            disabled={fieldDisabled}
            className={cn(error ? 'border-destructive' : '')}
          />
        );

      case 'checkbox':
        return (
          <div className="flex items-center space-x-2">
            <Checkbox
              id={field.key}
              checked={value as boolean}
              onCheckedChange={(checked) => handleFieldChange(field.key, checked)}
              disabled={fieldDisabled}
              className={error ? 'border-destructive' : ''}
            />
            <Label htmlFor={field.key} className="text-sm font-normal">
              {field.placeholder || field.label}
            </Label>
          </div>
        );

      case 'date':
        return (
          <input
            type="date"
            id={field.key}
            value={String(value || '')}
            onChange={(e) => handleFieldChange(field.key, e.target.value)}
            disabled={fieldDisabled}
            className={cn(
              'input-minimal',
              error && 'border-destructive'
            )}
            required={field.required}
          />
        );

      case 'time':
        return (
          <input
            type="time"
            id={field.key}
            value={String(value || '')}
            onChange={(e) => handleFieldChange(field.key, e.target.value)}
            disabled={fieldDisabled}
            className={cn(
              "w-full px-3 py-2 border rounded-md transition-colors",
              "bg-background text-foreground",
              "border-input hover:border-ring",
              "focus:outline-none focus:ring-2 focus:ring-ring focus:border-transparent",
              "disabled:opacity-50 disabled:cursor-not-allowed",
              error && "border-destructive focus:ring-destructive"
            )}
            required={field.required}
            placeholder={field.placeholder}
          />
        );

      case 'datetime-local':
        return (
          <DateTimePicker
            date={
              value
                ? (() => {
                    try {
                      const dateStr = String(value);
                      const parsedDate = parse(dateStr, "yyyy-MM-dd'T'HH:mm", new Date());
                      return isValid(parsedDate) ? parsedDate : undefined;
                    } catch {
                      return undefined;
                    }
                  })()
                : undefined
            }
            setDate={(date) =>
              handleFieldChange(field.key, date ? format(date, "yyyy-MM-dd'T'HH:mm") : "")
            }
            placeholder={field.placeholder || "Selecione data e hora"}
            className={cn(error && "[&>button]:border-destructive")}
          />
        );

      case 'custom':
        if (field.component) {
          const CustomComponent = field.component;

          // ✅ CORREÇÃO: Processar componentProps se for uma função
          const computedComponentProps = typeof (field as any).componentProps === 'function'
            ? (field as any).componentProps(data)
            : (field as any).componentProps || {};

          // ✅ Props especiais para OrigemOSSelector corrigidas
          let specialProps = {};
          if (field.key === 'origem') {
            specialProps = {
              onLocalAtivoChange: handleLocalAtivoChange // ✅ Usa a função corrigida
            };
            // console.log('🎯 BaseForm: Renderizando OrigemOSSelector com valor:', value);
            // console.log('🔍 BaseForm: Data.origem atual:', data.origem);
          }

          return (
            <CustomComponent
              value={value}
              onChange={field.key === 'origem' ? handleOrigemChange : (newValue: any) => {
                // console.log('🔄 BaseForm: CustomComponent onChange chamado:', { field: field.key, newValue });
                handleFieldChange(field.key, newValue);
              }}
              disabled={fieldDisabled}
              {...computedComponentProps}
              {...specialProps}
            />
          );
        }
        // console.warn(`Campo customizado '${field.key}' não tem componente definido`);
        return (
          <div className="p-2 border border-dashed rounded-md text-sm nx-tom-aviso nx-tom-fundo">
            Campo customizado "{field.label}" sem componente
          </div>
        );
      
      default:
        // console.warn(`Tipo de campo não suportado: ${field.type}`);
        return (
          <div className="p-2 border border-dashed border-border rounded-md text-sm text-muted-foreground">
            Campo tipo "{field.type}" não implementado
          </div>
        );
    }
  };

  // ✅ ADICIONADO: Log de debug para rastrear mudanças na origem
  useEffect(() => {
    // console.log('🎯 BaseForm: data.origem mudou para:', data.origem);
  }, [data.origem]);

  return (
    <div className="space-y-6">
      {Object.entries(groupedFields).map(([groupName, groupFields], groupIndex) => {
        if (groupFields.length === 0) {
          // console.log(`⚠️ Grupo '${groupName}' está vazio`);
          return null;
        }

        const currentGroup = groups?.find(g => g.key === groupName);
        // ✅ Grid é o padrão - só desativa se explicitamente definir layout: 'single' ou fullWidth: true
        const useGridLayout = (currentGroup as any)?.layout !== 'single' && !(currentGroup as any)?.fullWidth;

        return (
          <div key={groupName}>
            {groupIndex > 0 && <Separator className="my-6" />}

            {groupName !== 'main' && (
              <div className="mb-4">
                <h3 className="text-base font-semibold text-foreground border-b pb-2 capitalize">
                  {currentGroup?.title || groupName.replace(/_/g, ' ')}
                </h3>
              </div>
            )}

            <div
              className={
                useGridLayout
                  ? `${(currentGroup as any)?.columns === 3 ? 'grid-equal-cols-3' : 'grid-equal-cols-2'} gap-x-2 gap-y-4`
                  : 'grid grid-cols-1 gap-4'
              }
            >
              {groupFields.map((field) => {
                const colSpan = (field as any).colSpan || 1;

                // Classe responsiva para colSpan com grid
                const colSpanClass = colSpan === 2 ? 'col-span-full' : '';
                const colSpanStyle = useGridLayout && colSpan === 2 ? { gridColumn: '1 / -1' } : undefined;

                return (
                  <div
                    key={field.key}
                    className={colSpanClass}
                    style={colSpanStyle}
                  >
                    {/* Sem label não renderiza nada: campos nomeados pelo título
                        do grupo ficavam só com o asterisco solto na tela. */}
                    {field.type !== 'checkbox' && field.label && (
                      <Label htmlFor={field.key} className="text-sm font-medium">
                        {field.label}
                        {field.required && <span className="text-destructive ml-1">*</span>}
                      </Label>
                    )}
                    
                    <div className={field.type !== 'checkbox' ? 'mt-1' : ''}>
                      {renderField(field)}
                    </div>
                    
                    {errors[field.key] && (
                      <p className="text-xs text-destructive mt-1">
                        {errors[field.key]}
                      </p>
                    )}
                    
                    {(field as any).helpText && !errors[field.key] && (
                      <p className="text-xs text-muted-foreground mt-1">
                        {(field as any).helpText}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}

    </div>
  );
}
