import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Lightbulb, Loader2, RefreshCw, Settings, Shield, ShieldOff, Siren, type LucideIcon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { paramData, paramFlag, paramOpcao, paramTexto, useEscreverParamsUrl, useParamUrl } from '@/hooks/useParamUrl';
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
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { useUserStore } from '@/store/useUserStore';
import { marcarLidoNoCache, marcarTodosLidosNoCache } from '../hooks/cache';
import { chavesCameras } from '../hooks/chaves';
import { useCamerasUnidade } from '../hooks/useCamerasUnidade';
import { useEventosCameras } from '../hooks/useEventosCameras';
import { MAXIMO_GRADE, useGradeCameras } from '../hooks/useGradeCameras';
import { useResumoCameras } from '../hooks/useResumoCameras';
import { useTokenMidia } from '../hooks/useTokenMidia';
import { CamerasService } from '../services/cameras.service';
import type { CameraEvento, DispositivoAcionavel, FiltroEventos, ResumoCameras } from '../types';
import { atalhoLiberado, vizinho } from '../utils/atalhos';
import { alternarTelaCheia } from '../utils/tela-cheia';
import { mensagemErro } from '../utils/erros';
import { FILTROS_EVENTOS, ehNaoLido, textoArmamento, textoNoite } from '../utils/eventos';
import { horaMinValida, type PeriodoEventos } from '../utils/periodo';
import { diaHoraDe, diasDisponiveis, horaDeSegundos, horaValida, inicioDoTrecho, segundosDeHora } from '../utils/historico';
import { AtalhosTeclado } from './AtalhosTeclado';
import { AvisoCamerasNovas } from './AvisoCamerasNovas';
import { CamerasSkeleton } from './CamerasSkeleton';
import { ConfigCamerasSheet, type AbaConfigCameras } from './ConfigCamerasSheet';
import { GradeAoVivo, colunasGrade } from './GradeAoVivo';
import { GradeCameras } from './GradeCameras';
import { HistoricoCamera } from './HistoricoCamera';
import { PainelCamera } from './PainelCamera';
import { PainelEventos, type CameraFiltro } from './PainelEventos';
import { FOCO, ITEM_ATIVO } from './estilo-filtro';
import type { ModoPlayer } from './SeletorModo';
import { TutorialCameras } from './TutorialCameras';

const PAGINA = 50;

// Estado da aba na URL (NEXON-108: F5 na câmera não perde a tela). Nomes curtos e legíveis.
const P_CAMERA = paramTexto();
const P_EVENTO = paramTexto();
const P_FILTRO = paramOpcao<FiltroEventos>(FILTROS_EVENTOS.map((f) => f.valor), 'todas');
const P_NAO_VISTOS = paramFlag();
/**
 * Câmera da lista de eventos: `?escopo=<id da câmera>`. Sem ele (ou `todas`) = todas.
 * `escopo=camera` (links antigos, do segmento "Todas / esta câmera") = a câmera do player.
 */
const P_ESCOPO = paramTexto();
/** `?modo=grade` = várias ao vivo. Histórico gravado no aparelho: `?modo=historico&dia=AAAA-MM-DD&hora=HH:MM:SS` (início do trecho). */
const P_MODO = paramOpcao<ModoPlayer>(['aovivo', 'grade', 'historico'], 'aovivo');
const P_DIA = paramData('dia');
const P_HORA = paramTexto(horaValida);
// Período da lista de eventos (de/até e faixa de hora): separado do `dia`/`hora` do histórico.
const P_EV_DATA = paramData('dia');
const P_EV_HORA = paramTexto(horaMinValida);
/** `?config=` = painel de configuração aberto, na aba dita (nome de tela, não o interno). */
const ABA_CONFIG_URL = { cameras: 'cameras', agentes: 'aparelhos', unidade: 'armamento' } as const satisfies Record<AbaConfigCameras, string>;
type AbaConfigUrl = (typeof ABA_CONFIG_URL)[AbaConfigCameras];
const P_CONFIG = paramOpcao<AbaConfigUrl | ''>(['', ...Object.values(ABA_CONFIG_URL)], '');
const abaDaUrl = (v: AbaConfigUrl | ''): AbaConfigCameras | undefined =>
  (Object.keys(ABA_CONFIG_URL) as AbaConfigCameras[]).find((k) => ABA_CONFIG_URL[k] === v);

interface CamerasTabProps {
  unidadeId: string;
  unidadeNome?: string;
}

const RESUMO_VAZIO: ResumoCameras = {
  total: 0,
  online: 0,
  offline: 0,
  armado: false,
  armado_ate: null,
  armamento_modo: 'desarmado',
  nao_lidos: 0,
  ultimo_alerta: null,
  noite: null,
  sem_sinal: [],
  comandos: { refletor: false, sirene: false },
};

/** Abaixo de `lg` o player e a lista ficam empilhados: abrir evento precisa subir até o player. */
function empilhado(): boolean {
  return typeof window.matchMedia === 'function' && !window.matchMedia('(min-width: 1024px)').matches;
}

function rolarAte(el: HTMLElement | null) {
  if (!el || !empilhado()) return;
  const parado = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView?.({ behavior: parado ? 'auto' : 'smooth', block: 'start' });
}

/**
 * Aba Câmeras do Sinóptico (NEXON-88, refeita no NEXON-108): faixa de status com
 * armamento, câmeras online e não vistos numa linha; à esquerda o player (o maior 16:9
 * que cabe) e a faixa de câmeras, à direita os eventos com filtros fixos e lista que rola.
 * No desktop a página não rola. No celular tudo empilha: status, player, faixa, eventos.
 * Comandos só com `comandar`; configuração pela engrenagem (`cadastroTecnico`/`configOperacional`).
 */
export function CamerasTab({ unidadeId, unidadeNome }: CamerasTabProps) {
  const capacidades = useUserStore((s) => s.capacidades);
  const papel = useUserStore((s) => s.papel);
  const podeComandar = capacidades.comandar;
  // Apagar evento é só do admin (a API também confere).
  const podeApagar = papel === 'admin';
  const podeCadastrar = capacidades.cadastroTecnico;
  const podeConfigurar = capacidades.configOperacional;
  const queryClient = useQueryClient();

  const cameras = useCamerasUnidade(unidadeId);
  const resumoQuery = useResumoCameras(unidadeId);
  const midia = useTokenMidia();

  const escreverUrl = useEscreverParamsUrl();
  const [cameraSelId] = useParamUrl('camera', P_CAMERA);
  const [eventoId] = useParamUrl('evento', P_EVENTO);
  const [filtro, setFiltro] = useParamUrl('filtro', P_FILTRO);
  const [somenteNaoVistos, setSomenteNaoVistos] = useParamUrl('naoVistos', P_NAO_VISTOS);
  const [escopo] = useParamUrl('escopo', P_ESCOPO);
  const [configUrl, setConfigUrl] = useParamUrl('config', P_CONFIG);
  const [modo] = useParamUrl('modo', P_MODO);
  const [diaUrl] = useParamUrl('dia', P_DIA);
  const [evDe] = useParamUrl('de', P_EV_DATA);
  const [evAte] = useParamUrl('ate', P_EV_DATA);
  const [evHoraDe] = useParamUrl('hDe', P_EV_HORA);
  const [evHoraAte] = useParamUrl('hAte', P_EV_HORA);
  const periodo = useMemo<PeriodoEventos>(
    () => ({ de: evDe, ate: evDe ? evAte : null, horaDe: evHoraDe, horaAte: evHoraAte }),
    [evDe, evAte, evHoraDe, evHoraAte],
  );
  const [horaUrl] = useParamUrl('hora', P_HORA);
  // Último evento aberto: segura o player se um filtro novo tirar o evento da lista.
  const [eventoAberto, setEventoAberto] = useState<CameraEvento | null>(null);
  const [limite, setLimite] = useState(PAGINA);
  const [confirmarSirene, setConfirmarSirene] = useState(false);
  /** Eventos esperando a confirmação para apagar (null = sem diálogo). */
  const [paraApagar, setParaApagar] = useState<CameraEvento[] | null>(null);
  const [apagadosEm, setApagadosEm] = useState(0);
  const [confirmarArmar, setConfirmarArmar] = useState(false);
  const [acionadoRecente, setAcionadoRecente] = useState<DispositivoAcionavel | null>(null);
  const playerRef = useRef<HTMLElement>(null);
  const eventosRef = useRef<HTMLElement>(null);

  const lista = cameras.data ?? [];
  const resumo = resumoQuery.data ?? RESUMO_VAZIO;
  const cameraSel = lista.find((c) => c.id === cameraSelId) ?? lista[0] ?? null;
  // Câmera filtrada na lista; id que não existe (câmera apagada, link velho) = todas.
  const cameraFiltroId =
    escopo === 'camera' ? cameraSel?.id ?? null : escopo && lista.some((c) => c.id === escopo) ? escopo : null;
  const camerasFiltro = useMemo<CameraFiltro[]>(
    () =>
      (cameras.data ?? []).map((c) => ({ id: c.id, nome: c.nome, status: c.status === 'offline' ? 'offline' : 'online', naoVistos: c.nao_lidos })),
    [cameras.data],
  );

  const eventos = useEventosCameras(
    {
      unidadeId,
      cameraId: cameraFiltroId ?? undefined,
      filtro,
      somenteNaoLidos: somenteNaoVistos,
      periodo,
      limit: limite,
    },
    lista.length > 0,
  );
  const listaEventos = eventos.data?.data ?? [];

  // Histórico (NEXON-108): dia da URL se o aparelho tem; senão o mais recente oferecido.
  const emHistorico = modo === 'historico' && !!cameraSel?.gravacao;
  const diasHistorico = diasDisponiveis(cameraSel?.gravacao);
  const diaHistorico = diaUrl && diasHistorico.includes(diaUrl) ? diaUrl : diasHistorico[0];
  const grade = useGradeCameras(unidadeId, lista);
  /** Ampliou uma câmera da grade: Esc volta para ela. */
  const veioDaGrade = useRef(false);
  const eventosDoDia = useEventosCameras({ unidadeId, cameraId: cameraSel?.id, dia: diaHistorico, limit: 100 }, emHistorico);
  // Evento da URL: o da lista carregada (ou o último aberto); fora dela, ao vivo.
  const eventoSel = eventoId
    ? listaEventos.find((e) => e.id === eventoId) ?? (eventoAberto?.id === eventoId ? eventoAberto : null)
    : null;
  const emGrade = modo === 'grade' && lista.length > 1 && !eventoSel;
  const modos: ModoPlayer[] = ['aovivo', ...(lista.length > 1 ? (['grade'] as const) : []), ...(cameraSel?.gravacao ? (['historico'] as const) : [])];
  const eventosCarregados = !!eventos.data && !eventos.isPending && !eventos.isFetching;

  // Link/F5 com evento que não está na lista: fica ao vivo e tira o id da URL.
  useEffect(() => {
    if (eventoId && !eventoSel && eventosCarregados) escreverUrl({ evento: null });
  }, [eventoId, eventoSel, eventosCarregados, escreverUrl]);

  // Trocou de unidade: volta ao estado inicial (no primeiro render vale o que veio na URL).
  const unidadeAnterior = useRef(unidadeId);
  useEffect(() => {
    if (unidadeAnterior.current === unidadeId) return;
    unidadeAnterior.current = unidadeId;
    veioDaGrade.current = false;
    escreverUrl({ camera: null, evento: null, filtro: null, naoVistos: null, escopo: null, config: null, modo: null, dia: null, hora: null });
    setEventoAberto(null);
    setLimite(PAGINA);
  }, [unidadeId, escreverUrl]);

  // Filtro novo começa da primeira página.
  useEffect(() => setLimite(PAGINA), [filtro, somenteNaoVistos, escopo]);

  useEffect(() => {
    if (!acionadoRecente) return undefined;
    const id = window.setTimeout(() => setAcionadoRecente(null), 3000);
    return () => window.clearTimeout(id);
  }, [acionadoRecente]);

  const invalidarTudo = () => queryClient.invalidateQueries({ queryKey: chavesCameras.tudo });

  const armar = useMutation({
    mutationFn: (armado: boolean) => CamerasService.armar(unidadeId, { armado }),
    onSuccess: (r) => {
      queryClient.setQueryData(chavesCameras.resumo(unidadeId), r);
      toast.success(r.armado ? 'Câmeras armadas' : 'Câmeras desarmadas');
    },
    onError: (e) => toast.error(mensagemErro(e, 'Não foi possível mudar o armamento')),
  });

  const acionar = useMutation({
    mutationFn: (dispositivo: DispositivoAcionavel) => CamerasService.acionar(unidadeId, dispositivo),
    onSuccess: (_r, dispositivo) => {
      setAcionadoRecente(dispositivo);
      toast.success(dispositivo === 'refletor' ? 'Refletores acionados' : 'Sirene acionada');
    },
    onError: (e, dispositivo) =>
      toast.error(mensagemErro(e, dispositivo === 'refletor' ? 'Não foi possível acionar os refletores' : 'Não foi possível acionar a sirene')),
  });

  const foto = useMutation({
    mutationFn: (cameraId: string) => CamerasService.foto(cameraId),
    onSuccess: () => {
      toast.success('Foto pedida. Ela aparece nos eventos em instantes.');
      window.setTimeout(() => void queryClient.invalidateQueries({ queryKey: ['cameras', 'eventos'] }), 8000);
    },
    onError: (e) => toast.error(mensagemErro(e, 'Não foi possível pedir a foto')),
  });

  const marcarLido = useMutation({
    mutationFn: (ev: CameraEvento) => CamerasService.marcarLido(ev.id),
    onMutate: (ev) => marcarLidoNoCache(queryClient, unidadeId, ev),
    onSettled: () => void invalidarTudo(),
  });

  const marcarTodos = useMutation({
    // Com câmera filtrada, só os dela (o resto da usina continua não visto).
    mutationFn: (alvo: CameraFiltro | null) =>
      CamerasService.marcarTodosLidos({ unidade_id: unidadeId, ...(alvo && { camera_id: alvo.id }) }),
    onMutate: (alvo) => marcarTodosLidosNoCache(queryClient, unidadeId, alvo?.id),
    onSuccess: (_r, alvo) => toast.success(alvo ? `Eventos marcados como vistos em ${alvo.nome}` : 'Eventos marcados como vistos'),
    onError: (e) => toast.error(mensagemErro(e, 'Não foi possível marcar como vistos')),
    onSettled: () => void invalidarTudo(),
  });

  const apagar = useMutation({
    mutationFn: (lista: CameraEvento[]) => CamerasService.excluirEventos(lista.map((e) => e.id)),
    onSuccess: (r, lista) => {
      toast.success(r.excluidos === 1 ? 'Evento apagado' : `${r.excluidos} eventos apagados`);
      if (eventoSel && lista.some((e) => e.id === eventoSel.id)) {
        setEventoAberto(null);
        escreverUrl({ evento: null });
      }
      setApagadosEm(Date.now());
      setParaApagar(null);
    },
    onError: (e) => toast.error(mensagemErro(e, 'Não foi possível apagar')),
    onSettled: () => void invalidarTudo(),
  });

  /** Escolher a câmera (faixa ou seletor) troca o player e filtra os eventos dela; os outros filtros ficam. */
  const selecionarCamera = (id: string, historico: 'push' | 'replace' = 'push') =>
    escreverUrl({ camera: id, escopo: id, evento: null, ...(modo === 'grade' && { modo: null }) }, historico);
  /** Na grade, marcar só filtra os eventos: os vídeos continuam todos na tela. */
  const marcarNaGrade = (id: string | null) => escreverUrl(id ? { camera: id, escopo: id } : { escopo: null });
  const ampliarDaGrade = (id: string) => {
    veioDaGrade.current = true;
    selecionarCamera(id);
  };
  const alternarNaGrade = (id: string) => {
    const r = grade.alternar(id);
    if (r === 'cheia') toast.info(`A grade mostra até ${MAXIMO_GRADE} câmeras. Tire uma para pôr outra.`);
    else if (r === 'ultima') toast.info('Deixe pelo menos uma câmera na grade.');
    // Saiu da grade a câmera marcada: a lista volta para todas.
    else if (id === cameraFiltroId && grade.naGrade.some((c) => c.id === id)) marcarNaGrade(null);
  };

  /**
   * Abre o evento no player (câmera do evento), marca como visto e, no celular, sobe até o player.
   * Abrir da lista cria entrada no histórico (voltar = ao vivo); ‹ › só troca a atual.
   */
  const abrirEvento = (ev: CameraEvento, historico: 'push' | 'replace' = 'push') => {
    if (emHistorico) {
      // No histórico, o evento leva a linha do tempo até a hora dele (trecho começa 10 s antes).
      const { dia, hora } = diaHoraDe(ev.inicio_em);
      const s = segundosDeHora(hora) ?? 0;
      escreverUrl({ camera: ev.camera_id, evento: null, dia, hora: horaDeSegundos(inicioDoTrecho(s)) }, historico);
      if (ehNaoLido(ev)) marcarLido.mutate(ev);
      rolarAte(playerRef.current);
      return;
    }
    setEventoAberto(ev);
    escreverUrl({ camera: ev.camera_id, evento: ev.id }, historico);
    if (ehNaoLido(ev)) marcarLido.mutate(ev);
    rolarAte(playerRef.current);
  };

  const voltarAoVivo = () => escreverUrl({ evento: null });

  const trocarModo = (m: ModoPlayer) => {
    veioDaGrade.current = false;
    if (m === 'historico') escreverUrl({ modo: 'historico', evento: null }, 'push');
    // A grade é a usina toda: começa com os eventos de todas.
    else if (m === 'grade') escreverUrl({ modo: 'grade', evento: null, escopo: null, dia: null, hora: null }, 'push');
    else escreverUrl({ modo: null, dia: null, hora: null }, 'push');
  };

  const indiceSel = eventoSel ? listaEventos.findIndex((e) => e.id === eventoSel.id) : -1;
  const eventoAnterior = indiceSel > 0 ? listaEventos[indiceSel - 1] : null;
  const eventoProximo = eventoSel ? (indiceSel >= 0 ? listaEventos[indiceSel + 1] : listaEventos[0]) ?? null : null;

  const verNaoVistos = () => {
    // O número do topo é da usina toda: a lista precisa mostrar todas as câmeras.
    escreverUrl({ filtro: null, naoVistos: '1', escopo: null });
    rolarAte(eventosRef.current);
  };

  /** Atalhos da aba (lista em `AtalhosTeclado`). Devolve se a tecla foi usada. */
  const atalho = (e: globalThis.KeyboardEvent): boolean => {
    if (lista.length === 0) return false;
    const passo = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    const linha = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    const tecla = e.key.toLowerCase();

    if (emGrade) {
      if (passo) {
        const alvo = vizinho(grade.naGrade, cameraFiltroId, passo);
        if (alvo) marcarNaGrade(alvo.id);
        return true;
      }
      if (linha) {
        const i = grade.naGrade.findIndex((c) => c.id === cameraFiltroId);
        const alvo = i < 0 ? grade.naGrade[0] : grade.naGrade[i + linha * colunasGrade(grade.naGrade.length)];
        if (alvo) marcarNaGrade(alvo.id);
        return true;
      }
      if (e.key === 'Enter' && cameraFiltroId && !(e.target as Element).closest?.('button,a')) {
        ampliarDaGrade(cameraFiltroId);
        return true;
      }
    } else if (passo) {
      if (lista.length < 2) return false;
      const alvo = vizinho(lista, cameraSel?.id, passo);
      if (alvo) selecionarCamera(alvo.id, 'replace');
      return true;
    } else if (linha) {
      const alvo = linha > 0 ? eventoProximo : eventoAnterior;
      if (!eventoSel) return false;
      if (alvo) abrirEvento(alvo, 'replace');
      return true;
    }

    if (/^[1-9]$/.test(e.key)) {
      const alvo = lista[Number(e.key) - 1];
      if (alvo) (emGrade ? ampliarDaGrade : selecionarCamera)(alvo.id);
      return !!alvo;
    }
    if (tecla === 'g' && lista.length > 1) {
      trocarModo(emGrade ? 'aovivo' : 'grade');
      return true;
    }
    if (tecla === 'f') {
      alternarTelaCheia(document.querySelector<HTMLElement>('[data-palco]'));
      return true;
    }
    if (e.key === 'Escape') {
      if (eventoSel) voltarAoVivo();
      else if (veioDaGrade.current && !emGrade) trocarModo('grade');
      else return false;
      return true;
    }
    return false;
  };
  const atalhoRef = useRef(atalho);
  atalhoRef.current = atalho;
  useEffect(() => {
    // Na janela: vale logo que a aba abre, sem precisar clicar no vídeo antes, e em tela cheia.
    const aoTeclar = (e: globalThis.KeyboardEvent) => {
      if (atalhoLiberado(e) && atalhoRef.current(e)) e.preventDefault();
    };
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  }, []);

  // Configuração: aberta = `?config=<aba>`; sem aba pedida abre na primeira permitida.
  const abaConfig = abaDaUrl(configUrl);
  const abrirConfig = (aba?: AbaConfigCameras) =>
    setConfigUrl(ABA_CONFIG_URL[aba ?? (podeCadastrar ? 'cameras' : 'unidade')], { historico: 'push' });

  if (cameras.isPending || (resumoQuery.isPending && !resumoQuery.isError)) {
    return <CamerasSkeleton />;
  }

  if (cameras.isError) {
    return (
      <div role="alert" className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <p className="text-sm text-muted-foreground">{mensagemErro(cameras.error, 'Não foi possível carregar as câmeras.')}</p>
        <Button type="button" variant="outline" size="sm" onClick={() => void cameras.refetch()}>
          <RefreshCw aria-hidden />
          Tentar de novo
        </Button>
      </div>
    );
  }

  const noite = textoNoite(resumo);
  const podeAbrirConfig = podeCadastrar || podeConfigurar;
  const semCameras = lista.length === 0;

  return (
    // Desktop (lg+): a aba ocupa a altura que sobra da janela e a página não rola; o player
    // encolhe para caber e só a lista de eventos (vertical) e a faixa de câmeras (lateral)
    // rolam. A rolagem daqui só aparece em janela muito baixa (nada fica cortado).
    // Celular: tudo empilha e esta caixa rola (status, player, faixa, eventos).
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden">
      <header className="flex shrink-0 flex-wrap items-center gap-x-6 gap-y-2.5 border-b border-border px-3 py-3 sm:px-4 lg:py-2.5">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-5 gap-y-1.5">
          <h1 className="text-xl font-bold leading-tight">Câmeras</h1>
          {!semCameras && (
            <>
              <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
                {resumo.armado ? (
                  <Shield className="h-[18px] w-[18px] text-nexon-verde" aria-hidden />
                ) : (
                  <ShieldOff className="h-[18px] w-[18px] text-muted-foreground" aria-hidden />
                )}
                {textoArmamento(resumo)}
              </span>
              <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
                <span aria-hidden className={cn('h-2 w-2 rounded-full', resumo.offline > 0 ? 'bg-amber-500' : 'bg-nexon-verde')} />
                <span>
                  {resumo.online} de {resumo.total} online
                  {resumo.offline > 0 && <span className="text-amber-600 dark:text-amber-400"> · {resumo.offline} sem sinal</span>}
                </span>
              </span>
              {resumo.nao_lidos > 0 && (
                <button
                  type="button"
                  onClick={verNaoVistos}
                  className={cn('inline-flex items-center gap-1.5 rounded-md text-sm font-medium text-foreground mouse:hover:underline', FOCO)}
                >
                  <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-red-500 px-1.5 text-xs font-semibold text-white tabular-nums">
                    {resumo.nao_lidos > 99 ? '99+' : resumo.nao_lidos}
                  </span>
                  {resumo.nao_lidos === 1 ? 'não visto' : 'não vistos'}
                </button>
              )}
              {noite && <span className="text-sm text-muted-foreground">{noite}</span>}
            </>
          )}
        </div>

        <div role="group" aria-label="Comandos" className="flex shrink-0 flex-wrap items-center gap-2">
          {podeComandar && resumo.comandos.refletor && (
            <BotaoComando
              rotulo="Refletores"
              icone={Lightbulb}
              pressionado={acionadoRecente === 'refletor'}
              ocupado={acionar.isPending && acionar.variables === 'refletor'}
              onClick={() => acionar.mutate('refletor')}
            />
          )}
          {podeComandar && resumo.comandos.sirene && (
            <BotaoComando
              rotulo="Sirene"
              icone={Siren}
              pressionado={acionadoRecente === 'sirene'}
              ocupado={acionar.isPending && acionar.variables === 'sirene'}
              onClick={() => setConfirmarSirene(true)}
            />
          )}
          {podeComandar && !semCameras && (
            <Button
              type="button"
              variant={resumo.armado ? 'outline' : 'default'}
              className="h-10 gap-2 text-sm touch:h-11"
              disabled={armar.isPending}
              onClick={() => setConfirmarArmar(true)}
            >
              {armar.isPending ? (
                <Loader2 className="h-[18px] w-[18px] animate-spin" aria-hidden />
              ) : resumo.armado ? (
                <ShieldOff className="h-[18px] w-[18px]" aria-hidden />
              ) : (
                <Shield className="h-[18px] w-[18px]" aria-hidden />
              )}
              {resumo.armado ? 'Desarmar' : 'Armar'}
            </Button>
          )}
          {!semCameras && <AtalhosTeclado />}
          {podeAbrirConfig && <BotaoComando rotulo="Configurar câmeras" icone={Settings} onClick={() => abrirConfig()} />}
        </div>
      </header>

      {semCameras ? (
        <div className="p-3 sm:p-4">
          <TutorialCameras
            unidadeId={unidadeId}
            unidadeNome={unidadeNome}
            podeCadastrar={podeCadastrar}
            podeConfigurar={podeConfigurar}
            onAbrirConfig={abrirConfig}
          />
        </div>
      ) : (
        <>
        {podeCadastrar && <AvisoCamerasNovas unidadeId={unidadeId} onAdicionar={() => abrirConfig('cameras')} />}
        <div className="grid gap-3 p-3 sm:p-4 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1fr)_380px] lg:grid-rows-[minmax(0,1fr)] xl:grid-cols-[minmax(0,1fr)_420px] 2xl:grid-cols-[minmax(0,1fr)_460px]">
          <div className="flex min-w-0 flex-col gap-3 lg:min-h-0">
            {emGrade ? (
              <GradeAoVivo
                ref={playerRef}
                cameras={grade.naGrade}
                totalCameras={lista.length}
                marcadaId={cameraFiltroId}
                onMarcar={marcarNaGrade}
                onAmpliar={ampliarDaGrade}
                onTirar={alternarNaGrade}
                onTodas={grade.porTodas}
                modos={modos}
                onModo={trocarModo}
                urlMidia={midia.url}
              />
            ) : (
            <PainelCamera
              ref={playerRef}
              camera={cameraSel}
              evento={eventoSel}
              onVoltarAoVivo={voltarAoVivo}
              onEventoAnterior={eventoAnterior ? () => abrirEvento(eventoAnterior, 'replace') : undefined}
              onEventoProximo={eventoProximo ? () => abrirEvento(eventoProximo, 'replace') : undefined}
              urlMidia={midia.url}
              podeComandar={podeComandar}
              onFoto={() => cameraSel && foto.mutate(cameraSel.id)}
              fotoPendente={foto.isPending}
              onApagarEvento={podeApagar ? (ev) => setParaApagar([ev]) : undefined}
              modo={emHistorico ? 'historico' : 'aovivo'}
              modos={modos}
              onModo={trocarModo}
              onCameraAnterior={lista.length > 1 ? () => selecionarCamera(vizinho(lista, cameraSel?.id, -1)!.id, 'replace') : undefined}
              onCameraProxima={lista.length > 1 ? () => selecionarCamera(vizinho(lista, cameraSel?.id, 1)!.id, 'replace') : undefined}
              rotuloVoltar={modo === 'grade' ? 'Voltar à grade' : undefined}
              historico={
                emHistorico && cameraSel ? (
                  <HistoricoCamera
                    camera={cameraSel}
                    eventos={eventosDoDia.data?.data ?? []}
                    dias={diasHistorico}
                    dia={diaHistorico}
                    hora={horaUrl}
                    onDia={(d) => escreverUrl({ dia: d, hora: null })}
                    onTrecho={(d, h) => escreverUrl({ dia: d, hora: h })}
                    urlMidia={midia.url}
                  />
                ) : undefined
              }
            />
            )}
            {/* uma câmera só: a faixa não tem o que trocar */}
            {lista.length > 1 && (
              <GradeCameras
                cameras={lista}
                selecionadaId={cameraSel?.id ?? null}
                onSelecionar={emGrade ? alternarNaGrade : selecionarCamera}
                naGrade={emGrade ? grade.naGrade.map((c) => c.id) : undefined}
                urlMidia={midia.url}
              />
            )}
          </div>

          <PainelEventos
            ref={eventosRef}
            className="min-h-[420px] lg:min-h-0"
            eventos={eventos}
            filtro={filtro}
            onFiltro={setFiltro}
            somenteNaoVistos={somenteNaoVistos}
            onSomenteNaoVistos={setSomenteNaoVistos}
            cameras={camerasFiltro}
            cameraFiltro={cameraFiltroId}
            onCameraFiltro={(id) => (id && !emGrade ? selecionarCamera(id) : marcarNaGrade(id))}
            cameraPlayerId={cameraSel?.id ?? null}
            naoVistos={resumo.nao_lidos}
            eventoSelId={eventoSel?.id ?? null}
            onAbrirEvento={(ev) => abrirEvento(ev)}
            onMarcarTodos={() => marcarTodos.mutate(camerasFiltro.find((c) => c.id === cameraFiltroId) ?? null)}
            marcandoTodos={marcarTodos.isPending}
            onMostrarMais={() => setLimite((l) => l + PAGINA)}
            urlMidia={midia.url}
            onApagar={podeApagar ? setParaApagar : undefined}
            periodo={periodo}
            onPeriodo={(p) => escreverUrl({ de: p.de, ate: p.de ? p.ate : null, hDe: p.horaDe, hAte: p.horaAte, evento: null })}
            apagadosEm={apagadosEm}
          />
        </div>
        </>
      )}

      <AlertDialog open={!!paraApagar} onOpenChange={(aberto) => !aberto && !apagar.isPending && setParaApagar(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {paraApagar?.length === 1 ? 'Apagar este evento?' : `Apagar ${paraApagar?.length ?? 0} eventos?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {paraApagar?.length === 1 ? 'A foto e o vídeo do evento' : 'As fotos e os vídeos desses eventos'} somem para todos os usuários e
              não dá para recuperar. Se precisar guardar, baixe antes.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={apagar.isPending}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-[color-mix(in_srgb,var(--destructive)_90%,transparent)]"
              disabled={apagar.isPending}
              onClick={(e) => {
                e.preventDefault();
                if (paraApagar) apagar.mutate(paraApagar);
              }}
            >
              {apagar.isPending ? 'Apagando…' : 'Apagar'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmarArmar} onOpenChange={setConfirmarArmar}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{resumo.armado ? 'Desarmar as câmeras?' : 'Armar as câmeras?'}</AlertDialogTitle>
            <AlertDialogDescription>
              {resumo.armado
                ? 'O vídeo continua, mas nada que aparecer nas câmeras gera alerta até você armar de novo.'
                : 'O que aparecer nas câmeras passa a gerar alerta, até você desarmar.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => armar.mutate(!resumo.armado)}>{resumo.armado ? 'Desarmar' : 'Armar'}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmarSirene} onOpenChange={setConfirmarSirene}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Acionar a sirene?</AlertDialogTitle>
            <AlertDialogDescription>
              A sirene toca agora na usina{unidadeNome ? ` ${unidadeNome}` : ''}. Use só quando houver invasão confirmada.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => acionar.mutate('sirene')}>Acionar sirene</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {podeAbrirConfig && (
        <ConfigCamerasSheet
          unidadeId={unidadeId}
          unidadeNome={unidadeNome}
          aberto={!!abaConfig}
          abaInicial={abaConfig}
          onAba={(aba) => setConfigUrl(ABA_CONFIG_URL[aba])}
          onFechar={() => setConfigUrl('')}
        />
      )}
    </div>
  );
}

/** Botão redondo de comando (refletor, sirene, configurar), com dica no hover. */
function BotaoComando({
  rotulo,
  icone: Icone,
  pressionado,
  ocupado,
  onClick,
}: {
  rotulo: string;
  icone: LucideIcon;
  pressionado?: boolean;
  ocupado?: boolean;
  onClick: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={rotulo}
          aria-pressed={pressionado}
          aria-busy={ocupado || undefined}
          disabled={ocupado}
          onClick={onClick}
          className={cn(
            'flex h-10 w-10 items-center justify-center rounded-full border transition-colors disabled:opacity-60 touch:h-11 touch:w-11',
            pressionado ? ITEM_ATIVO : 'border-border bg-card text-foreground mouse:hover:bg-muted',
            FOCO,
          )}
        >
          {ocupado ? <Loader2 className="h-[18px] w-[18px] animate-spin" aria-hidden /> : <Icone className="h-[18px] w-[18px]" aria-hidden />}
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{rotulo}</TooltipContent>
    </Tooltip>
  );
}
