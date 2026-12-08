import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpCircle, Cpu, Loader2, Search, SearchX, Wifi, WifiOff } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { tempoRelativo } from '@/features/supervisorio/sinoptico/utils/tempo';
import { cn } from '@/lib/utils';
import { chavesCameras } from '../hooks/chaves';
import { CamerasService } from '../services/cameras.service';
import type { AgenteGlobal } from '../types';
import { agenteEmContato, versaoMaior } from '../utils/agentes';
import { mensagemErro } from '../utils/erros';
import { AcoesAparelho } from './config/AcoesAparelho';
import { RecursosAparelho } from './config/RecursosAparelho';
import { BotaoAtualizar, EstadoErro, EstadoVazio, Kpi, KpiFaixa, StatusBadge } from '@/core/components/common/padrao';

type Filtro = 'todos' | 'online' | 'offline' | 'desatualizados';

/**
 * Configurações › Aparelhos (NEXON-108): todos os Raspberry de todas as usinas, para o administrador.
 * Versão, contato e câmeras de cada um; atualizar, reiniciar e ver registros pela internet (a API audita
 * cada pedido), e "Atualizar todos" para levar os desatualizados que estão online à versão publicada.
 */
export function AparelhosTodos() {
  const queryClient = useQueryClient();
  const lista = useQuery({
    queryKey: chavesCameras.agentesTodos,
    queryFn: () => CamerasService.todosAgentes(),
    refetchInterval: 30_000,
  });
  const disponivel = useQuery({
    queryKey: [...chavesCameras.tudo, 'atualizacao'],
    queryFn: () => CamerasService.atualizacaoDisponivel(),
    staleTime: 5 * 60_000,
  });
  const [busca, setBusca] = useState('');
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const [confirmar, setConfirmar] = useState(false);
  const [atualizando, setAtualizando] = useState(false);

  const nova = disponivel.data?.versao ?? null;
  const itens = useMemo(() => {
    const agora = Date.now();
    return (lista.data ?? []).map((a) => ({
      a,
      online: agenteEmContato(a, agora),
      atrasado: !!nova && (!a.versao || versaoMaior(nova, a.versao)),
    }));
  }, [lista.data, nova]);

  const total = itens.length;
  const online = itens.filter((i) => i.online).length;
  const atrasados = itens.filter((i) => i.atrasado);
  const atualizaveis = atrasados.filter((i) => i.online);

  const termo = busca.trim().toLowerCase();
  const visiveis = itens.filter(({ a, online: on, atrasado }) => {
    if (filtro === 'online' && !on) return false;
    if (filtro === 'offline' && on) return false;
    if (filtro === 'desatualizados' && !atrasado) return false;
    if (!termo) return true;
    return [a.nome, a.unidade_nome, a.planta_nome, a.host, a.versao].some((t) => t?.toLowerCase().includes(termo));
  });

  const atualizarTodos = async () => {
    setConfirmar(false);
    setAtualizando(true);
    let ok = 0;
    const falhas: string[] = [];
    for (const { a } of atualizaveis) {
      try {
        await CamerasService.comandoAparelho(a.id, 'atualizar');
        ok++;
      } catch (e) {
        falhas.push(`${a.nome}: ${mensagemErro(e, 'não aceitou')}`);
      }
    }
    setAtualizando(false);
    if (ok) toast.success(`${ok} ${ok === 1 ? 'aparelho atualizando' : 'aparelhos atualizando'} para a versão ${nova}. Voltam em cerca de 1 minuto.`);
    if (falhas.length) toast.error(falhas.join(' · '));
    window.setTimeout(() => void queryClient.invalidateQueries({ queryKey: chavesCameras.agentesTodos }), 60_000);
  };

  const FILTROS: { valor: Filtro; rotulo: string; n: number }[] = [
    { valor: 'todos', rotulo: 'Todos', n: total },
    { valor: 'online', rotulo: 'Online', n: online },
    { valor: 'offline', rotulo: 'Offline', n: total - online },
    { valor: 'desatualizados', rotulo: 'Desatualizados', n: atrasados.length },
  ];

  return (
    <div className="flex flex-col gap-4">
      <KpiFaixa colunas={4} className="mb-0">
        <Kpi icone={Cpu} rotulo="Aparelhos" valor={total} carregando={lista.isPending}
          onClick={() => setFiltro('todos')} ativo={filtro === 'todos'} />
        <Kpi icone={Wifi} rotulo="Online" valor={online} carregando={lista.isPending} tom={online > 0 ? 'sucesso' : undefined}
          onClick={() => setFiltro('online')} ativo={filtro === 'online'} />
        <Kpi icone={WifiOff} rotulo="Offline" valor={total - online} carregando={lista.isPending} tom={total - online > 0 ? 'aviso' : undefined}
          onClick={() => setFiltro('offline')} ativo={filtro === 'offline'} />
        <Kpi icone={ArrowUpCircle} rotulo={nova ? `Fora da ${nova}` : 'Desatualizados'} valor={atrasados.length} carregando={lista.isPending}
          tom={atrasados.length > 0 ? 'aviso' : undefined} onClick={() => setFiltro('desatualizados')} ativo={filtro === 'desatualizados'} />
      </KpiFaixa>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar por usina, planta, aparelho ou versão"
            className="h-11 pl-9"
            aria-label="Buscar aparelho"
          />
        </div>
        <div role="radiogroup" aria-label="Filtrar aparelhos" className="flex flex-wrap gap-1 rounded-md bg-muted p-1">
          {FILTROS.map((f) => (
            <button
              key={f.valor}
              type="button"
              role="radio"
              aria-checked={filtro === f.valor}
              onClick={() => setFiltro(f.valor)}
              className={cn(
                'min-h-10 rounded-sm px-3 text-sm font-medium transition-colors',
                filtro === f.valor ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground mouse:hover:text-foreground',
              )}
            >
              {f.rotulo} <span className="tabular-nums text-muted-foreground">{f.n}</span>
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <BotaoAtualizar onClick={() => void lista.refetch()} carregando={lista.isFetching} dica="Atualizar lista" className="h-11 w-11" />
          {nova && (
            <Button type="button" className="h-11 gap-1.5" disabled={!atualizaveis.length || atualizando} onClick={() => setConfirmar(true)}>
              {atualizando ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <ArrowUpCircle className="h-4 w-4" aria-hidden />}
              Atualizar todos ({atualizaveis.length})
            </Button>
          )}
        </div>
      </div>

      {lista.isPending ? (
        <div className="flex flex-col gap-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-20 w-full rounded-md" />
          ))}
        </div>
      ) : lista.isError ? (
        <div className="rounded-md border bg-card">
          <EstadoErro mensagem={mensagemErro(lista.error, 'Não foi possível carregar os aparelhos.')} onTentarDeNovo={() => void lista.refetch()} />
        </div>
      ) : !total ? (
        <div className="rounded-md border border-dashed bg-card">
          <EstadoVazio icone={Cpu} titulo="Nenhum aparelho instalado ainda" descricao="Instale pela aba Câmeras da usina, em Instalar Raspberry." />
        </div>
      ) : !visiveis.length ? (
        <div className="rounded-md border bg-card">
          <EstadoVazio
            icone={SearchX}
            titulo="Nenhum aparelho com esse filtro"
            acao={
              <Button type="button" variant="outline" size="sm" onClick={() => { setBusca(''); setFiltro('todos'); }}>
                Limpar busca e filtro
              </Button>
            }
          />
        </div>
      ) : (
        <ul className="flex flex-col divide-y divide-border rounded-md border bg-card" aria-label="Aparelhos">
          {visiveis.map(({ a, online: on, atrasado }) => (
            <LinhaAparelho key={a.id} a={a} online={on} atrasado={atrasado} />
          ))}
        </ul>
      )}

      <AlertDialog open={confirmar} onOpenChange={setConfirmar}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Atualizar {atualizaveis.length} {atualizaveis.length === 1 ? 'aparelho' : 'aparelhos'} para {nova}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Cada um baixa a versão nova e reinicia sozinho (cerca de 1 minuto sem vídeo e sem alertas). Se a versão nova não subir,
              ele volta para a anterior. Os que estão offline ficam para depois.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void atualizarTodos();
              }}
            >
              Atualizar todos
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function LinhaAparelho({ a, online, atrasado }: { a: AgenteGlobal; online: boolean; atrasado: boolean }) {
  return (
    <li className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:gap-6">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p className="truncate text-sm font-semibold">
            {a.unidade_nome ?? 'Usina não encontrada'}
            {a.unidade_excluida && <span className="font-normal text-muted-foreground"> (usina excluída)</span>}
            <span className="font-normal text-muted-foreground"> · {a.nome}</span>
          </p>
          <p className="truncate text-xs text-muted-foreground">
            {[a.planta_nome, a.host, `${a.cameras} ${a.cameras === 1 ? 'câmera' : 'câmeras'}`].filter(Boolean).join(' · ')}
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusBadge tom={online ? 'sucesso' : 'neutro'} ponto>
              {online ? 'Online' : a.ultimo_contato_em ? `Offline · último contato ${tempoRelativo(a.ultimo_contato_em) ?? ''}` : 'Nunca se conectou'}
            </StatusBadge>
            <StatusBadge tom={atrasado ? 'aviso' : 'neutro'} className="tabular-nums">
              versão {a.versao ?? '?'}
            </StatusBadge>
          </div>
          <RecursosAparelho sistema={a.sistema} className="mt-1" />
        </div>
      </div>
      <div className="lg:shrink-0">
        <AcoesAparelho agente={a} admin online={online} />
      </div>
    </li>
  );
}
