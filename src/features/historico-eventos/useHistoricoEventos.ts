import { useCallback, useEffect, useRef, useState } from 'react';
import {
  historicoEventosService, type EventoHistorico, type ResumoEventos,
} from '@/services/historico-eventos.services';
import { reaproveitar } from './historico';

/** Recarga automática enquanto o modal/tela está aberto. */
export const INTERVALO_HISTORICO_MS = 30_000;
const LIMITE_API = 100;

interface Opcoes {
  /** Um equipamento (modal); sem ele, a tela geral. */
  equipamentoId?: string;
  /** Quantos eventos por página ("Ver mais" traz mais esse tanto). */
  porPagina: number;
  /** Mudar este número força recarregar (ex.: depois de um comando enviado do modal). */
  recarga?: number;
  intervaloMs?: number;
}

/**
 * Lista do Histórico de eventos com "Ver mais" pelo cursor `proximo` da API.
 * A recarga (abrir, depois de comando, a cada 30 s) relê a mesma quantidade que já está na tela
 * (até 100); passando disso, as linhas mais antigas já carregadas ficam abaixo das relidas.
 * Assim quem abriu "Ver mais" não perde as linhas a cada atualização.
 */
export function useHistoricoEventos({ equipamentoId, porPagina, recarga = 0, intervaloMs = INTERVALO_HISTORICO_MS }: Opcoes) {
  const [eventos, setEventos] = useState<EventoHistorico[] | null>(null);
  const [proximo, setProximo] = useState<string | null>(null);
  const [erro, setErro] = useState(false);
  const [atualizando, setAtualizando] = useState(false);
  const [carregandoMais, setCarregandoMais] = useState(false);

  const vivo = useRef(true);
  const qtd = useRef(0);
  /** Espelho do que está na tela, para a recarga juntar com as páginas antigas. */
  const lista = useRef<{ eventos: EventoHistorico[]; proximo: string | null }>({ eventos: [], proximo: null });

  const aplicar = useCallback((evs: EventoHistorico[], prox: string | null) => {
    // Mesmos objetos para o que não mudou: linha memorizada não redesenha; nada mudou = sem render.
    const final = reaproveitar(lista.current.eventos, evs);
    lista.current = { eventos: final, proximo: prox };
    qtd.current = final.length;
    setEventos(final);
    setProximo(prox);
  }, []);
  /** Cada recarga ganha um número; resposta de recarga/página velha é descartada. */
  const geracao = useRef(0);

  useEffect(() => {
    vivo.current = true;
    return () => { vivo.current = false; };
  }, []);

  const carregar = useCallback(async () => {
    const minha = ++geracao.current;
    setAtualizando(true);
    try {
      const limit = Math.min(LIMITE_API, Math.max(porPagina, qtd.current));
      const r = await historicoEventosService.listar({ equipamentoId, limit });
      if (!vivo.current || minha !== geracao.current) return;
      const antes = lista.current;
      const corte = r.proximo ? Date.parse(r.proximo) : NaN;
      if (antes.eventos.length > limit && !Number.isNaN(corte)) {
        // Tinha mais na tela do que cabe numa leitura: mantém as antigas abaixo do corte.
        const ids = new Set(r.eventos.map((e) => e.id));
        const resto = antes.eventos.filter((e) => !ids.has(e.id) && Date.parse(e.em) < corte);
        aplicar([...r.eventos, ...resto], resto.length ? antes.proximo : r.proximo);
      } else {
        aplicar(r.eventos, r.proximo);
      }
      setErro(false);
    } catch {
      // Falha numa recarga com a lista na tela: mantém o que está lá.
      if (vivo.current && minha === geracao.current) setErro(true);
    } finally {
      if (vivo.current && minha === geracao.current) setAtualizando(false);
    }
  }, [equipamentoId, porPagina, aplicar]);

  const verMais = useCallback(async () => {
    if (!proximo || carregandoMais) return;
    const base = geracao.current;
    setCarregandoMais(true);
    try {
      const r = await historicoEventosService.listar({ equipamentoId, ate: proximo, limit: porPagina });
      if (!vivo.current || base !== geracao.current) return;
      const atual = lista.current.eventos;
      const vistos = new Set(atual.map((e) => e.id));
      aplicar([...atual, ...r.eventos.filter((e) => !vistos.has(e.id))], r.proximo);
    } catch {
      if (vivo.current) setErro(true);
    } finally {
      if (vivo.current) setCarregandoMais(false);
    }
  }, [equipamentoId, porPagina, proximo, carregandoMais, aplicar]);

  // Equipamento novo: começa do zero.
  useEffect(() => {
    qtd.current = 0;
    lista.current = { eventos: [], proximo: null };
    setEventos(null);
    setProximo(null);
    setErro(false);
  }, [equipamentoId]);

  // Abrir e cada pedido de recarga (comando enviado do modal).
  useEffect(() => { void carregar(); }, [carregar, recarga]);

  // A cada 30 s enquanto aberto; aba escondida não busca.
  useEffect(() => {
    if (!intervaloMs) return;
    const t = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void carregar();
    }, intervaloMs);
    return () => window.clearInterval(t);
  }, [carregar, intervaloMs]);

  return { eventos, proximo, erro, atualizando, carregandoMais, carregar, verMais };
}

/**
 * Os quatro números da tela geral (`/historico-eventos/resumo`), relidos junto com a lista.
 * `null` enquanto carrega; numa falha de recarga mantém os últimos números.
 */
export function useResumoEventos(intervaloMs = INTERVALO_HISTORICO_MS) {
  const [resumo, setResumo] = useState<ResumoEventos | null>(null);
  const [erro, setErro] = useState(false);

  useEffect(() => {
    let ctrl: AbortController | null = null;
    const ler = () => {
      ctrl?.abort();
      const meu = new AbortController();
      ctrl = meu;
      historicoEventosService.resumo(meu.signal)
        .then((r) => { if (!meu.signal.aborted) { setResumo(r); setErro(false); } })
        .catch(() => { if (!meu.signal.aborted) setErro(true); });
    };
    ler();
    const t = intervaloMs
      ? window.setInterval(() => {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
        ler();
      }, intervaloMs)
      : undefined;
    return () => { ctrl?.abort(); if (t) window.clearInterval(t); };
  }, [intervaloMs]);

  return { resumo, erro };
}
