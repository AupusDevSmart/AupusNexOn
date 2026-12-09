import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from '@/core/hooks/use-toast';
import { ContasApi, mensagemDoErro } from '../api';
import type { ContaDetalhe, ContaResumo } from '../types';

/** Contas que o usuário enxerga: todas para a equipe Aupus, só a dele para o gestor. */
export function useContas(ativo = true) {
  const [contas, setContas] = useState<ContaResumo[]>([]);
  const [carregando, setCarregando] = useState(ativo);
  const [erro, setErro] = useState<string | null>(null);
  const requisicao = useRef(0);

  const carregar = useCallback(async () => {
    const minha = ++requisicao.current;
    setCarregando(true);
    setErro(null);
    try {
      const lista = await ContasApi.listar();
      if (minha === requisicao.current) setContas(lista);
    } catch (e) {
      if (minha === requisicao.current) {
        setErro(mensagemDoErro(e, 'Não foi possível carregar os proprietários.'));
        toast({
          title: 'Não foi possível carregar os proprietários',
          description: mensagemDoErro(e, 'Tente de novo em instantes.'),
          variant: 'destructive',
        });
      }
    } finally {
      if (minha === requisicao.current) setCarregando(false);
    }
  }, []);

  useEffect(() => {
    if (ativo) void carregar();
  }, [ativo, carregar]);

  return { contas, carregando, erro, recarregar: carregar };
}

/** Uma conta com plantas e membros (`GET /contas/:id`). */
export function useContaDetalhe(contaId: string | null) {
  const [detalhe, setDetalhe] = useState<ContaDetalhe | null>(null);
  const [carregando, setCarregando] = useState(!!contaId);
  const [erro, setErro] = useState<string | null>(null);
  const requisicao = useRef(0);

  const carregar = useCallback(async () => {
    if (!contaId) return;
    const minha = ++requisicao.current;
    setCarregando(true);
    setErro(null);
    try {
      const d = await ContasApi.detalhe(contaId);
      if (minha === requisicao.current) setDetalhe(d);
    } catch (e) {
      if (minha === requisicao.current) {
        setDetalhe(null);
        setErro(mensagemDoErro(e, 'Não foi possível carregar o proprietário.'));
      }
    } finally {
      if (minha === requisicao.current) setCarregando(false);
    }
  }, [contaId]);

  useEffect(() => {
    setDetalhe(null);
    void carregar();
  }, [carregar]);

  return { detalhe, setDetalhe, carregando, erro, recarregar: carregar };
}
