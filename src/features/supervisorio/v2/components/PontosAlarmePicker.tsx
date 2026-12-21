import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { AlarmeNativo, EventoAlarme, PontoAlarmeCadastro } from '@/services/equipamentos.services';

const EVENTOS: Array<{ id: EventoAlarme; nome: string }> = [
  { id: 'falha', nome: 'Falha' },
  { id: 'alerta', nome: 'Alerta' },
  { id: 'falta_energia', nome: 'Falta de energia' },
];

const igual = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Trafo a seco não tem relé de óleo: os pontos de óleo somem da tela e da seleção. */
export const alarmesVisiveis = (nativos: AlarmeNativo[], isolamento: string | null) =>
  isolamento === 'seco' ? nativos.filter((p) => !p.oleo) : nativos;

/**
 * Pontos de alarme do equipamento, agrupados pelo Evento que cada um gera (NEXON-248). O evento do
 * ponto padrão é o do tipo; o do ponto digitado, quem cadastra escolhe. "Sem comunicação" não se
 * marca: vale para todo equipamento com SCS.
 */
export function PontosAlarmePicker({ nativos, selecionados, onChange }: {
  nativos: AlarmeNativo[]; selecionados: PontoAlarmeCadastro[]; onChange: (v: PontoAlarmeCadastro[]) => void;
}) {
  const [novo, setNovo] = useState('');
  const [evento, setEvento] = useState<EventoAlarme | ''>('');
  const customs = selecionados.filter((s) => !nativos.some((n) => igual(n.nome, s.nome)));
  const todos = [...nativos, ...customs];
  const marcado = (nome: string) => selecionados.some((s) => igual(s.nome, nome));
  const nome = novo.trim();
  const repetido = !!nome && todos.some((p) => igual(p.nome, nome));
  const semOrigem = todos.some((p) => p.sem_origem && marcado(p.nome));

  const alternar = (p: PontoAlarmeCadastro, on: boolean) =>
    onChange(on ? [...selecionados, { nome: p.nome, evento: p.evento, sem_origem: p.sem_origem }] : selecionados.filter((s) => !igual(s.nome, p.nome)));
  const adicionar = () => {
    if (!nome || !evento || repetido) return;
    onChange([...selecionados, { nome, evento, sem_origem: true }]);
    setNovo(''); setEvento('');
  };

  return (
    <div className="pl-6 pt-1 space-y-2.5">
      {EVENTOS.map((ev) => {
        const doEvento = todos.filter((p) => p.evento === ev.id);
        if (!doEvento.length) return null;
        return (
          <div key={ev.id} role="group" aria-label={`Evento ${ev.nome}`}>
            <div className="text-[11px] font-medium text-muted-foreground pb-0.5">Evento: {ev.nome}</div>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {doEvento.map((p) => (
                <label key={p.nome} className="flex items-center gap-1.5 py-0.5 cursor-pointer">
                  <Checkbox checked={marcado(p.nome)} onCheckedChange={(v) => alternar(p, !!v)} />
                  <span className="text-[13px]">{p.nome}</span>
                  {customs.includes(p as PontoAlarmeCadastro) && <span className="text-[10px] text-muted-foreground">(custom)</span>}
                  {p.sem_origem && marcado(p.nome) && <span className="nx-tom-aviso nx-tom-fundo rounded border px-1 text-[10px]">sem origem</span>}
                </label>
              ))}
            </div>
          </div>
        );
      })}
      <div>
        <div className="text-[11px] font-medium text-muted-foreground pb-0.5">Evento: Sem comunicação</div>
        <p className="text-[13px]">Automático em todo equipamento com SCS.</p>
      </div>
      {semOrigem && (
        <p className="text-[11px] text-muted-foreground">
          Ponto sem origem fica no cadastro, mas só notifica depois de ligado na Topologia.
        </p>
      )}
      <div>
        <div className="flex flex-wrap gap-1.5">
          <Input
            value={novo}
            maxLength={100}
            aria-label="Nome do ponto de alarme"
            onChange={(e) => setNovo(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); adicionar(); } }}
            placeholder="adicionar ponto…"
            className="h-7 text-xs flex-1 min-w-[140px]"
          />
          <Select value={evento} onValueChange={(v) => setEvento(v as EventoAlarme)}>
            <SelectTrigger className="h-7 text-xs w-[140px]" aria-label="Evento do ponto"><SelectValue placeholder="Evento" /></SelectTrigger>
            <SelectContent>{EVENTOS.map((e) => <SelectItem key={e.id} value={e.id}>{e.nome}</SelectItem>)}</SelectContent>
          </Select>
          <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={adicionar} disabled={!nome || !evento || repetido}>Adicionar</Button>
        </div>
        {repetido && <p className="text-[11px] text-destructive pt-1">Este ponto já está na lista.</p>}
      </div>
    </div>
  );
}
