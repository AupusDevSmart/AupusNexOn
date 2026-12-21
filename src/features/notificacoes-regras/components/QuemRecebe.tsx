import { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { formatApiError } from '@/utils/api-error';
import { NotificacoesService, type DestinatariosOpcoes, type Notificacao } from '@/services/regras-notificacao.services';
import { GRUPOS } from '../constants';
import { grupoMarcado, resumoDestinatarios } from '../selecao';
import { Opcao, Seletor } from './Seletor';

interface Props {
  equipamentoIds: string[];
  papeis: string[];
  usuarioIds: string[];
  salvos: Notificacao['usuarios'];
  onChange: (v: { papeis?: string[]; usuario_ids?: string[] }) => void;
  container: HTMLElement | null;
}

const semAcento = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Grupos e pessoas com acesso aos equipamentos escolhidos. */
export function QuemRecebe({ equipamentoIds, papeis, usuarioIds, salvos, onChange, container }: Props) {
  const [opcoes, setOpcoes] = useState<DestinatariosOpcoes | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [busca, setBusca] = useState('');
  const nomes = useRef(new Map<string, string>());
  const chave = [...equipamentoIds].sort().join(',');

  useEffect(() => {
    if (!chave) {
      setOpcoes(null);
      setErro(null);
      setCarregando(false);
      return;
    }
    let vivo = true;
    setCarregando(true);
    const espera = setTimeout(() => {
      NotificacoesService.destinatarios(chave.split(','))
        .then((r) => {
          if (!vivo) return;
          r.pessoas.forEach((p) => nomes.current.set(p.id, p.nome));
          setOpcoes(r);
          setErro(null);
        })
        .catch((e) => vivo && setErro(formatApiError(e)))
        .finally(() => vivo && setCarregando(false));
    }, 300);
    return () => {
      vivo = false;
      clearTimeout(espera);
    };
  }, [chave]);

  const pessoas = opcoes?.pessoas ?? [];
  // Grupo já marcado continua na lista mesmo sem ninguém com acesso, para dar para desmarcar.
  const grupos = [
    ...(opcoes?.grupos ?? []),
    ...GRUPOS.filter((g) => !opcoes?.grupos.some((o) => o.id === g.id) && g.papeis.some((p) => papeis.includes(p))).map((g) => ({ ...g, total: 0 })),
  ];
  const semAcesso = opcoes ? usuarioIds.filter((id) => !pessoas.some((p) => p.id === id)) : [];
  const nome = (id: string) => nomes.current.get(id) ?? salvos.find((u) => u.id === id)?.nome ?? 'Usuário removido';
  const resumo = resumoDestinatarios(papeis, usuarioIds.map(nome), grupos.length ? grupos : undefined);
  const visiveis = pessoas.filter((p) => semAcento(`${p.nome} ${p.rotulo_papel}`).includes(semAcento(busca.trim())));
  const todos = grupos.length > 0 && grupos.every((g) => grupoMarcado(papeis, g.papeis));
  const algum = grupos.some((g) => g.papeis.some((p) => papeis.includes(p)));

  const marcarPapeis = (lista: string[], v: boolean) =>
    onChange({ papeis: v ? [...new Set([...papeis, ...lista])] : papeis.filter((p) => !lista.includes(p)) });
  const marcarPessoa = (id: string, v: boolean) => onChange({ usuario_ids: v ? [...usuarioIds, id] : usuarioIds.filter((u) => u !== id) });

  return (
    <Seletor
      id="notificacao-quem"
      container={container}
      resumo={resumo || (equipamentoIds.length ? 'Escolha grupos ou pessoas' : 'Escolha os equipamentos primeiro')}
      vazio={!resumo}
      desabilitado={!equipamentoIds.length}
    >
      {!opcoes ? (
        <div className="flex items-center gap-2 p-3 text-sm text-muted-foreground">
          {carregando && <Loader2 className="h-4 w-4 animate-spin" />}
          {erro ?? 'Buscando quem tem acesso…'}
        </div>
      ) : (
        <div aria-busy={carregando}>
          {erro && <p className="px-2 py-1.5 text-xs text-destructive">{erro}</p>}
          <p className="px-2 pb-1 pt-1.5 text-xs font-medium text-muted-foreground">Grupos</p>
          {grupos.length > 1 && (
            <Opcao marcado={todos ? true : algum ? 'indeterminate' : false} onMarcar={(v) => marcarPapeis(grupos.flatMap((g) => g.papeis), v)}>
              Todos
            </Opcao>
          )}
          {grupos.map((g) => (
            <Opcao
              key={g.id}
              marcado={grupoMarcado(papeis, g.papeis) ? true : g.papeis.some((p) => papeis.includes(p)) ? 'indeterminate' : false}
              onMarcar={(v) => marcarPapeis(g.papeis, v)}
              lado={g.total ? `${g.total} ${g.total === 1 ? 'pessoa' : 'pessoas'}` : 'ninguém com acesso'}
            >
              {g.rotulo}
            </Opcao>
          ))}
          <p className="mt-1 border-t px-2 pb-1 pt-2.5 text-xs font-medium text-muted-foreground">Pessoas</p>
          {pessoas.length > 8 && (
            <div className="px-1 pb-1">
              <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar pessoa" aria-label="Buscar pessoa" className="h-9" />
            </div>
          )}
          {visiveis.map((p) => {
            const peloGrupo = papeis.includes(p.papel);
            return (
              <Opcao
                key={p.id}
                marcado={peloGrupo || usuarioIds.includes(p.id)}
                desabilitado={peloGrupo && !usuarioIds.includes(p.id)}
                onMarcar={(v) => marcarPessoa(p.id, v)}
                lado={p.rotulo_papel}
                nota={
                  p.equipamentos < equipamentoIds.length ? `Recebe de ${p.equipamentos} dos ${equipamentoIds.length} equipamentos` : undefined
                }
              >
                {p.nome}
              </Opcao>
            );
          })}
          {semAcesso.map((id) => (
            <Opcao key={id} marcado onMarcar={(v) => marcarPessoa(id, v)} nota="Sem acesso a estes equipamentos: não recebe">
              {nome(id)}
            </Opcao>
          ))}
          {!visiveis.length && !semAcesso.length && (
            <p className="px-2 py-2 text-sm text-muted-foreground">{busca ? 'Ninguém com esse nome.' : 'Ninguém tem acesso a estes equipamentos.'}</p>
          )}
        </div>
      )}
    </Seletor>
  );
}
