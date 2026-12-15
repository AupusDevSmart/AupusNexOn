import { useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { Check, ChevronRight, TriangleAlert } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { cn } from "@/lib/utils";
import { PanelCard } from "./PanelCard";
import { useAlarmesUnidade } from "../hooks/useAlarmesUnidade";
import { classeTom, type Tom } from "@/core/components/common/padrao/tom";
import { dataHoraCurta } from "@/features/historico-eventos/historico";
import { LogsMqttService } from "@/services/logs-mqtt.services";
import { useToast } from "@/hooks/use-toast";

interface AlarmesAtivosPanelProps {
  unidadeId: string;
  unidadeNome?: string;
  className?: string;
}

/** Severidade → tom e rótulo, no mesmo padrão do Histórico de eventos (NEXON-203/205). */
const SEV: Record<string, { tom: Tom; texto: string }> = {
  BAIXA: { tom: "info", texto: "Baixa" },
  MEDIA: { tom: "aviso", texto: "Média" },
  ALTA: { tom: "perigo", texto: "Alta" },
  CRITICA: { tom: "perigo", texto: "Crítica" },
};
const sevDe = (s?: string | null) => SEV[s?.toUpperCase() ?? ""] ?? { tom: "neutro" as Tom, texto: "" };

/**
 * Painel Alarmes Ativos (R5): ativos + reconhecidos ("visto", vindo do banco) da unidade.
 * "Ver todas" leva a /eventos com o filtro da unidade ja aplicado
 * (via location.state).
 */
export function AlarmesAtivosPanel({ unidadeId, unidadeNome, className }: AlarmesAtivosPanelProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { data: alarmes = [], isLoading } = useAlarmesUnidade(unidadeId);
  const [ackedIds, setAckedIds] = useState<Set<string>>(new Set());

  // Reconhecer (marcar como visto) — limpa o vermelho do trip no COA.
  const handleReconhecer = async (id: string) => {
    setAckedIds((prev) => new Set(prev).add(id));
    try {
      await LogsMqttService.reconhecer(id);
      toast({ title: "Reconhecido", description: "Alarme marcado como visto." });
      queryClient.invalidateQueries({ queryKey: ["sinoptico-alarmes"] });
    } catch {
      setAckedIds((prev) => {
        const n = new Set(prev);
        n.delete(id);
        return n;
      });
      toast({ title: "Erro", description: "Não foi possível reconhecer.", variant: "destructive" });
    }
  };

  const verTodas = () => {
    navigate("/eventos", {
      state: { filters: { unidadeId: unidadeId?.trim() }, unidadeNome },
    });
  };

  return (
    <PanelCard titulo="Alarmes ativos" className={cn("xl:min-h-0", className)}>
      {isLoading ? (
        <div className="flex min-h-[3rem] flex-col justify-center gap-2" role="status" aria-label="Carregando alarmes">
          <Skeleton className="h-3 w-3/4 rounded-sm" />
          <Skeleton className="h-3 w-1/2 rounded-sm" />
        </div>
      ) : alarmes.length === 0 ? (
        <div className="flex min-h-[3rem] items-center justify-center text-xs text-muted-foreground">
          Nenhum alarme ativo
        </div>
      ) : (
        <ul className="-mx-3 flex flex-col">
          {alarmes.map((a, i) => {
            const sev = sevDe(a.severidade);
            const visto = !!a.reconhecido_em || ackedIds.has(a.id);
            return (
              <li key={a.id} className={cn(i > 0 && "border-t border-border/60")}>
                <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 px-3 py-2.5">
                  <span
                    aria-hidden
                    className={cn("nx-tom-fundo inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border", classeTom(visto ? "neutro" : sev.tom))}
                  >
                    <TriangleAlert className="h-4 w-4" strokeWidth={2} />
                  </span>
                  <span className="flex min-w-0 flex-col gap-1">
                    <span className="truncate text-sm font-semibold leading-snug text-foreground" title={a.mensagem}>{a.mensagem}</span>
                    <span className="flex min-w-0 items-center gap-x-2">
                      {sev.texto && (
                        <span className={cn("inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-foreground", classeTom(sev.tom))}>
                          <span className="nx-tom-ponto h-2 w-2 shrink-0 rounded-full" aria-hidden />
                          {sev.texto}
                        </span>
                      )}
                      <span className="truncate text-xs text-muted-foreground">{a.equipamento?.nome ?? "Equipamento"}</span>
                    </span>
                  </span>
                  <span className="flex flex-col items-end gap-1 self-start pt-0.5">
                    <time dateTime={a.created_at} className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">
                      {dataHoraCurta(a.created_at)}
                    </time>
                    {visto ? (
                      <span
                        className="flex items-center gap-0.5 text-[11px] text-muted-foreground"
                        title={a.reconhecido_por_texto ? `Reconhecido por ${a.reconhecido_por_texto}` : "Reconhecido"}
                      >
                        <Check className="h-3 w-3" /> visto
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleReconhecer(a.id)}
                        className="rounded border px-1.5 py-0.5 touch:px-3 touch:py-2 text-[11px] touch:text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                        title="Marcar alarme como visto (reconhecer)"
                      >
                        Reconhecer
                      </button>
                    )}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <button
        type="button"
        onClick={verTodas}
        className="mt-1 inline-flex items-center gap-1 self-start text-xs font-medium text-muted-foreground hover:text-foreground hover:underline"
      >
        Ver todas as ocorrências
        <ChevronRight className="h-3.5 w-3.5" />
      </button>
    </PanelCard>
  );
}
