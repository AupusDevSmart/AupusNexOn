import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Loader2, UserCheck } from 'lucide-react';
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

/** Cadastro de Administrador, Operador ou Morador direto na conta (ADR 0008). */
export function NovoUsuarioDialog({ aberto, contaId, podeCadastrar, plantas, papelInicial, onFechar, onCriado }: Props) {
  const [papel, setPapel] = useState<PapelNovoMembro>(podeCadastrar[0] ?? 'operador');
  const [form, setForm] = useState(vazio);
  const [salvando, setSalvando] = useState(false);
  /** Usuário que já existe com o e-mail digitado (NEXON-224). */
  const [existente, setExistente] = useState<UsuarioPorEmail | null>(null);
  /** A pessoa escolheu adicionar o usuário existente (dados preenchidos). */
  const [adicionando, setAdicionando] = useState(false);
  const [confirmarDados, setConfirmarDados] = useState(false);
  const set = <K extends keyof typeof vazio>(k: K, v: (typeof vazio)[K]) => setForm((f) => ({ ...f, [k]: v }));

  const comCarregador = useMemo(() => plantas.filter((p) => p.carregador), [plantas]);
  const opcoes = useMemo(
    () => podeCadastrar.filter((p) => p !== 'morador' || comCarregador.length > 0),
    [podeCadastrar, comCarregador],
  );

  useEffect(() => {
    if (!aberto) return;
    setForm({ ...vazio, plantaMorador: comCarregador.length === 1 ? comCarregador[0].id : '' });
    setPapel(papelInicial && opcoes.includes(papelInicial) ? papelInicial : opcoes[0] ?? 'operador');
    setExistente(null);
    setAdicionando(false);
    setConfirmarDados(false);
  }, [aberto, papelInicial, opcoes, comCarregador]);

  // E-mail digitado: procura se já existe usuário com ele (espera a pessoa parar de digitar).
  const emailDigitado = form.email.trim().toLowerCase();
  useEffect(() => {
    setExistente(null);
    setAdicionando(false);
    if (!aberto || !EMAIL_OK.test(emailDigitado)) return;
    let vivo = true;
    const t = setTimeout(() => {
      ContasApi.buscarPorEmail(contaId, emailDigitado)
        .then((r) => vivo && setExistente(r?.existe ? r : null))
        .catch(() => vivo && setExistente(null));
    }, 500);
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [aberto, contaId, emailDigitado]);

  const adicionarExistente = () => {
    if (!existente?.podeAdicionar) return;
    setForm((f) => ({ ...f, nome: existente.nome ?? f.nome, telefone: existente.telefone ?? '' }));
    if (existente.papel) setPapel(existente.papel);
    setAdicionando(true);
  };

  /** Nome ou telefone diferentes do cadastro que já existe. */
  const dadosMudados =
    adicionando &&
    !!existente &&
    (form.nome.trim() !== (existente.nome ?? '').trim() ||
      (normalizarTelefone(form.telefone) || '') !== (normalizarTelefone(existente.telefone ?? '') || ''));
  const bloqueado = !!existente && !existente.podeAdicionar;

  const plantaMorador = comCarregador.find((p) => p.id === form.plantaMorador);

  const problema = (): string | null => {
    if (!form.nome.trim()) return 'Informe o nome.';
    if (!EMAIL_OK.test(form.email.trim())) return 'Informe um e-mail válido.';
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
    if (bloqueado) {
      toast({ title: existente?.motivo ?? 'Este e-mail já tem usuário no NexON.', variant: 'destructive' });
      return;
    }
    if (existente && !adicionando) {
      toast({ title: 'Este e-mail já tem usuário no NexON', description: 'Clique em «Adicionar» para usar o cadastro que já existe.', variant: 'destructive' });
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
        title: 'Não foi possível cadastrar',
        description: mensagemDoErro(e, 'Confira os dados e tente de novo.'),
        variant: 'destructive',
      });
    } finally {
      setSalvando(false);
    }
  };

  const alternarPlanta = (id: string) =>
    set('plantaIds', form.plantaIds.includes(id) ? form.plantaIds.filter((p) => p !== id) : [...form.plantaIds, id]);

  return (
    <Dialog open={aberto} onOpenChange={(o) => !o && !salvando && onFechar()}>
      <DialogContent className="w-full max-w-[calc(100vw-2rem)] sm:max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{adicionando ? 'Adicionar usuário existente' : 'Novo usuário'}</DialogTitle>
          <DialogDescription>
            {adicionando
              ? 'Ele continua com a mesma senha e passa a ter acesso também a este proprietário.'
              : 'A pessoa recebe a senha de acesso no e-mail informado.'}
          </DialogDescription>
        </DialogHeader>

        <fieldset disabled={salvando} className="space-y-5 min-w-0">
          <div className="space-y-2">
            <Label>Papel</Label>
            <div role="radiogroup" className="grid gap-2">
              {opcoes.map((p) => (
                <button
                  key={p}
                  type="button"
                  role="radio"
                  aria-checked={papel === p}
                  disabled={adicionando && p !== papel}
                  onClick={() => setPapel(p)}
                  className={`rounded-md border px-3 py-2 text-left transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                    papel === p ? 'border-primary bg-primary/10' : 'border-border hover:bg-muted/50'
                  }`}
                >
                  <span className="block text-sm font-medium">{ROTULO_PAPEL_CONTA[p]}</span>
                  <span className="block text-xs text-muted-foreground">{EXPLICACAO_PAPEL[p]}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="novo-nome">Nome</Label>
            <Input id="novo-nome" value={form.nome} maxLength={150} onChange={(e) => set('nome', e.target.value)} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="novo-email">E-mail</Label>
              <Input id="novo-email" type="email" inputMode="email" autoComplete="off" value={form.email} onChange={(e) => set('email', e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="novo-telefone">Telefone (opcional)</Label>
              <TelefoneInput id="novo-telefone" value={form.telefone} onChange={(v) => set('telefone', v)} />
            </div>
          </div>

          {existente && !adicionando && (
            <div role="status" className="rounded-md border border-primary/40 bg-primary/5 p-3 space-y-2">
              <p className="flex items-start gap-2 text-sm">
                <UserCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <span>
                  Já existe um usuário com este e-mail no sistema{existente.nome ? ': ' : ''}
                  {existente.nome && <strong>{existente.nome}</strong>}
                  {existente.outrosProprietarios ? ` (em ${existente.outrosProprietarios} outro${existente.outrosProprietarios > 1 ? 's' : ''} proprietário${existente.outrosProprietarios > 1 ? 's' : ''})` : ''}.
                  {existente.podeAdicionar ? ' Quer adicioná-lo aqui?' : ''}
                </span>
              </p>
              {existente.podeAdicionar ? (
                <button type="button" className="btn-minimal-primary" onClick={adicionarExistente}>
                  Adicionar e preencher os dados
                </button>
              ) : (
                <p className="text-xs text-muted-foreground">{existente.motivo}</p>
              )}
            </div>
          )}

          {dadosMudados && (
            <p role="alert" className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
              <span>
                Você mudou os dados de {existente?.nome}. O cadastro é um só: a mudança vale também para as outras plantas em que ele já está.
              </span>
            </p>
          )}

          {papel === 'admin' && (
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

          {papel === 'morador' && (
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

          {papel === 'operador' && (
            <p className="text-xs text-muted-foreground">
              Depois de salvar, você escolhe as plantas, instalações e equipamentos que ele pode usar.
            </p>
          )}
        </fieldset>

        <DialogFooter className="gap-2">
          <button type="button" className="btn-minimal-outline" onClick={onFechar} disabled={salvando}>
            Cancelar
          </button>
          <button type="button" className="btn-minimal-primary" onClick={() => void salvar()} disabled={salvando || opcoes.length === 0 || bloqueado}>
            {salvando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {papel === 'operador' ? (adicionando ? 'Adicionar e liberar acesso' : 'Salvar e liberar acesso') : adicionando ? 'Adicionar' : 'Cadastrar'}
          </button>
        </DialogFooter>
      </DialogContent>

      <AlertDialog open={confirmarDados} onOpenChange={setConfirmarDados}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Alterar os dados em todas as plantas?</AlertDialogTitle>
            <AlertDialogDescription>
              {existente?.nome} já está em outro{(existente?.outrosProprietarios ?? 0) > 1 ? 's' : ''} proprietário
              {(existente?.outrosProprietarios ?? 0) > 1 ? 's' : ''}. Ao continuar, o nome e o telefone mudam também nas outras plantas em que ele está. Quer prosseguir?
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
