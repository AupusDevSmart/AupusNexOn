import { useEffect, useState } from 'react';
import { Check, Copy, Loader2, MailCheck, MailWarning } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { toast } from '@/core/hooks/use-toast';
import { mensagemDoErro, UsuariosLinkSenhaApi, type LinkSenhaResposta } from '../api';

export interface AlvoLinkSenha {
  id: string;
  nome: string;
  email: string | null;
}

const dataHoraBR = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' }).format(new Date(iso));

/**
 * NEXON-151: manda (de novo) o link para o usuário criar a senha. Depois de enviar,
 * mostra o link para copiar e mandar por WhatsApp se o e-mail não chegar.
 */
export function LinkSenhaDialog({
  alvo,
  onFechar,
  posicao = 'lateral',
}: {
  alvo: AlvoLinkSenha | null;
  onFechar: () => void;
  /** `centro` quando abre por cima de outra folha (ficha do proprietário). */
  posicao?: 'lateral' | 'centro';
}) {
  const [enviando, setEnviando] = useState(false);
  const [resposta, setResposta] = useState<LinkSenhaResposta | null>(null);
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    setResposta(null);
    setCopiado(false);
  }, [alvo?.id]);

  const enviar = async () => {
    if (!alvo) return;
    setEnviando(true);
    try {
      const r = await UsuariosLinkSenhaApi.enviar(alvo.id);
      setResposta(r);
      if (r.enviado) toast({ title: 'Link enviado', description: `${alvo.nome} recebeu o link em ${r.email}.` });
    } catch (e) {
      toast({ title: 'Não foi possível gerar o link', description: mensagemDoErro(e, 'Tente de novo.'), variant: 'destructive' });
    } finally {
      setEnviando(false);
    }
  };

  const copiar = async () => {
    if (!resposta?.link) return;
    try {
      await navigator.clipboard.writeText(resposta.link);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      toast({ title: 'Não deu para copiar', description: 'Selecione o link e copie manualmente.', variant: 'destructive' });
    }
  };

  return (
    <Dialog open={!!alvo} onOpenChange={(o) => !o && !enviando && onFechar()}>
      <DialogContent posicao={posicao} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Link para criar senha</DialogTitle>
          <DialogDescription>
            {resposta
              ? resposta.enviado
                ? `Enviado para ${resposta.email}. Vale até ${dataHoraBR(resposta.expira_em)} e só funciona uma vez.`
                : `O e-mail para ${resposta.email} não saiu. Copie o link e mande por WhatsApp. Vale até ${dataHoraBR(resposta.expira_em)}.`
              : alvo?.email
                ? `${alvo.nome} vai receber em ${alvo.email} um link para criar a própria senha. A senha atual continua valendo até ele criar a nova, e links enviados antes deixam de funcionar.`
                : `${alvo?.nome ?? 'Este usuário'} não tem e-mail cadastrado. Cadastre um e-mail para mandar o link.`}
          </DialogDescription>
        </DialogHeader>

        {resposta && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2 text-sm">
              {resposta.enviado ? (
                <MailCheck className="h-4 w-4 nx-tom-sucesso nx-tom-texto" />
              ) : (
                <MailWarning className="h-4 w-4 nx-tom-aviso nx-tom-texto" />
              )}
              <span className="text-muted-foreground">{resposta.enviado ? 'E-mail enviado' : 'E-mail não enviado'}</span>
            </div>
            <div className="flex gap-2">
              <Input readOnly value={resposta.link} onFocus={(e) => e.currentTarget.select()} aria-label="Link para criar senha" />
              <Button type="button" variant="outline" onClick={() => void copiar()} className="shrink-0">
                {copiado ? <Check className="h-4 w-4 mr-1" /> : <Copy className="h-4 w-4 mr-1" />}
                {copiado ? 'Copiado' : 'Copiar'}
              </Button>
            </div>
          </div>
        )}

        <DialogFooter>
          {resposta ? (
            <Button type="button" onClick={onFechar}>
              Fechar
            </Button>
          ) : (
            <>
              <Button type="button" variant="outline" disabled={enviando} onClick={onFechar}>
                Cancelar
              </Button>
              <Button type="button" disabled={enviando || !alvo?.email} onClick={() => void enviar()}>
                {enviando && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                Enviar link
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
