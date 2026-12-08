import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { chavesCameras } from '../../hooks/chaves';
import { CamerasService } from '../../services/cameras.service';
import type { Agente } from '../../types';
import { mensagemErro } from '../../utils/erros';

const mesmoNome = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Apagar a instalação de câmeras do aparelho (NEXON-179), só administrador: o aparelho, as câmeras dele,
 * eventos com foto e clipe, trechos gravados e câmeras encontradas na rede. Pede o nome do aparelho digitado
 * (a API confere de novo). Funciona com o aparelho offline; ao voltar, ele mostra o código de pareamento.
 */
export function ApagarInstalacao({ agente }: { agente: Agente }) {
  const queryClient = useQueryClient();
  const [aberto, setAberto] = useState(false);
  const [nome, setNome] = useState('');

  const apagar = useMutation({
    mutationFn: () => CamerasService.apagarInstalacao(agente.id, nome),
    onSuccess: (r) => {
      setAberto(false);
      setNome('');
      toast.success(
        `Instalação de "${agente.nome}" apagada: ${r.cameras} ${r.cameras === 1 ? 'câmera' : 'câmeras'} e ${r.eventos} ${r.eventos === 1 ? 'evento' : 'eventos'}.`,
      );
      void queryClient.invalidateQueries({ queryKey: chavesCameras.tudo });
      void queryClient.invalidateQueries({ queryKey: ['cameras-historico'] });
    },
    onError: (e) => toast.error(mensagemErro(e, 'Não foi possível apagar a instalação')),
  });

  const pode = mesmoNome(nome, agente.nome) && !apagar.isPending;
  const n = agente.cameras ?? 0;

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="h-9 gap-1.5 text-destructive mouse:hover:bg-destructive/10 mouse:hover:text-destructive touch:h-11"
        onClick={() => setAberto(true)}
      >
        <Trash2 className="h-4 w-4" aria-hidden />
        Apagar instalação
      </Button>

      <AlertDialog
        open={aberto}
        onOpenChange={(o) => {
          if (apagar.isPending) return;
          setAberto(o);
          if (!o) setNome('');
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Apagar a instalação de "{agente.nome}"?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="flex flex-col gap-2 text-sm text-muted-foreground">
                <p>Apaga de vez, sem como desfazer:</p>
                <ul className="list-disc pl-5">
                  <li>o aparelho e {n === 1 ? 'a câmera ligada a ele' : `as ${n} câmeras ligadas a ele`};</li>
                  <li>todos os eventos dessas câmeras, com fotos e clipes;</li>
                  <li>os trechos de vídeo baixados e as câmeras encontradas na rede.</li>
                </ul>
                <p>O Raspberry volta a mostrar o código para ser instalado de novo. Fica só o registro na auditoria.</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <form
            className="flex flex-col gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              if (pode) apagar.mutate();
            }}
          >
            <Label htmlFor={`apagar-${agente.id}`}>
              Para confirmar, digite <span className="font-semibold text-foreground">{agente.nome}</span>
            </Label>
            <Input
              id={`apagar-${agente.id}`}
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              autoComplete="off"
              className="h-11"
              disabled={apagar.isPending}
            />
            <AlertDialogFooter className="mt-3">
              <AlertDialogCancel type="button" disabled={apagar.isPending}>
                Cancelar
              </AlertDialogCancel>
              <Button type="submit" variant="destructive" disabled={!pode} className="gap-1.5">
                {apagar.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Trash2 className="h-4 w-4" aria-hidden />}
                Apagar instalação
              </Button>
            </AlertDialogFooter>
          </form>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
