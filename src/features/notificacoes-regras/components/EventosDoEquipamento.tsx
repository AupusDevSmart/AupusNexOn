import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { classeTom } from '@/core/components/common/padrao';
import { cn } from '@/lib/utils';
import type { EquipamentoOpcao, EventoNotificacao } from '@/services/regras-notificacao.services';
import { definirEvento, eventosDe, marcaDoEvento, resumoEventos, usaveis } from '../selecao';
import { CaixaParcial, Opcao, Seletor } from './Seletor';

interface Props {
  equipamento: EquipamentoOpcao;
  marcados: string[];
  onChange: (pontos: string[]) => void;
  container: HTMLElement | null;
}

/** Eventos e pontos de um equipamento. Os pontos só aparecem com o evento marcado, recolhidos. */
export function EventosDoEquipamento({ equipamento, marcados, onChange, container }: Props) {
  const [abertos, setAbertos] = useState<EventoNotificacao[]>([]);
  return (
    <Seletor
      compacto
      container={container}
      rotulo={`Eventos de ${equipamento.nome}`}
      resumo={resumoEventos(equipamento, marcados)}
      vazio={!marcados.length}
      className="w-36 shrink-0 sm:w-44"
    >
      {eventosDe(equipamento).map((ev) => {
        const marca = marcaDoEvento(equipamento, ev.value, marcados);
        const pontos = equipamento.pontos.filter((p) => p.evento === ev.value);
        const dosUsaveis = usaveis(equipamento, ev.value, marcados);
        const n = pontos.filter((p) => marcados.includes(p.codigo)).length;
        const semSinal = !dosUsaveis.length;
        const aberto = marca !== false && abertos.includes(ev.value);
        // Evento de um ponto só com o mesmo nome (Sem comunicação) não tem o que abrir.
        const abre = marca !== false && !(pontos.length === 1 && pontos[0].rotulo === ev.label);
        return (
          <div key={ev.value}>
            <div className={cn('flex items-center rounded', !semSinal && 'hover:bg-muted/60')}>
              <label
                className={cn(
                  'flex min-h-9 min-w-0 flex-1 items-center gap-2.5 px-2 py-1.5 text-sm touch:min-h-11',
                  semSinal ? 'cursor-not-allowed text-muted-foreground' : 'cursor-pointer',
                )}
              >
                <CaixaParcial
                  marcado={marca}
                  desabilitado={semSinal}
                  onMarcar={(v) => onChange(definirEvento(equipamento, ev.value, marcados, v))}
                />
                <span className={cn('h-2 w-2 shrink-0 rounded-full', classeTom(ev.tom), 'nx-tom-ponto')} aria-hidden />
                <span className="min-w-0 flex-1 truncate">{ev.label}</span>
                {semSinal && <span className="shrink-0 text-xs">sem sinal ligado</span>}
              </label>
              {abre && (
                <button
                  type="button"
                  className="flex min-h-9 shrink-0 items-center gap-1 rounded px-2 text-xs tabular-nums text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch:min-h-11"
                  aria-expanded={aberto}
                  aria-label={`${aberto ? 'Recolher' : 'Ver'} pontos de ${ev.label}: ${n} de ${dosUsaveis.length}`}
                  onClick={() => setAbertos((a) => (aberto ? a.filter((x) => x !== ev.value) : [...a, ev.value]))}
                >
                  {n} de {dosUsaveis.length}
                  <ChevronDown className={cn('h-4 w-4 transition-transform motion-reduce:transition-none', aberto && 'rotate-180')} aria-hidden />
                </button>
              )}
            </div>
            {aberto && (
              <div className="pb-1 pl-6">
                {pontos.map((p) => {
                  const marcado = marcados.includes(p.codigo);
                  return (
                    <Opcao
                      key={p.codigo}
                      marcado={marcado}
                      desabilitado={!p.disponivel && !marcado}
                      nota={p.disponivel ? undefined : p.motivo === 'sem_cadastro' ? 'Não marcado em Editar equipamento' : 'Sem sinal ligado na Topologia'}
                      onMarcar={(v) => onChange(v ? [...marcados, p.codigo] : marcados.filter((c) => c !== p.codigo))}
                    >
                      {p.rotulo}
                    </Opcao>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </Seletor>
  );
}
