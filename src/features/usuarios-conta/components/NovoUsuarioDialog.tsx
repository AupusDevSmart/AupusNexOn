import { useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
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
  }, [aberto, papelInicial, opcoes, comCarregador]);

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

  const salvar = async () => {
    const erro = problema();
    if (erro) {
      toast({ title: erro, variant: 'destructive' });
      return;
    }
    const corpo: NovoMembroDto = {
      nome: form.nome.trim(),
      email: form.email.trim().toLowerCase(),
      telefone: normalizarTelefone(form.telefone) || undefined,
      papel,
    };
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
      <DialogContent className="w-full max-w-[calc(100vw-2rem)] sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Novo usuário</DialogTitle>
          <DialogDescription>A pessoa recebe a senha de acesso no e-mail informado.</DialogDescription>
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

          {papel === 'admin' && (
            <div className="space-y-2">
              <Label>Plantas que ele administra</Label>
              {plantas.length === 0 ? (
                <p className="text-sm text-muted-foreground">Esta conta ainda não tem plantas.</p>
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
          <button type="button" className="btn-minimal-primary" onClick={() => void salvar()} disabled={salvando || opcoes.length === 0}>
            {salvando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {papel === 'operador' ? 'Salvar e liberar acesso' : 'Cadastrar'}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
