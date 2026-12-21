import { useState } from 'react';
import { ChevronDown, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { classeTom, type Tom } from '@/core/components/common/padrao';
import { cn } from '@/lib/utils';
import type { ParametroPonto } from '@/services/equipamentos.services';

export interface PontoDoGrupo {
  nome: string;
  marcado: boolean;
  custom?: boolean;
  semOrigem?: boolean;
  /** Limite ajustável no próprio ponto: "abaixo de [70] % da energia esperada". */
  parametro?: ParametroPonto | null;
  valor?: number | null;
  /** Entrada ou saída física, listada à parte. */
  sinal?: boolean;
}

interface Props {
  titulo: string;
  tom?: Tom;
  nota?: string;
  /** Título da lista dos pontos com `sinal`. */
  rotuloSinais?: string;
  marcado: boolean;
  aberto: boolean;
  pontos: PontoDoGrupo[];
  /** Nome já usado em qualquer grupo do equipamento. */
  jaExiste: (nome: string) => boolean;
  onMarcar: (v: boolean) => void;
  onAbrir: (v: boolean) => void;
  onPonto: (nome: string, v: boolean) => void;
  onValor?: (nome: string, v: number | null) => void;
  onAdicionar: (nome: string) => void;
  children?: React.ReactNode;
}

/** Grupo de pontos do equipamento (NEXON-250): caixa liga o grupo, seta recolhe os pontos. */
export function GrupoPontos({
  titulo, tom, nota, rotuloSinais, marcado, aberto, pontos, jaExiste, onMarcar, onAbrir, onPonto, onValor, onAdicionar, children,
}: Props) {
  const proprios = pontos.filter((p) => !p.sinal);
  const sinais = pontos.filter((p) => p.sinal);
  const n = pontos.filter((p) => p.marcado).length;
  const lista = (ps: PontoDoGrupo[]) => ps.map((p) => <Ponto key={p.nome} p={p} onPonto={onPonto} onValor={onValor} />);
  return (
    <div role="group" aria-label={titulo} className="border-b last:border-b-0">
      <div className="flex items-center">
        <label className="flex min-h-10 min-w-0 flex-1 cursor-pointer items-center gap-2.5 px-3 py-1.5 touch:min-h-11">
          <Checkbox checked={marcado} onCheckedChange={(v) => onMarcar(v === true)} />
          {tom && <span className={cn('h-2 w-2 shrink-0 rounded-full', classeTom(tom), 'nx-tom-ponto')} aria-hidden />}
          <span className="text-sm">{titulo}</span>
        </label>
        {marcado && (
          <button
            type="button"
            aria-expanded={aberto}
            aria-label={`${aberto ? 'Recolher' : 'Abrir'} pontos de ${titulo}`}
            onClick={() => onAbrir(!aberto)}
            className="flex min-h-10 shrink-0 items-center gap-1 rounded px-3 text-xs tabular-nums text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring touch:min-h-11"
          >
            {pontos.length > 0 && `${n} de ${pontos.length}`}
            <ChevronDown className={cn('h-4 w-4 transition-transform motion-reduce:transition-none', aberto && 'rotate-180')} aria-hidden />
          </button>
        )}
      </div>
      {marcado && aberto && (
        <div className="pb-3 pl-9 pr-3">
          {nota && <p className="pb-1 text-xs text-muted-foreground">{nota}</p>}
          {lista(proprios)}
          {sinais.length > 0 && (
            <>
              <p className="pb-0.5 pt-2 text-xs text-muted-foreground">{rotuloSinais}</p>
              {lista(sinais)}
            </>
          )}
          {children}
          <AdicionarPonto titulo={titulo} jaExiste={jaExiste} onAdicionar={onAdicionar} />
        </div>
      )}
    </div>
  );
}

function Ponto({ p, onPonto, onValor }: { p: PontoDoGrupo; onPonto: Props['onPonto']; onValor: Props['onValor'] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2">
      <label className="flex min-h-8 cursor-pointer items-center gap-2 py-1 text-[13px] touch:min-h-11">
        <Checkbox checked={p.marcado} onCheckedChange={(v) => onPonto(p.nome, v === true)} />
        <span>{p.nome}</span>
        {p.custom && <span className="text-xs text-muted-foreground">adicionado</span>}
        {p.semOrigem && p.marcado && <span className="nx-tom-aviso nx-tom-fundo rounded border px-1 text-[11px]">sem origem</span>}
      </label>
      {p.parametro && p.marcado && (
        <span className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
          {p.parametro.antes}
          <Input
            type="number"
            inputMode="numeric"
            aria-label={`${p.nome}: ${p.parametro.antes} (${p.parametro.depois})`}
            min={p.parametro.min}
            max={p.parametro.max}
            value={p.valor ?? ''}
            onChange={(e) => onValor?.(p.nome, e.target.value === '' ? null : Number(e.target.value))}
            className="h-8 w-16 px-2 text-center text-[13px] tabular-nums touch:h-10"
          />
          {p.parametro.depois}
        </span>
      )}
    </div>
  );
}

function AdicionarPonto({ titulo, jaExiste, onAdicionar }: { titulo: string; jaExiste: (n: string) => boolean; onAdicionar: (n: string) => void }) {
  const [aberto, setAberto] = useState(false);
  const [novo, setNovo] = useState('');
  const nome = novo.trim();
  const repetido = !!nome && jaExiste(nome);
  const adicionar = () => {
    if (!nome || repetido) return;
    onAdicionar(nome);
    setNovo('');
    setAberto(false);
  };
  if (!aberto) {
    return (
      <button
        type="button"
        aria-label={`Adicionar ponto em ${titulo}`}
        onClick={() => setAberto(true)}
        className="mt-1 flex min-h-8 items-center gap-1 rounded text-[13px] text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch:min-h-11"
      >
        <Plus className="h-4 w-4" aria-hidden /> adicionar ponto
      </button>
    );
  }
  return (
    <div className="pt-1.5">
      <div className="flex gap-1.5">
        <Input
          autoFocus
          value={novo}
          maxLength={100}
          aria-label={`Nome do ponto de ${titulo}`}
          placeholder="Nome do ponto"
          onChange={(e) => setNovo(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); adicionar(); }
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setNovo(''); setAberto(false); }
          }}
          className="h-8 min-w-0 flex-1 text-[13px] touch:h-10"
        />
        <Button type="button" size="sm" variant="outline" className="h-8 touch:h-10" onClick={adicionar} disabled={!nome || repetido}>Adicionar</Button>
      </div>
      {repetido && <p className="pt-1 text-xs text-destructive">Este equipamento já tem um ponto com esse nome.</p>}
    </div>
  );
}
