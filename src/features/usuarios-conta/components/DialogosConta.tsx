import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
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
import { Input } from '@/components/ui/input';
import { CpfCnpjInput } from '@/components/ui/input-documento';
import { erroCpfCnpj, somenteDigitos } from '@/lib/documentos';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { toast } from '@/core/hooks/use-toast';
import { ContasApi, mensagemDoErro } from '../api';
import type { ContaDetalhe, MembroDaConta, PlantaDaConta } from '../types';

const classeDialog = 'w-full max-w-[calc(100vw-2rem)] sm:max-w-md max-h-[90vh] overflow-y-auto';

/** Nome e CPF/CNPJ da conta (só o super usuário ou a equipe Aupus). */
export function EditarContaDialog({
  conta,
  onFechar,
  onSalvo,
}: {
  conta: ContaDetalhe['conta'] | null;
  onFechar: () => void;
  onSalvo: (d: ContaDetalhe) => void;
}) {
  const [nome, setNome] = useState('');
  const [documento, setDocumento] = useState('');
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (!conta) return;
    setNome(conta.nome ?? '');
    setDocumento(conta.documento ?? '');
  }, [conta]);

  const salvar = async () => {
    if (!conta) return;
    if (!nome.trim()) {
      toast({ title: 'Informe o nome.', variant: 'destructive' });
      return;
    }
    const erroDoc = erroCpfCnpj(documento);
    if (erroDoc) {
      toast({ title: erroDoc, variant: 'destructive' });
      return;
    }
    setSalvando(true);
    try {
      const d = await ContasApi.atualizar(conta.id, { nome: nome.trim(), documento: somenteDigitos(documento) || null });
      toast({ title: 'Proprietário atualizado' });
      onSalvo(d);
    } catch (e) {
      toast({ title: 'Não foi possível salvar', description: mensagemDoErro(e, 'Tente de novo.'), variant: 'destructive' });
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Dialog open={!!conta} onOpenChange={(o) => !o && !salvando && onFechar()}>
      <DialogContent className={classeDialog}>
        <DialogHeader>
          <DialogTitle>Editar proprietário</DialogTitle>
          <DialogDescription>O nome aparece para todos os usuários deste proprietário.</DialogDescription>
        </DialogHeader>
        <fieldset disabled={salvando} className="space-y-4 min-w-0">
          <div className="space-y-2">
            <Label htmlFor="conta-nome">Nome</Label>
            <Input id="conta-nome" value={nome} maxLength={150} placeholder="Ex.: Fazenda Boa Vista" onChange={(e) => setNome(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="conta-doc">CPF/CNPJ (opcional)</Label>
            <CpfCnpjInput id="conta-doc" value={documento} onChange={setDocumento} />
          </div>
        </fieldset>
        <DialogFooter className="gap-2">
          <button type="button" className="btn-minimal-outline" onClick={onFechar} disabled={salvando}>
            Cancelar
          </button>
          <button type="button" className="btn-minimal-primary" onClick={() => void salvar()} disabled={salvando}>
            {salvando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Salvar
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Plantas que um Administrador da conta administra. */
export function PlantasAdminDialog({
  contaId,
  membro,
  plantas,
  onFechar,
  onSalvo,
}: {
  contaId: string;
  membro: MembroDaConta | null;
  plantas: PlantaDaConta[];
  onFechar: () => void;
  onSalvo: () => void;
}) {
  const [marcadas, setMarcadas] = useState<string[]>([]);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (membro) setMarcadas(membro.plantas);
  }, [membro]);

  const alternar = (id: string) => setMarcadas((m) => (m.includes(id) ? m.filter((p) => p !== id) : [...m, id]));

  const salvar = async () => {
    if (!membro) return;
    if (marcadas.length === 0) {
      toast({ title: 'Escolha ao menos uma planta.', description: 'Para tirar todo o acesso, remova o administrador.', variant: 'destructive' });
      return;
    }
    setSalvando(true);
    try {
      await ContasApi.definirPlantasAdmin(contaId, membro.id, marcadas);
      toast({ title: 'Plantas atualizadas', description: `${membro.nome} administra ${marcadas.length} ${marcadas.length === 1 ? 'planta' : 'plantas'}.` });
      onSalvo();
    } catch (e) {
      toast({ title: 'Não foi possível salvar', description: mensagemDoErro(e, 'Tente de novo.'), variant: 'destructive' });
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Dialog open={!!membro} onOpenChange={(o) => !o && !salvando && onFechar()}>
      <DialogContent className={classeDialog}>
        <DialogHeader>
          <DialogTitle>Plantas de {membro?.nome}</DialogTitle>
          <DialogDescription>Nessas plantas ele tem os mesmos poderes do proprietário.</DialogDescription>
        </DialogHeader>
        <fieldset disabled={salvando} className="grid gap-2 min-w-0 max-h-72 overflow-y-auto">
          {plantas.map((p) => (
            <label key={p.id} className="flex items-center gap-2 text-sm cursor-pointer min-w-0">
              <Checkbox checked={marcadas.includes(p.id)} onCheckedChange={() => alternar(p.id)} />
              <span className="truncate">{p.nome}</span>
            </label>
          ))}
          {plantas.length === 0 && <p className="text-sm text-muted-foreground">Este proprietário ainda não tem plantas.</p>}
        </fieldset>
        <DialogFooter className="gap-2">
          <button type="button" className="btn-minimal-outline" onClick={onFechar} disabled={salvando}>
            Cancelar
          </button>
          <button type="button" className="btn-minimal-primary" onClick={() => void salvar()} disabled={salvando}>
            {salvando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Salvar
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const CONSEQUENCIA: Record<string, string> = {
  admin: 'Ele deixa de administrar as plantas deste proprietário.',
  operador: 'Ele perde o acesso aos equipamentos deste proprietário.',
  morador: 'Ele perde o acesso ao carregador deste proprietário.',
};

/** Confirma tirar alguém da conta. */
export function RemoverMembroDialog({
  contaId,
  membro,
  onFechar,
  onRemovido,
}: {
  contaId: string;
  membro: MembroDaConta | null;
  onFechar: () => void;
  onRemovido: (d: ContaDetalhe) => void;
}) {
  const [removendo, setRemovendo] = useState(false);

  const remover = async () => {
    if (!membro) return;
    setRemovendo(true);
    try {
      const d = await ContasApi.removerMembro(contaId, membro.id);
      toast({ title: 'Acesso removido', description: `${membro.nome} não tem mais acesso a este proprietário.` });
      onRemovido(d);
    } catch (e) {
      toast({ title: 'Não foi possível remover', description: mensagemDoErro(e, 'Tente de novo.'), variant: 'destructive' });
    } finally {
      setRemovendo(false);
    }
  };

  return (
    <AlertDialog open={!!membro} onOpenChange={(o) => !o && !removendo && onFechar()}>
      <AlertDialogContent className="w-full max-w-[calc(100vw-2rem)] sm:max-w-lg">
        <AlertDialogHeader>
          <AlertDialogTitle>Remover {membro?.nome} deste proprietário?</AlertDialogTitle>
          <AlertDialogDescription>
            {membro ? CONSEQUENCIA[membro.papel] : ''} Se ele não estiver em outra conta, o usuário fica Inativo e não
            consegue mais entrar.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={removendo}>Cancelar</AlertDialogCancel>
          <AlertDialogAction
            disabled={removendo}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            onClick={(e) => {
              e.preventDefault();
              void remover();
            }}
          >
            {removendo && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            Remover acesso
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
