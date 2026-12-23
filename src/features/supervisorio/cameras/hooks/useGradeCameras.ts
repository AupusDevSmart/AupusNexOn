import { useState } from 'react';
import type { Camera } from '../types';

/** Cada câmera na grade é um vídeo a mais saindo da internet da usina. */
export const MAXIMO_GRADE = 9;
/** Primeira vez: 4 câmeras; quem quiser mais, põe. */
const INICIAL_GRADE = 4;

const chave = (unidadeId: string) => `nexon:cameras:grade:${unidadeId}`;

function ler(unidadeId: string): string[] {
  try {
    const v: unknown = JSON.parse(window.localStorage.getItem(chave(unidadeId)) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Câmeras da grade ao vivo, lembradas neste navegador por usina, na ordem da faixa. */
export function useGradeCameras(unidadeId: string, cameras: Camera[]) {
  const [salvo, setSalvo] = useState(() => ({ unidadeId, ids: ler(unidadeId) }));
  const ids = salvo.unidadeId === unidadeId ? salvo.ids : ler(unidadeId);
  const escolhidas = cameras.filter((c) => ids.includes(c.id)).slice(0, MAXIMO_GRADE);
  const naGrade = escolhidas.length > 0 ? escolhidas : cameras.slice(0, INICIAL_GRADE);

  const guardar = (novos: string[]) => {
    setSalvo({ unidadeId, ids: novos });
    try {
      window.localStorage.setItem(chave(unidadeId), JSON.stringify(novos));
    } catch {
      // Navegador sem armazenamento: a escolha vale até sair da tela.
    }
  };

  /** Põe ou tira; devolve `cheia`/`ultima` quando não dá. */
  const alternar = (id: string): 'ok' | 'cheia' | 'ultima' => {
    const atuais = naGrade.map((c) => c.id);
    if (atuais.includes(id)) {
      if (atuais.length === 1) return 'ultima';
      guardar(atuais.filter((x) => x !== id));
      return 'ok';
    }
    if (atuais.length >= MAXIMO_GRADE) return 'cheia';
    guardar([...atuais, id]);
    return 'ok';
  };

  const porTodas = () => guardar(cameras.slice(0, MAXIMO_GRADE).map((c) => c.id));

  return { naGrade, alternar, porTodas };
}
