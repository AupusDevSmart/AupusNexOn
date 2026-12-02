import { useQuery } from '@tanstack/react-query';
import { FileText, MonitorDown } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { tempoRelativo } from '@/features/supervisorio/sinoptico/utils/tempo';
import { EstadoErro, EstadoVazio, Painel, StatusBadge } from '@/core/components/common/padrao';
import { chavesCameras } from '../hooks/chaves';
import { CamerasService } from '../services/cameras.service';
import type { InstalacaoPc } from '../types';
import { mensagemErro } from '../utils/erros';

/** Sem relato há 30 min, "em andamento" vira "parou sem avisar" (fechou o Terminal, desligou o computador). */
const PARADO_MS = 30 * 60_000;

/**
 * Configurações › Aparelhos das câmeras (NEXON-108): instalações feitas pelo computador. O instalador manda
 * o passo, o estado e o fim do registro do Terminal; aqui o administrador vê onde parou e lê o registro.
 */
export function InstalacoesPc() {
  const lista = useQuery({ queryKey: chavesCameras.instalacoesPc, queryFn: () => CamerasService.instalacoesPc(), refetchInterval: 15_000 });
  const [aberta, setAberta] = useState<InstalacaoPc | null>(null);
  const registro = useQuery({
    queryKey: [...chavesCameras.instalacoesPc, 'registro', aberta?.id],
    queryFn: () => CamerasService.registroInstalacao(aberta!.id),
    enabled: !!aberta,
  });

  const itens = lista.data ?? [];
  const agora = Date.now();

  return (
    <Painel
      titulo="Instalações pelo computador"
      descricao="Cada vez que alguém roda o instalador: onde está, onde parou e o registro."
      semPadding
    >
      {lista.isPending ? (
        <div className="p-4">
          <Skeleton className="h-16 w-full rounded-md" />
        </div>
      ) : lista.isError ? (
        <EstadoErro mensagem={mensagemErro(lista.error, 'Não foi possível carregar as instalações.')} onTentarDeNovo={() => void lista.refetch()} />
      ) : !itens.length ? (
        <EstadoVazio icone={MonitorDown} titulo="Nenhuma instalação relatada ainda" descricao="Aparece aqui quando alguém rodar o instalador num computador." />
      ) : (
        <ul className="flex flex-col divide-y divide-border" aria-label="Instalações">
          {itens.map((i) => {
            const parada = i.estado === 'andamento' && agora - Date.parse(i.updated_at) > PARADO_MS;
            return (
              <li key={i.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:gap-4">
                <div className="w-36 shrink-0">
                  <Estado estado={i.estado} parada={parada} />
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <p className="truncate text-sm font-semibold">
                    {i.unidade_nome ?? 'Sem usina'}
                    <span className="font-normal text-muted-foreground">
                      {' · '}
                      {i.usuario_nome ?? 'alguém'} · {tempoRelativo(i.created_at) ?? ''}
                    </span>
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {[i.sistema, i.passo ? `passo ${i.passo}` : null].filter(Boolean).join(' · ')}
                  </p>
                  {i.mensagem && <p className={i.estado === 'erro' ? 'text-sm text-destructive' : 'text-sm text-foreground'}>{i.mensagem}</p>}
                </div>
                {i.estado !== 'andamento' && (
                  <Button type="button" size="sm" variant="outline" className="h-10 shrink-0 gap-1.5 self-start sm:self-center" onClick={() => setAberta(i)}>
                    <FileText className="h-4 w-4" aria-hidden />
                    Ver registro
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <Dialog open={!!aberta} onOpenChange={(o) => !o && setAberta(null)}>
        <DialogContent className="flex w-[min(920px,calc(100vw-2rem))] max-w-none flex-col gap-3">
          <DialogHeader>
            <DialogTitle>Registro da instalação</DialogTitle>
            <DialogDescription>
              {[aberta?.unidade_nome, aberta?.usuario_nome, aberta?.sistema].filter(Boolean).join(' · ')}
            </DialogDescription>
          </DialogHeader>
          {registro.isPending ? (
            <div role="status" aria-label="Carregando registro" className="space-y-2 py-2">
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-4 w-1/2" />
            </div>
          ) : (
            <pre className="min-h-[240px] flex-1 overflow-auto whitespace-pre-wrap rounded-md bg-black p-3 font-mono text-xs leading-relaxed text-zinc-200">
              {registro.data || 'Sem registro.'}
            </pre>
          )}
        </DialogContent>
      </Dialog>
    </Painel>
  );
}

function Estado({ estado, parada }: { estado: string; parada: boolean }) {
  if (estado === 'ok') return <StatusBadge tom="sucesso">Deu certo</StatusBadge>;
  if (estado === 'erro') return <StatusBadge tom="perigo">Deu erro</StatusBadge>;
  if (parada) return <StatusBadge tom="aviso">Parou sem avisar</StatusBadge>;
  return (
    <StatusBadge tom="info" ponto pulsar>
      Em andamento
    </StatusBadge>
  );
}
