import * as React from 'react';

import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import {
  erroCpfCnpj,
  erroTelefone,
  mascararCpfCnpj,
  mascararTelefone,
  normalizarTelefone,
  somenteDigitos,
} from '@/lib/documentos';

type Base = Omit<React.ComponentProps<'input'>, 'value' | 'onChange' | 'type'> & {
  /** Valor em dígitos (ou como veio do banco: a máscara aplica sobre os dígitos). */
  value?: string | null;
  /** Recebe só os dígitos. */
  onChange?: (digitos: string) => void;
  /** Mostra a mensagem de erro embaixo do campo depois que ele perde o foco. Padrão true. */
  mostrarErro?: boolean;
};

function InputMascarado({
  value,
  onChange,
  mascarar,
  normalizar,
  validar,
  mostrarErro = true,
  className,
  onBlur,
  ...props
}: Base & {
  type?: React.HTMLInputTypeAttribute;
  mascarar: (v: string) => string;
  normalizar: (v: string) => string;
  validar: (v: string) => string | null;
}) {
  const [tocado, setTocado] = React.useState(false);
  const erro = mostrarErro && tocado ? validar(value ?? '') : null;
  return (
    <div className="w-full">
      <Input
        {...props}
        value={mascarar(value ?? '')}
        onChange={(e) => onChange?.(normalizar(e.target.value))}
        onBlur={(e) => {
          setTocado(true);
          onBlur?.(e);
        }}
        aria-invalid={erro ? true : undefined}
        className={cn(erro && 'border-destructive focus-visible:ring-destructive', className)}
      />
      {erro && <p className="mt-1 text-xs text-destructive">{erro}</p>}
    </div>
  );
}

/** Campo de telefone com máscara (DD) 9XXXX-XXXX; devolve só dígitos. */
export function TelefoneInput(props: Base) {
  return (
    <InputMascarado
      type="tel"
      inputMode="tel"
      autoComplete="tel"
      placeholder="(62) 99999-9999"
      {...props}
      mascarar={mascararTelefone}
      normalizar={(v) => normalizarTelefone(v).slice(0, 11)}
      validar={erroTelefone}
    />
  );
}

/** Campo de CPF ou CNPJ com máscara automática; devolve só dígitos. */
export function CpfCnpjInput(props: Base) {
  return (
    <InputMascarado
      type="text"
      inputMode="numeric"
      placeholder="CPF ou CNPJ"
      {...props}
      mascarar={mascararCpfCnpj}
      normalizar={(v) => somenteDigitos(v).slice(0, 14)}
      validar={erroCpfCnpj}
    />
  );
}
