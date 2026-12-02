import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Eye, Loader2, Send, Users, User } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/config/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import { Skeleton } from '@/components/ui/skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { buttonVariants } from '@/components/ui/button';
import { Aviso, EstadoVazio, Painel, StatusBadge, type Tom } from '@/core/components/common/padrao';

/**
 * Peças comuns às telas de envio por WhatsApp (NEXON-168): boletim diário (BDO), boletim
 * semanal de geração e relatório de consumo. Confirmação em AlertDialog, retorno por toast,
 * liga/desliga por Switch e a lista de alvos da prévia com StatusBadge.
 */

// A API responde { data: <payload> }. Não descer um nível a mais (o payload do disparo tem `data`).
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- payload varia por endpoint
export const unwrap = (r: any) => r?.data?.data ?? r?.data;
export const msgErro = (e: unknown, padrao: string): string =>
  (e as { response?: { data?: { message?: string } } } | null)?.response?.data?.message || padrao;

export interface Grupo { jid: string; nome: string; participantes: number }
export interface Alvo { destino: string; tipo: string; nome?: string; status: string; texto?: string; erro?: string }

// ── Confirmação na própria tela (substitui window.confirm) ────────────────────
interface PedidoConfirmacao {
  titulo: string;
  descricao: ReactNode;
  confirmar: string;
  perigo?: boolean;
}

/** `const [confirmar, dialogo] = useConfirmar()`; `if (!(await confirmar({...}))) return;` e renderize `dialogo`. */
export function useConfirmar() {
  const [pedido, setPedido] = useState<PedidoConfirmacao | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);

  const confirmar = useCallback((p: PedidoConfirmacao) => new Promise<boolean>((resolve) => {
    resolver.current = resolve;
    setPedido(p);
  }), []);

  const fechar = (ok: boolean) => {
    resolver.current?.(ok);
    resolver.current = null;
    setPedido(null);
  };

  const dialogo = (
    <AlertDialog open={!!pedido} onOpenChange={(aberto) => { if (!aberto) fechar(false); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{pedido?.titulo}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="text-sm text-muted-foreground">{pedido?.descricao}</div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => fechar(false)}>Cancelar</AlertDialogCancel>
          <AlertDialogAction
            className={pedido?.perigo ? buttonVariants({ variant: 'destructive' }) : undefined}
            onClick={() => fechar(true)}
          >
            {pedido?.confirmar}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  return [confirmar, dialogo] as const;
}

// ── Grupos do WhatsApp (falha não bloqueia a tela) ────────────────────────────
export function useGruposWhatsapp() {
  const [grupos, setGrupos] = useState<Grupo[]>([]);
  useEffect(() => {
    let vivo = true;
    api.get('/monitoramento-fv/notificacao/envio/grupos')
      .then((g) => { if (vivo) setGrupos(unwrap(g) ?? []); })
      .catch(() => { if (vivo) setGrupos([]); });
    return () => { vivo = false; };
  }, []);
  return grupos;
}

// ── Campos ────────────────────────────────────────────────────────────────────
/** Rótulo em cima do controle, padrão dos formulários de configuração. */
export function CampoForm({ rotulo, children, className }: { rotulo: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={`flex min-w-0 flex-col gap-1.5 ${className ?? ''}`}>
      <span className="text-xs font-medium text-muted-foreground">{rotulo}</span>
      {children}
    </label>
  );
}

export function SeletorGrupo({ grupos, valor, onChange }: { grupos: Grupo[]; valor: string | null | undefined; onChange: (jid: string) => void }) {
  return (
    <Select value={valor ?? ''} onValueChange={onChange}>
      <SelectTrigger><SelectValue placeholder={grupos.length ? 'Selecionar grupo' : 'Nenhum grupo disponível'} /></SelectTrigger>
      <SelectContent>
        {grupos.map((g) => <SelectItem key={g.jid} value={g.jid}>{g.nome} ({g.participantes})</SelectItem>)}
        {valor && !grupos.find((g) => g.jid === valor) && <SelectItem value={valor}>{valor} (atual)</SelectItem>}
      </SelectContent>
    </Select>
  );
}

/** "Enviar para o grupo" e "Enviar individual". */
export function DestinosEnvio({
  grupo, individual, onChange,
}: { grupo: boolean; individual: boolean; onChange: (patch: { enviar_grupo?: boolean; enviar_individual?: boolean }) => void }) {
  return (
    <div className="flex flex-col gap-3 text-sm sm:flex-row sm:gap-6">
      <label className="flex min-h-[44px] cursor-pointer items-center gap-2 sm:min-h-0">
        <Checkbox checked={grupo} onCheckedChange={(v) => onChange({ enviar_grupo: v === true })} />
        Enviar para o grupo
      </label>
      <label className="flex min-h-[44px] cursor-pointer items-center gap-2 sm:min-h-0">
        <Checkbox checked={individual} onCheckedChange={(v) => onChange({ enviar_individual: v === true })} />
        Enviar para cada dono
      </label>
    </div>
  );
}

/** Liga/desliga do envio automático: estado em selo + Switch. */
export function ChaveEnvio({ ativo, onToggle, desabilitado }: { ativo: boolean; onToggle: () => void; desabilitado?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <StatusBadge tom={ativo ? 'sucesso' : 'neutro'} ponto>{ativo ? 'Ligado' : 'Desligado'}</StatusBadge>
      <Switch checked={ativo} onCheckedChange={onToggle} disabled={desabilitado} aria-label={ativo ? 'Desligar envio automático' : 'Ligar envio automático'} />
    </div>
  );
}

/** "Pré-visualizar" e "Enviar agora" sempre juntos, no mesmo lugar. */
export function AcoesDisparo({ onPrevia, onEnviar, previando, enviando, extra }: {
  onPrevia: () => void; onEnviar: () => void; previando?: boolean; enviando?: boolean; extra?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2 border-t pt-4 sm:flex-row sm:flex-wrap sm:items-end">
      {extra}
      <Button variant="outline" onClick={onPrevia} disabled={previando}>
        {previando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Eye className="mr-2 h-4 w-4" />}
        Pré-visualizar
      </Button>
      <Button variant="destructive" onClick={onEnviar} disabled={enviando}>
        {enviando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
        {enviando ? 'Enviando…' : 'Enviar agora'}
      </Button>
    </div>
  );
}

// ── Lista de alvos (prévia ou resultado do envio) ─────────────────────────────
const STATUS_ALVO: Record<string, { tom: Tom; rotulo: string }> = {
  ok: { tom: 'sucesso', rotulo: 'Enviado' },
  erro: { tom: 'perigo', rotulo: 'Falhou' },
  dry_run: { tom: 'info', rotulo: 'Prévia' },
  sem_dados: { tom: 'aviso', rotulo: 'Sem dados' },
};

export function ListaAlvos({ alvos, vazio }: { alvos: Alvo[]; vazio: string }) {
  if (alvos.length === 0) {
    return <EstadoVazio icone={Users} titulo="Ninguém para receber" descricao={vazio} />;
  }
  return (
    <ul className="space-y-2">
      {alvos.map((a, i) => {
        const s = STATUS_ALVO[a.status] ?? { tom: 'neutro' as Tom, rotulo: a.status };
        const Icone = a.tipo === 'grupo' ? Users : User;
        return (
          <li key={i} className="rounded-md border p-3">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <StatusBadge tom={s.tom}>{s.rotulo}</StatusBadge>
              <span className="inline-flex min-w-0 items-center gap-1.5 font-medium">
                <Icone className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate">{a.tipo === 'grupo' ? 'Grupo' : a.nome ?? 'Número'}</span>
              </span>
              <span className="min-w-0 break-all text-xs text-muted-foreground">{a.destino}</span>
            </div>
            {a.erro && <p className="mt-1 text-xs text-destructive">{a.erro}</p>}
            {a.texto && <pre className="mt-2 whitespace-pre-wrap break-words rounded-md bg-muted/50 p-2 font-sans text-xs">{a.texto}</pre>}
          </li>
        );
      })}
    </ul>
  );
}

// ── Envio automático semanal (boletim de geração e relatório de consumo) ──────
interface ConfigSemanal {
  ativo: boolean; dia_semana: number; horario: string;
  grupo_jid: string | null; enviar_grupo: boolean; enviar_individual: boolean; ultimo_envio: string | null;
}

const DIAS = [
  { v: 1, n: 'Segunda' }, { v: 2, n: 'Terça' }, { v: 3, n: 'Quarta' }, { v: 4, n: 'Quinta' },
  { v: 5, n: 'Sexta' }, { v: 6, n: 'Sábado' }, { v: 7, n: 'Domingo' },
];

/**
 * Painel "Envio automático" das abas de Relatórios. Mesmo esquema para geração e consumo:
 * `base` = '/relatorios/semanal' ou '/relatorios/consumo' (`/config`, `/disparar`).
 */
export function EnvioSemanalPainel({ base, nome, descricao, vazioAlvos }: {
  base: string;
  /** "boletim semanal de geração", "relatório de consumo" — vai nas confirmações. */
  nome: string;
  descricao: ReactNode;
  vazioAlvos: string;
}) {
  const [cfg, setCfg] = useState<ConfigSemanal | null>(null);
  const [erroCarga, setErroCarga] = useState<string | null>(null);
  const grupos = useGruposWhatsapp();
  const [alvos, setAlvos] = useState<Alvo[] | null>(null);
  const [previando, setPreviando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [confirmar, dialogo] = useConfirmar();

  const carregar = useCallback(async () => {
    setErroCarga(null);
    try {
      setCfg(unwrap(await api.get(`${base}/config`)));
    } catch (e) {
      setErroCarga(msgErro(e, 'Não foi possível carregar a configuração.'));
    }
  }, [base]);
  useEffect(() => { carregar(); }, [carregar]);

  const salvarConfig = async (patch: Partial<ConfigSemanal>) => {
    try {
      const r = await api.put(`${base}/config`, patch);
      setCfg(unwrap(r));
      toast.success('Configuração salva');
    } catch (e) {
      toast.error(msgErro(e, 'Não foi possível salvar'));
    }
  };

  const alternarAtivo = async () => {
    if (!cfg) return;
    if (!cfg.ativo) {
      const ok = await confirmar({
        titulo: 'Ligar o envio automático?',
        descricao: `O ${nome} passa a ser enviado de verdade por WhatsApp no dia e horário configurados, para o grupo e os destinatários.`,
        confirmar: 'Ligar envio',
      });
      if (!ok) return;
    }
    await salvarConfig({ ativo: !cfg.ativo });
  };

  const previa = async () => {
    setAlvos(null);
    setPreviando(true);
    try {
      const r = await api.post(`${base}/disparar?dryRun=true`);
      setAlvos(unwrap(r)?.alvos ?? []);
    } catch (e) {
      toast.error(msgErro(e, 'Não foi possível montar a prévia'));
    } finally { setPreviando(false); }
  };

  const enviarAgora = async () => {
    const ok = await confirmar({
      titulo: 'Enviar agora?',
      descricao: `O ${nome} (link do PDF) vai agora para o grupo e todos os destinatários ativos. Não dá para desfazer.`,
      confirmar: 'Enviar agora',
      perigo: true,
    });
    if (!ok) return;
    setEnviando(true);
    try {
      const r = await api.post(`${base}/disparar?dryRun=false`);
      const lista: Alvo[] = unwrap(r)?.alvos ?? [];
      setAlvos(lista);
      toast.success(`Envio concluído: ${lista.filter((a) => a.status === 'ok').length} enviado(s)`);
    } catch (e) {
      toast.error(msgErro(e, 'Não foi possível enviar'));
    } finally { setEnviando(false); }
  };

  return (
    <Painel
      titulo="Envio automático"
      descricao={descricao}
      acoes={cfg && <ChaveEnvio ativo={cfg.ativo} onToggle={alternarAtivo} />}
    >
      {dialogo}
      {erroCarga ? (
        <Aviso tom="perigo" titulo="Não foi possível carregar a configuração." acao={<Button variant="outline" size="sm" onClick={carregar}>Tentar de novo</Button>}>
          {erroCarga}
        </Aviso>
      ) : !cfg ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {[0, 1, 2].map((i) => <Skeleton key={i} className="h-14" />)}
        </div>
      ) : (
        <div className="space-y-4">
          {!cfg.ativo && (
            <Aviso tom="aviso">
              Desligado: nada é enviado sozinho. Use Pré-visualizar para revisar antes de ligar.
            </Aviso>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <CampoForm rotulo="Dia da semana">
              <Select value={String(cfg.dia_semana ?? 1)} onValueChange={(v) => salvarConfig({ dia_semana: Number(v) })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{DIAS.map((d) => <SelectItem key={d.v} value={String(d.v)}>{d.n}</SelectItem>)}</SelectContent>
              </Select>
            </CampoForm>
            <CampoForm rotulo="Horário (Brasília)">
              <Input value={cfg.horario ?? ''} inputMode="numeric" placeholder="07:00"
                onChange={(e) => setCfg((p) => p && { ...p, horario: e.target.value })}
                onBlur={() => salvarConfig({ horario: cfg.horario })} />
            </CampoForm>
            <CampoForm rotulo={`Grupo (${grupos.length} disponíveis)`}>
              <SeletorGrupo grupos={grupos} valor={cfg.grupo_jid} onChange={(v) => salvarConfig({ grupo_jid: v })} />
            </CampoForm>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <DestinosEnvio grupo={cfg.enviar_grupo} individual={cfg.enviar_individual} onChange={salvarConfig} />
            {cfg.ultimo_envio && <span className="text-xs text-muted-foreground">Último envio: {cfg.ultimo_envio}</span>}
          </div>
          <AcoesDisparo onPrevia={previa} onEnviar={enviarAgora} previando={previando} enviando={enviando} />
          {alvos && <ListaAlvos alvos={alvos} vazio={vazioAlvos} />}
        </div>
      )}
    </Painel>
  );
}
