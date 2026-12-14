import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Loader2, Pencil, UserPlus } from 'lucide-react';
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
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { TelefoneInput } from '@/components/ui/input-documento';
import { erroTelefone, normalizarTelefone } from '@/lib/documentos';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from '@/core/hooks/use-toast';
import { ContasApi, mensagemDoErro } from '../api';
import {
  EXPLICACAO_PAPEL,
  ROTULO_PAPEL_CONTA,
  type NovoMembroDto,
  type NovoMembroResposta,
  type PapelNovoMembro,
  type PlantaDaConta,
  type UsuarioPorEmail,
} from '../types';

const SEM_INSTALACAO = '__sem';
const EMAIL_OK = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const ROTULO_PAPEL_ATUAL: Record<NonNullable<UsuarioPorEmail['papelAtual']>, string> = {
  proprietario: 'Proprietário',
  admin: 'Administrador',
  operador: 'Operador',
  morador: 'Morador',
};

interface Props {
  aberto: boolean;
  contaId: string;
  podeCadastrar: PapelNovoMembro[];
  plantas: PlantaDaConta[];
  /** Papel já escolhido (a aba de onde se abriu), se puder ser cadastrado. */
  papelInicial?: PapelNovoMembro;
  onFechar: () => void;
  onCriado: (r: NovoMembroResposta & { nome: string; email: string }) => void;
}

const vazio = { nome: '', email: '', telefone: '', plantaIds: [] as string[], plantaMorador: '', unidade: SEM_INSTALACAO, apartamento: '', validade: '' };

/** O que a busca pelo e-mail achou. */
type Busca =
  | { tipo: 'nada' }
  | { tipo: 'buscando' }
  | { tipo: 'novo' }
  | { tipo: 'existente'; u: UsuarioPorEmail; papeis: PapelNovoMembro[] }
  | { tipo: 'bloqueado'; motivo: string; jaNaConta: boolean };

const iniciais = (nome?: string) =>
  (nome ?? '?')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('') || '?';

/**
 * Adicionar Administrador, Operador ou Morador na conta (ADR 0008). Começa pelo
 * e-mail: se a pessoa já usa o NexON (NEXON-224), o cadastro dela vem pronto e
 * ela só ganha acesso a este proprietário; se não, é um cadastro novo com senha
 * por e-mail.
 */
export function NovoUsuarioDialog({ aberto, contaId, podeCadastrar, plantas, papelInicial, onFechar, onCriado }: Props) {
  const [papel, setPapel] = useState<PapelNovoMembro>(podeCadastrar[0] ?? 'operador');
  const [form, setForm] = useState(vazio);
  const [salvando, setSalvando] = useState(false);
  const [busca, setBusca] = useState<Busca>({ tipo: 'nada' });
  /** Corrigindo nome/telefone de quem já existe (muda em todos os proprietários dele). */
  const [corrigindo, setCorrigindo] = useState(false);
  const [confirmarDados, setConfirmarDados] = useState(false);
  const set = <K extends keyof typeof vazio>(k: K, v: (typeof vazio)[K]) => setForm((f) => ({ ...f, [k]: v }));

  const comCarregador = useMemo(() => plantas.filter((p) => p.carregador), [plantas]);
  const opcoes = useMemo(
    () => podeCadastrar.filter((p) => p !== 'morador' || comCarregador.length > 0),
    [podeCadastrar, comCarregador],
  );
  const papelPadrao = papelInicial && opcoes.includes(papelInicial) ? papelInicial : opcoes[0] ?? 'operador';

  useEffect(() => {
    if (!aberto) return;
    setForm({ ...vazio, plantaMorador: comCarregador.length === 1 ? comCarregador[0].id : '' });
    setPapel(papelPadrao);
    setBusca({ tipo: 'nada' });
    setCorrigindo(false);
    setConfirmarDados(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberto]);

  // Procura o e-mail quando a pessoa para de digitar.
  const emailDigitado = form.email.trim().toLowerCase();
  useEffect(() => {
    setCorrigindo(false);
    // Trocou o e-mail depois de achar alguém: os dados dele não valem para o e-mail novo.
    if (busca.tipo === 'existente') setForm((f) => ({ ...f, nome: '', telefone: '' }));
    if (!aberto || !EMAIL_OK.test(emailDigitado)) {
      setBusca({ tipo: 'nada' });
      return;
    }
    setBusca({ tipo: 'buscando' });
    let vivo = true;
    const t = setTimeout(() => {
      ContasApi.buscarPorEmail(contaId, emailDigitado)
        .then((r) => {
          if (!vivo) return;
          if (!r?.existe) {
            setBusca({ tipo: 'novo' });
            setPapel((p) => (opcoes.includes(p) ? p : papelPadrao));
            return;
          }
          const papeis = (r.papeis ?? (r.papel ? [r.papel] : [])).filter((p) => opcoes.includes(p));
          if (!r.podeAdicionar || !papeis.length) {
            const motivo = r.motivo ?? (r.papeis?.includes('morador') ? 'Este proprietário não tem planta com carregador.' : 'Este e-mail não pode ser adicionado aqui.');
            setBusca({ tipo: 'bloqueado', motivo, jaNaConta: !!r.jaNaConta });
            return;
          }
          setBusca({ tipo: 'existente', u: r, papeis });
          setPapel(papeis[0]);
          setForm((f) => ({ ...f, nome: r.nome ?? '', telefone: r.telefone ?? '' }));
        })
        // Busca falhou: segue como cadastro normal; a API ainda confere o e-mail ao salvar.
        .catch(() => vivo && setBusca({ tipo: 'novo' }));
    }, 450);
    return () => {
      vivo = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberto, contaId, emailDigitado]);

  const existente = busca.tipo === 'existente' ? busca.u : null;
  const bloqueado = busca.tipo === 'bloqueado';
  const papeisVisiveis = busca.tipo === 'existente' ? busca.papeis : opcoes;
  const plantaMorador = comCarregador.find((p) => p.id === form.plantaMorador);

  /** Nome ou telefone diferentes do cadastro que já existe. */
  const dadosMudados =
    !!existente &&
    (form.nome.trim() !== (existente.nome ?? '').trim() ||
      (normalizarTelefone(form.telefone) || '') !== (normalizarTelefone(existente.telefone ?? '') || ''));

  const problema = (): string | null => {
    if (!EMAIL_OK.test(form.email.trim())) return 'Informe um e-mail válido.';
    if (bloqueado) return busca.motivo;
    if (busca.tipo === 'buscando') return 'Aguarde: conferindo o e-mail.';
    if (!form.nome.trim()) return 'Informe o nome.';
    const erroTel = erroTelefone(form.telefone);
    if (erroTel) return erroTel + '.';
    if (papel === 'admin' && form.plantaIds.length === 0) return 'Escolha ao menos uma planta para o administrador.';
    if (papel === 'morador' && !form.plantaMorador) return 'Escolha a planta do carregador.';
    return null;
  };

  const salvar = async (aceitouDados = false) => {
    const erro = problema();
    if (erro) {
      toast({ title: erro, variant: 'destructive' });
      return;
    }
    if (dadosMudados && !aceitouDados) {
      setConfirmarDados(true);
      return;
    }
    const corpo: NovoMembroDto = {
      nome: form.nome.trim(),
      email: form.email.trim().toLowerCase(),
      telefone: normalizarTelefone(form.telefone) || undefined,
      papel,
    };
    if (dadosMudados && aceitouDados) corpo.atualizarDados = true;
    if (papel === 'admin') corpo.plantaIds = form.plantaIds;
    if (papel === 'morador') {
      corpo.morador = {
        plantaId: form.plantaMorador,
        unidadeId: form.unidade !== SEM_INSTALACAO ? form.unidade : undefined,
        apartamento: form.apartamento.trim() || undefined,
        validade: form.validade || undefined,
      };
    }
    setSalvando(true);
    try {
      const r = await ContasApi.criarMembro(contaId, corpo);
      onCriado({ ...r, papel: r?.papel ?? papel, nome: corpo.nome, email: corpo.email });
    } catch (e) {
      toast({
        title: existente ? 'Não foi possível adicionar' : 'Não foi possível cadastrar',
        description: mensagemDoErro(e, 'Confira os dados e tente de novo.'),
        variant: 'destructive',
      });
    } finally {
      setSalvando(false);
    }
  };

  const desfazerCorrecao = () => {
    if (existente) setForm((f) => ({ ...f, nome: existente.nome ?? '', telefone: existente.telefone ?? '' }));
    setCorrigindo(false);
  };

  const alternarPlanta = (id: string) =>
    set('plantaIds', form.plantaIds.includes(id) ? form.plantaIds.filter((p) => p !== id) : [...form.plantaIds, id]);

  const outros = existente?.outrosProprietarios ?? 0;
  const rotuloBotao = existente
    ? papel === 'operador'
      ? 'Adicionar e liberar acesso'
      : 'Adicionar ao proprietário'
    : papel === 'operador'
      ? 'Cadastrar e liberar acesso'
      : 'Cadastrar e enviar senha';

  const camposNomeTelefone = (
    <>
      <div className="space-y-2">
        <Label htmlFor="novo-nome">Nome</Label>
        <Input id="novo-nome" value={form.nome} maxLength={150} onChange={(e) => set('nome', e.target.value)} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="novo-telefone">Telefone (opcional)</Label>
        <TelefoneInput id="novo-telefone" value={form.telefone} onChange={(v) => set('telefone', v)} />
      </div>
    </>
  );

  return (
    <Dialog open={aberto} onOpenChange={(o) => !o && !salvando && onFechar()}>
      <DialogContent className="w-full max-w-[calc(100vw-2rem)] sm:max-w-lg overflow-y-auto max-h-[90dvh]">
        <DialogHeader>
          <DialogTitle>Adicionar usuário</DialogTitle>
          <DialogDescription>Comece pelo e-mail. Se a pessoa já usa o NexON, o cadastro dela vem pronto.</DialogDescription>
        </DialogHeader>

        <fieldset disabled={salvando} className="space-y-5 min-w-0">
          <div className="space-y-2">
            <Label htmlFor="novo-email">E-mail</Label>
            <div className="relative">
              <Input
                id="novo-email"
                type="email"
                inputMode="email"
                autoComplete="off"
                autoFocus
                placeholder="nome@empresa.com.br"
                value={form.email}
                aria-describedby="novo-email-status"
                onChange={(e) => set('email', e.target.value)}
                className="pr-9"
              />
              {busca.tipo === 'buscando' && (
                <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" aria-hidden />
              )}
            </div>
            <p id="novo-email-status" aria-live="polite" className="min-h-4 text-xs text-muted-foreground">
              {busca.tipo === 'buscando' && 'Conferindo se este e-mail já usa o NexON…'}
              {busca.tipo === 'novo' && 'E-mail novo no NexON: a pessoa recebe a senha de acesso neste e-mail.'}
            </p>
          </div>

          {existente && (
            <div className="rounded-lg border border-primary/40 bg-primary/5 p-4 space-y-3">
              <div className="flex items-start gap-3 min-w-0">
                <span
                  aria-hidden
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/15 text-sm font-semibold text-primary"
                >
                  {iniciais(existente.nome)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{existente.nome}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {existente.email}
                    {existente.telefone ? ` · ${existente.telefone}` : ''}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Já usa o NexON
                    {existente.papelAtual ? ` como ${ROTULO_PAPEL_ATUAL[existente.papelAtual]}` : ''}
                    {outros ? ` em ${outros} proprietário${outros > 1 ? 's' : ''}` : ''}. Entra aqui com o mesmo e-mail e senha.
                  </p>
                </div>
                {!corrigindo && (
                  <button
                    type="button"
                    onClick={() => setCorrigindo(true)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Corrigir dados
                  </button>
                )}
              </div>

              {corrigindo && (
                <div className="space-y-4 border-t border-primary/20 pt-3">
                  <div className="grid gap-4 sm:grid-cols-2">{camposNomeTelefone}</div>
                  <div className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" aria-hidden />
                    <span className="flex-1">
                      O cadastro é um só: o que você mudar aqui vale também nas outras plantas em que {existente.nome?.split(' ')[0]} já está.
                    </span>
                  </div>
                  <button type="button" onClick={desfazerCorrecao} className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground">
                    Manter os dados atuais
                  </button>
                </div>
              )}
            </div>
          )}

          {bloqueado && (
            <div role="status" className="flex items-start gap-3 rounded-lg border border-border bg-muted/40 p-4 text-sm">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" aria-hidden />
              <div className="space-y-1">
                <p className="font-medium">{busca.jaNaConta ? 'Este usuário já está aqui' : 'Este e-mail já usa o NexON'}</p>
                <p className="text-xs text-muted-foreground">{busca.motivo}</p>
              </div>
            </div>
          )}

          {!existente && !bloqueado && <div className="grid gap-4 sm:grid-cols-2">{camposNomeTelefone}</div>}

          {!bloqueado && (
            <div className="space-y-2">
              <Label>{existente ? 'Entra neste proprietário como' : 'Papel'}</Label>
              {existente && papeisVisiveis.length === 1 ? (
                <div className="rounded-md border border-border px-3 py-2">
                  <span className="block text-sm font-medium">{ROTULO_PAPEL_CONTA[papel]}</span>
                  <span className="block text-xs text-muted-foreground">{EXPLICACAO_PAPEL[papel]}</span>
                </div>
              ) : (
                <div role="radiogroup" className="grid gap-2">
                  {papeisVisiveis.map((p) => (
                    <button
                      key={p}
                      type="button"
                      role="radio"
                      aria-checked={papel === p}
                      onClick={() => setPapel(p)}
                      className={`rounded-md border px-3 py-2 text-left transition-colors ${
                        papel === p ? 'border-primary bg-primary/10' : 'border-border hover:bg-muted/50'
                      }`}
                    >
                      <span className="block text-sm font-medium">{ROTULO_PAPEL_CONTA[p]}</span>
                      <span className="block text-xs text-muted-foreground">{EXPLICACAO_PAPEL[p]}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {!bloqueado && papel === 'admin' && (
            <div className="space-y-2">
              <Label>Plantas que ele administra</Label>
              {plantas.length === 0 ? (
                <p className="text-sm text-muted-foreground">Este proprietário ainda não tem plantas.</p>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2 max-h-48 overflow-y-auto">
                  {plantas.map((p) => (
                    <label key={p.id} className="flex items-center gap-2 text-sm cursor-pointer min-w-0">
                      <Checkbox checked={form.plantaIds.includes(p.id)} onCheckedChange={() => alternarPlanta(p.id)} />
                      <span className="truncate">{p.nome}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}

          {!bloqueado && papel === 'morador' && (
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2 min-w-0">
                  <Label>Planta do carregador</Label>
                  <Select value={form.plantaMorador} onValueChange={(v) => setForm((f) => ({ ...f, plantaMorador: v, unidade: SEM_INSTALACAO }))}>
                    <SelectTrigger>
                      <SelectValue placeholder="Escolha a planta" />
                    </SelectTrigger>
                    <SelectContent>
                      {comCarregador.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2 min-w-0">
                  <Label>Instalação (opcional)</Label>
                  <Select value={form.unidade} onValueChange={(v) => set('unidade', v)} disabled={!plantaMorador}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={SEM_INSTALACAO}>Qualquer instalação</SelectItem>
                      {(plantaMorador?.unidades ?? []).map((u) => (
                        <SelectItem key={u.id} value={u.id}>
                          {u.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="novo-apto">Apartamento (opcional)</Label>
                  <Input id="novo-apto" value={form.apartamento} maxLength={30} placeholder="Ex.: 302 B" onChange={(e) => set('apartamento', e.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="novo-validade">Válido até (opcional)</Label>
                  <Input id="novo-validade" type="date" value={form.validade} onChange={(e) => set('validade', e.target.value)} />
                </div>
              </div>
            </div>
          )}

          {!bloqueado && papel === 'operador' && (
            <p className="text-xs text-muted-foreground">
              Depois de salvar, você escolhe as plantas, instalações e equipamentos que ele pode usar aqui.
            </p>
          )}
        </fieldset>

        <DialogFooter className="gap-2">
          <button type="button" className="btn-minimal-outline" onClick={onFechar} disabled={salvando}>
            {bloqueado ? 'Fechar' : 'Cancelar'}
          </button>
          {!bloqueado && (
            <button
              type="button"
              className="btn-minimal-primary"
              onClick={() => void salvar()}
              disabled={salvando || opcoes.length === 0 || busca.tipo === 'buscando'}
            >
              {salvando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : existente && <UserPlus className="mr-2 h-4 w-4" />}
              {rotuloBotao}
            </button>
          )}
        </DialogFooter>
      </DialogContent>

      <AlertDialog open={confirmarDados} onOpenChange={setConfirmarDados}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Alterar os dados em todas as plantas?</AlertDialogTitle>
            <AlertDialogDescription>
              {existente?.nome} já usa o NexON{outros ? ` em ${outros} proprietário${outros > 1 ? 's' : ''}` : ''}. O nome e o telefone mudam também nas
              outras plantas em que ele está. Quer prosseguir?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Voltar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmarDados(false);
                void salvar(true);
              }}
            >
              Sim, alterar e adicionar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  );
}
