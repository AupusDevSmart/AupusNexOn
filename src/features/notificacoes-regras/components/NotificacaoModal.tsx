import { useEffect, useMemo, useState } from 'react';
import { Loader2, Search } from 'lucide-react';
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
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { classeTom } from '@/core/components/common/padrao';
import { toast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { formatApiError } from '@/utils/api-error';
import {
  NotificacoesService,
  type CanalNotificacao,
  type EquipamentoOpcao,
  type EventoNotificacao,
  type Notificacao,
  type OrigemOperacao,
} from '@/services/regras-notificacao.services';
import { CANAIS, EVENTOS, ORIGENS, textoCanais, textoOrigens } from '../constants';
import { agruparPorPlanta, buscar, daLista, definirEvento, marcaGeral, paraLista, type Selecao } from '../selecao';
import { EventosDoEquipamento } from './EventosDoEquipamento';
import { QuemRecebe } from './QuemRecebe';
import { Opcao, Seletor } from './Seletor';

interface Props {
  isOpen: boolean;
  /** Vazia = nova. */
  notificacao?: Notificacao | null;
  onClose: () => void;
  onSuccess: () => void;
}

interface Form {
  nome: string;
  canais: CanalNotificacao[];
  origens: OrigemOperacao[];
  papeis: string[];
  usuario_ids: string[];
  ativo: boolean;
}

const VAZIO: Form = { nome: '', canais: ['push'], origens: ORIGENS.map((o) => o.value), papeis: [], usuario_ids: [], ativo: true };

export function NotificacaoModal({ isOpen, notificacao, onClose, onSuccess }: Props) {
  const [container, setContainer] = useState<HTMLElement | null>(null);
  const [form, setForm] = useState<Form>(VAZIO);
  const [selecao, setSelecao] = useState<Selecao>({});
  /** Eventos que os próximos equipamentos marcados já recebem (o atalho da lista geral). */
  const [gerais, setGerais] = useState<EventoNotificacao[]>([]);
  const [opcoes, setOpcoes] = useState<EquipamentoOpcao[] | null>(null);
  const [erroOpcoes, setErroOpcoes] = useState<string | null>(null);
  const [busca, setBusca] = useState('');
  const [ocupado, setOcupado] = useState<'salvando' | 'excluindo' | null>(null);
  const [confirmarExclusao, setConfirmarExclusao] = useState(false);

  const carregar = () => {
    setOpcoes(null);
    setErroOpcoes(null);
    NotificacoesService.equipamentos(notificacao?.id)
      .then((lista) => {
        // Ponto que saiu do cadastro do equipamento sai da seleção também.
        const validos = new Map(lista.map((e) => [e.id, new Set(e.pontos.map((p) => p.codigo))]));
        setSelecao((s) => Object.fromEntries(Object.entries(s).map(([id, pontos]) => [id, pontos.filter((c) => validos.get(id)?.has(c))])));
        setOpcoes(lista);
      })
      .catch((e) => setErroOpcoes(formatApiError(e)));
  };

  useEffect(() => {
    if (!isOpen) return;
    setForm(
      notificacao
        ? { nome: notificacao.nome, canais: notificacao.canais, origens: notificacao.origens ?? VAZIO.origens, papeis: notificacao.papeis, usuario_ids: notificacao.usuario_ids, ativo: notificacao.ativo }
        : VAZIO,
    );
    setSelecao(daLista(notificacao?.itens ?? []));
    setGerais(notificacao?.eventos ?? []);
    setBusca('');
    carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, notificacao]);

  const set = (v: Partial<Form>) => setForm((f) => ({ ...f, ...v }));

  // Na edição, as plantas já usadas vêm primeiro; marcar não muda a ordem na mão da pessoa.
  const ordenados = useMemo(() => {
    const usadas = new Set((notificacao?.equipamentos ?? []).map((e) => e.planta_id));
    return [...(opcoes ?? [])].sort((a, b) => Number(usadas.has(b.planta_id)) - Number(usadas.has(a.planta_id)));
  }, [opcoes, notificacao]);
  const plantas = useMemo(() => agruparPorPlanta(buscar(ordenados, busca)), [ordenados, busca]);
  const escolhidos = useMemo(() => ordenados.filter((e) => selecao[e.id]), [ordenados, selecao]);
  const idsEscolhidos = useMemo(() => escolhidos.map((e) => e.id), [escolhidos]);

  const estadoGeral = (ev: EventoNotificacao) => (escolhidos.length ? marcaGeral(escolhidos, selecao, ev) : gerais.includes(ev));

  const marcarEquipamento = (eq: EquipamentoOpcao, v: boolean) =>
    setSelecao((s) => {
      const novo = { ...s };
      if (v) novo[eq.id] = gerais.reduce<string[]>((m, ev) => definirEvento(eq, ev, m, true), []);
      else delete novo[eq.id];
      return novo;
    });

  const marcarGeral = (ev: EventoNotificacao, v: boolean) => {
    setGerais((g) => (v ? [...new Set([...g, ev])] : g.filter((x) => x !== ev)));
    setSelecao((s) => ({ ...s, ...Object.fromEntries(escolhidos.map((eq) => [eq.id, definirEvento(eq, ev, s[eq.id] ?? [], v)])) }));
  };

  const resumoGeral = () => {
    const com = EVENTOS.filter((e) => estadoGeral(e.value));
    if (!com.length) return '';
    return com.length > 1 ? `${com[0].label} + ${com.length - 1}` : com[0].label;
  };

  const semEvento = escolhidos.find((e) => !selecao[e.id]?.length);
  const comOperacao = escolhidos.some((e) => e.pontos.some((p) => (p.evento === 'comando' || p.evento === 'estado') && selecao[e.id]?.includes(p.codigo)));
  const falta = !form.nome.trim()
    ? 'Dê um nome para a notificação'
    : !escolhidos.length
      ? 'Escolha ao menos um equipamento'
      : semEvento
        ? `Escolha os eventos de ${semEvento.nome}`
        : !form.canais.length
          ? 'Escolha ao menos um canal'
          : comOperacao && !form.origens.length
            ? 'Escolha a origem da operação'
            : !form.papeis.length && !form.usuario_ids.length
              ? 'Escolha quem recebe'
              : null;

  const salvar = async () => {
    if (falta) {
      toast({ title: falta, variant: 'destructive' });
      return;
    }
    setOcupado('salvando');
    try {
      const itens = paraLista(Object.fromEntries(idsEscolhidos.map((id) => [id, selecao[id]])));
      // Sem origem escolhida e sem operação: vai como todas.
      const dto = { ...form, origens: form.origens.length ? form.origens : VAZIO.origens, nome: form.nome.trim(), itens };
      if (notificacao) await NotificacoesService.update(notificacao.id, dto);
      else await NotificacoesService.create(dto);
      toast({ title: notificacao ? 'Notificação salva' : 'Notificação criada' });
      onSuccess();
      onClose();
    } catch (e) {
      toast({ title: 'Não foi possível salvar', description: formatApiError(e), variant: 'destructive' });
    } finally {
      setOcupado(null);
    }
  };

  const excluir = async () => {
    if (!notificacao) return;
    setOcupado('excluindo');
    try {
      await NotificacoesService.remove(notificacao.id);
      toast({ title: 'Notificação excluída' });
      setConfirmarExclusao(false);
      onSuccess();
      onClose();
    } catch (e) {
      toast({ title: 'Não foi possível excluir', description: formatApiError(e), variant: 'destructive' });
    } finally {
      setOcupado(null);
    }
  };

  return (
    <>
      <Dialog open={isOpen} onOpenChange={(o) => !o && !ocupado && onClose()}>
        <DialogContent ref={setContainer} className="gap-0 overflow-hidden p-0 sm:max-w-xl">
          <DialogHeader className="border-b px-4 py-4 pr-12 sm:px-6">
            <DialogTitle>{notificacao ? 'Editar notificação' : 'Nova notificação'}</DialogTitle>
            <DialogDescription className="sr-only">Equipamentos, eventos, canais e quem recebe.</DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-5 sm:px-6">
            <div className="space-y-2">
              <Label htmlFor="notificacao-nome">Nome</Label>
              <Input
                id="notificacao-nome"
                value={form.nome}
                maxLength={100}
                placeholder="Ex.: Falhas da UFV Aupus II"
                onChange={(e) => set({ nome: e.target.value })}
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-baseline justify-between gap-2">
                <Label htmlFor="notificacao-busca">Equipamentos</Label>
                <span className="text-xs tabular-nums text-muted-foreground" aria-live="polite">
                  {escolhidos.length} {escolhidos.length === 1 ? 'selecionado' : 'selecionados'}
                </span>
              </div>
              <div className="overflow-hidden rounded-md border">
                <div className="relative border-b">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                  <Input
                    id="notificacao-busca"
                    value={busca}
                    onChange={(e) => setBusca(e.target.value)}
                    placeholder="Buscar planta, instalação ou equipamento"
                    className="rounded-none border-0 pl-9 focus-visible:ring-inset focus-visible:ring-offset-0"
                  />
                </div>
                <div className="h-72 overflow-y-auto overscroll-contain sm:h-80">
                  {erroOpcoes ? (
                    <div className="flex h-full flex-col items-center justify-center gap-3 p-4 text-center text-sm text-muted-foreground">
                      {erroOpcoes}
                      <button type="button" className="btn-minimal-outline" onClick={carregar}>
                        Tentar de novo
                      </button>
                    </div>
                  ) : !opcoes ? (
                    <div className="space-y-2 p-3" aria-busy="true">
                      {Array.from({ length: 5 }, (_, i) => (
                        <Skeleton key={i} className="h-10 w-full" />
                      ))}
                    </div>
                  ) : !plantas.length ? (
                    <p className="flex h-full items-center justify-center p-4 text-center text-sm text-muted-foreground">
                      {busca ? 'Nada encontrado com essa busca.' : 'Você ainda não tem equipamentos.'}
                    </p>
                  ) : (
                    plantas.map((g) => (
                      <section key={g.id} aria-label={g.nome}>
                        <h3 className="sticky top-0 z-[1] border-b bg-muted px-3 py-1.5 text-xs font-medium text-muted-foreground">{g.nome}</h3>
                        {g.equipamentos.map((eq) => {
                          const marcado = !!selecao[eq.id];
                          const semPontos = !eq.pontos.length && !marcado;
                          return (
                            <div key={eq.id} className="flex items-center gap-2 border-b pr-2 last:border-b-0">
                              <label
                                className={cn(
                                  'flex min-h-12 min-w-0 flex-1 items-center gap-3 py-1.5 pl-3',
                                  semPontos ? 'cursor-not-allowed text-muted-foreground' : 'cursor-pointer',
                                )}
                              >
                                <Checkbox checked={marcado} disabled={semPontos} onCheckedChange={(v) => marcarEquipamento(eq, v === true)} />
                                <span className="min-w-0">
                                  <span className="block truncate text-sm">{eq.nome}</span>
                                  <span className="block truncate text-xs text-muted-foreground">{eq.unidade ?? eq.tipo}</span>
                                  {semPontos && (
                                    <span className="block text-xs text-muted-foreground">Sem ponto marcado. Marque em Editar equipamento, no unifilar.</span>
                                  )}
                                </span>
                              </label>
                              {marcado && (
                                <EventosDoEquipamento
                                  equipamento={eq}
                                  marcados={selecao[eq.id]}
                                  onChange={(pontos) => setSelecao((s) => ({ ...s, [eq.id]: pontos }))}
                                  container={container}
                                />
                              )}
                            </div>
                          );
                        })}
                      </section>
                    ))
                  )}
                </div>
              </div>
            </div>

            <div className="grid gap-5 sm:grid-cols-2 sm:gap-4">
              <div className="min-w-0 space-y-2">
                <Label htmlFor="notificacao-eventos">Eventos</Label>
                <Seletor id="notificacao-eventos" container={container} resumo={resumoGeral() || 'Escolha os eventos'} vazio={!resumoGeral()}>
                  <p className="px-2 pb-1 pt-1.5 text-xs text-muted-foreground">Marca em todos os equipamentos selecionados.</p>
                  {EVENTOS.map((ev) => {
                    const marca = estadoGeral(ev.value);
                    return (
                      <Opcao
                        key={ev.value}
                        marcado={marca ?? false}
                        desabilitado={marca === null}
                        nota={marca === null ? 'Os selecionados não têm este evento' : undefined}
                        onMarcar={(v) => marcarGeral(ev.value, v)}
                      >
                        <span className="inline-flex items-center gap-2">
                          <span className={cn('h-2 w-2 rounded-full', classeTom(ev.tom), 'nx-tom-ponto')} aria-hidden />
                          {ev.label}
                        </span>
                      </Opcao>
                    );
                  })}
                </Seletor>
              </div>
              <div className="min-w-0 space-y-2">
                <Label htmlFor="notificacao-canais">Canais</Label>
                <Seletor id="notificacao-canais" container={container} resumo={textoCanais(form.canais) || 'Escolha os canais'} vazio={!form.canais.length}>
                  {CANAIS.map((c) => (
                    <Opcao
                      key={c.value}
                      marcado={form.canais.includes(c.value)}
                      onMarcar={(v) => set({ canais: v ? [...form.canais, c.value] : form.canais.filter((x) => x !== c.value) })}
                    >
                      {c.label}
                    </Opcao>
                  ))}
                </Seletor>
              </div>
            </div>

            {comOperacao && (
              <div className="space-y-2">
                <Label htmlFor="notificacao-origem">Origem da operação</Label>
                <Seletor id="notificacao-origem" container={container} resumo={textoOrigens(form.origens) || 'Escolha a origem'} vazio={!form.origens.length}>
                  {ORIGENS.map((o) => (
                    <Opcao
                      key={o.value}
                      marcado={form.origens.includes(o.value)}
                      onMarcar={(v) => set({ origens: v ? [...form.origens, o.value] : form.origens.filter((x) => x !== o.value) })}
                    >
                      {o.label}
                    </Opcao>
                  ))}
                </Seletor>
                <p className="text-xs text-muted-foreground">Comando avisa duas vezes: no envio e no retorno.</p>
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="notificacao-quem">Quem recebe</Label>
              <QuemRecebe
                key={notificacao?.id ?? 'nova'}
                equipamentoIds={idsEscolhidos}
                papeis={form.papeis}
                usuarioIds={form.usuario_ids}
                salvos={notificacao?.usuarios ?? []}
                onChange={set}
                container={container}
              />
            </div>

            {notificacao && (
              <button
                type="button"
                className="rounded text-sm text-destructive underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch:min-h-11"
                onClick={() => setConfirmarExclusao(true)}
                disabled={!!ocupado}
              >
                Excluir notificação
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 border-t px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6">
            <label className="mr-auto flex cursor-pointer items-center gap-2.5 text-sm">
              <Switch checked={form.ativo} onCheckedChange={(v) => set({ ativo: v })} />
              Ativa
            </label>
            <button type="button" className="btn-minimal-outline" onClick={onClose} disabled={!!ocupado}>
              Cancelar
            </button>
            <button type="button" className="btn-minimal-primary" onClick={salvar} disabled={!!ocupado || !opcoes}>
              {ocupado === 'salvando' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {notificacao ? 'Salvar' : 'Criar notificação'}
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmarExclusao} onOpenChange={(o) => !o && !ocupado && setConfirmarExclusao(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir notificação?</AlertDialogTitle>
            <AlertDialogDescription>"{notificacao?.nome}" deixa de avisar as pessoas dela.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={!!ocupado}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                excluir();
              }}
              disabled={!!ocupado}
            >
              {ocupado === 'excluindo' ? 'Excluindo…' : 'Excluir'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
