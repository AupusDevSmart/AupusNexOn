import { useEffect, useMemo, useState } from 'react';
import { BellRing, Copy, Save } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { MultiSelect } from '@/components/ui/multi-select';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Aviso, EstadoErro, EstadoVazio, Painel } from '@/core/components/common/padrao';
import { useEstadoLembrado } from '@/hooks/useEstadoLembrado';
import { PlantasService } from '@/services/plantas.services';
import { getUnidadesByPlanta } from '@/services/unidades.services';
import { BarraRelatorio, Parametro } from '../molde';
import {
  buscarNotificacoes,
  copiarNotificacoes,
  definirNobreak,
  listarEquipamentos,
  mensagemErro,
  salvarNotificacoes,
  type Canal,
  type ConfigEvento,
  type EquipamentoNotificavel,
  type NotificacoesEquipamento,
} from './api';

const CANAIS: Array<{ valor: Canal; rotulo: string }> = [
  { valor: 'whatsapp', rotulo: 'WhatsApp' },
  { valor: 'email', rotulo: 'E-mail' },
  { valor: 'push', rotulo: 'Push do app' },
];

const INTERVALOS = [
  { min: 15, rotulo: '15 min' },
  { min: 30, rotulo: '30 min' },
  { min: 60, rotulo: '1 hora' },
  { min: 120, rotulo: '2 horas' },
  { min: 240, rotulo: '4 horas' },
  { min: 720, rotulo: '12 horas' },
  { min: 1440, rotulo: '24 horas' },
];

const PAPEL: Record<string, string> = {
  admin: 'Admin',
  analista_automacao: 'Analista de automação',
  analista_operacao: 'Analista de operação',
  proprietario: 'Proprietário',
  admin_conta: 'Administrador',
  operador: 'Operador',
};

const FAMILIA: Record<string, string> = { disjuntor: 'Disjuntor', rele: 'Relé', ton: 'TON', outro: '' };

interface Opcao {
  id: string;
  nome: string;
}

/**
 * NEXON-213 — Relatórios › Notificações. Por equipamento: o que notifica, por qual canal e para
 * quem (só quem tem acesso ao equipamento), com lembrete opcional. Só admin e analistas veem a aba.
 */
export function NotificacoesTab() {
  const [sel, setSel] = useEstadoLembrado<{ planta: string; unidade: string; equipamento: string }>('relatorios:notificacoes:selecao', {
    planta: '',
    unidade: '',
    equipamento: '',
  });
  const [plantas, setPlantas] = useState<Opcao[] | null>(null);
  const [unidades, setUnidades] = useState<Opcao[] | null>(null);
  const [equipamentos, setEquipamentos] = useState<EquipamentoNotificavel[] | null>(null);
  const [dados, setDados] = useState<NotificacoesEquipamento | null>(null);
  const [rascunho, setRascunho] = useState<ConfigEvento[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [copiarAberto, setCopiarAberto] = useState(false);
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    let vivo = true;
    PlantasService.getAllPlantas({ limit: 100 })
      .then((r) => vivo && setPlantas((r?.data ?? []).map((p) => ({ id: String(p.id).trim(), nome: p.nome })).sort((a, b) => a.nome.localeCompare(b.nome))))
      .catch(() => vivo && setPlantas([]));
    return () => {
      vivo = false;
    };
  }, []);

  useEffect(() => {
    let vivo = true;
    setUnidades(null);
    if (!sel.planta) return;
    getUnidadesByPlanta(sel.planta)
      .then((us) => vivo && setUnidades((us ?? []).map((u) => ({ id: String(u.id).trim(), nome: u.nome })).sort((a, b) => a.nome.localeCompare(b.nome))))
      .catch(() => vivo && setUnidades([]));
    return () => {
      vivo = false;
    };
  }, [sel.planta]);

  useEffect(() => {
    let vivo = true;
    setEquipamentos(null);
    if (!sel.unidade) return;
    listarEquipamentos(sel.unidade)
      .then((es) => vivo && setEquipamentos(es))
      .catch((e) => {
        if (!vivo) return;
        setEquipamentos([]);
        toast.error(mensagemErro(e, 'Não foi possível carregar os equipamentos'));
      });
    return () => {
      vivo = false;
    };
  }, [sel.unidade]);

  useEffect(() => {
    let vivo = true;
    setDados(null);
    setErro(null);
    if (!sel.equipamento) return;
    setCarregando(true);
    buscarNotificacoes(sel.equipamento)
      .then((d) => {
        if (!vivo) return;
        setDados(d);
        setRascunho(d.eventos);
      })
      .catch((e) => vivo && setErro(mensagemErro(e, 'Não foi possível carregar as notificações')))
      .finally(() => vivo && setCarregando(false));
    return () => {
      vivo = false;
    };
  }, [sel.equipamento, tentativa]);

  const alterado = useMemo(() => !!dados && JSON.stringify(dados.eventos) !== JSON.stringify(rascunho), [dados, rascunho]);
  const opcoesUsuarios = useMemo(
    () => (dados?.usuarios ?? []).map((u) => ({ value: u.id, label: `${u.nome}${PAPEL[u.papel] ? ` · ${PAPEL[u.papel]}` : ''}` })),
    [dados],
  );

  const mudar = (evento: string, parcial: Partial<ConfigEvento>) =>
    setRascunho((r) => r.map((c) => (c.evento === evento ? { ...c, ...parcial } : c)));

  const aplicar = (d: NotificacoesEquipamento) => {
    setDados(d);
    setRascunho(d.eventos);
    setEquipamentos((es) => es?.map((e) => (e.id === d.equipamento.id ? { ...e, configurado: true, tem_nobreak: d.equipamento.tem_nobreak } : e)) ?? es);
  };

  async function salvar() {
    if (!dados) return;
    const incompleto = rascunho.find((c) => c.ativo && (!c.canais.length || !c.usuario_ids.length));
    if (incompleto) {
      toast.error(`${incompleto.rotulo}: escolha ao menos um canal e quem recebe`);
      return;
    }
    setSalvando(true);
    try {
      aplicar(await salvarNotificacoes(dados.equipamento.id, rascunho));
      toast.success('Notificações salvas');
    } catch (e) {
      toast.error(mensagemErro(e, 'Não foi possível salvar'));
    } finally {
      setSalvando(false);
    }
  }

  async function trocarNobreak(valor: boolean) {
    if (!dados) return;
    try {
      aplicar(await definirNobreak(dados.equipamento.id, valor));
      toast.success(valor ? 'Nobreak ligado: falta de energia disponível' : 'Nobreak desligado: falta de energia removida');
    } catch (e) {
      toast.error(mensagemErro(e, 'Não foi possível gravar o nobreak'));
    }
  }

  return (
    <div>
      <BarraRelatorio
        parametros={
          <>
            <Parametro rotulo="Planta" largura="lg:w-60">
              <Select value={sel.planta} onValueChange={(planta) => setSel({ planta, unidade: '', equipamento: '' })} disabled={!plantas?.length}>
                <SelectTrigger>
                  <SelectValue placeholder={plantas == null ? 'Carregando plantas…' : plantas.length ? 'Selecionar planta' : 'Nenhuma planta'} />
                </SelectTrigger>
                <SelectContent>
                  {(plantas ?? []).map((p) => (
                    <SelectItem key={p.id} value={p.id}>{p.nome}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Parametro>
            <Parametro rotulo="Instalação" largura="lg:w-60">
              <Select value={sel.unidade} onValueChange={(unidade) => setSel({ ...sel, unidade, equipamento: '' })} disabled={!unidades?.length}>
                <SelectTrigger>
                  <SelectValue
                    placeholder={!sel.planta ? 'Escolha a planta' : unidades == null ? 'Carregando…' : unidades.length ? 'Selecionar instalação' : 'Nenhuma instalação'}
                  />
                </SelectTrigger>
                <SelectContent>
                  {(unidades ?? []).map((u) => (
                    <SelectItem key={u.id} value={u.id}>{u.nome}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Parametro>
            <Parametro rotulo="Equipamento" largura="lg:w-72">
              <Select value={sel.equipamento} onValueChange={(eq) => setSel({ ...sel, equipamento: eq })} disabled={!equipamentos?.length}>
                <SelectTrigger>
                  <SelectValue
                    placeholder={
                      !sel.unidade ? 'Escolha a instalação' : equipamentos == null ? 'Carregando…' : equipamentos.length ? 'Selecionar equipamento' : 'Nenhum equipamento'
                    }
                  />
                </SelectTrigger>
                <SelectContent>
                  {(equipamentos ?? []).map((e) => (
                    <SelectItem key={e.id} value={e.id}>
                      {e.nome}
                      {FAMILIA[e.familia] && <span className="ml-1 text-xs text-muted-foreground">· {FAMILIA[e.familia]}</span>}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Parametro>
          </>
        }
        acoes={
          dados && (
            <>
              <Button variant="outline" onClick={() => setCopiarAberto(true)} disabled={alterado || (equipamentos?.length ?? 0) < 2}>
                <Copy className="mr-2 h-4 w-4" />
                Repetir configuração
              </Button>
              <Button onClick={salvar} disabled={!alterado || salvando}>
                <Save className="mr-2 h-4 w-4" />
                {salvando ? 'Salvando…' : 'Salvar'}
              </Button>
            </>
          )
        }
      />

      {!sel.equipamento ? (
        <EstadoVazio
          icone={BellRing}
          titulo="Escolha um equipamento"
          descricao="Planta, instalação e equipamento. Cada tipo de equipamento tem os seus eventos."
        />
      ) : erro ? (
        <EstadoErro mensagem={erro} onTentarDeNovo={() => setTentativa((n) => n + 1)} />
      ) : !dados || carregando ? (
        <Painel carregando titulo="Eventos" />
      ) : (
        <div className="space-y-4">
          {dados.equipamento.familia === 'ton' && (
            <Painel titulo="Cadastro da TON">
              <label className="flex items-start justify-between gap-4">
                <span>
                  <span className="block text-sm font-medium">TON com nobreak</span>
                  <span className="block text-xs text-muted-foreground">
                    Só com nobreak a TON separa falta de energia de queda de internet. Sem ele, não há aviso de falta nem reclamação automática na distribuidora; só
                    «Sem comunicação».
                  </span>
                </span>
                <Switch checked={dados.equipamento.tem_nobreak} onCheckedChange={trocarNobreak} aria-label="TON com nobreak" />
              </label>
            </Painel>
          )}

          {rascunho.some((c) => c.padrao) && (
            <Aviso tom="info">
              Ainda não configurado: o que está marcado é o padrão do app (push para o proprietário, administradores e operadores com acesso em Falha, Sem comunicação e Abertura por proteção). Ajuste e
              salve.
            </Aviso>
          )}

          <Painel titulo={`Eventos de ${dados.equipamento.nome}`} descricao="Mensagem: equipamento · evento · causa · horário · status atual">
            <ul className="divide-y">
              {rascunho.map((c) => (
                <LinhaEvento key={c.evento} config={c} opcoesUsuarios={opcoesUsuarios} usuarios={dados.usuarios} mudar={(p) => mudar(c.evento, p)} />
              ))}
            </ul>
          </Painel>
        </div>
      )}

      {dados && equipamentos && (
        <DialogoCopiar
          aberto={copiarAberto}
          fechar={() => setCopiarAberto(false)}
          origem={dados.equipamento}
          equipamentos={equipamentos.filter((e) => e.id !== dados.equipamento.id)}
          copiado={(ids) => setEquipamentos((es) => es?.map((e) => (ids.includes(e.id) ? { ...e, configurado: true } : e)) ?? es)}
        />
      )}
    </div>
  );
}

function LinhaEvento({
  config: c,
  opcoesUsuarios,
  usuarios,
  mudar,
}: {
  config: ConfigEvento;
  opcoesUsuarios: Array<{ value: string; label: string }>;
  usuarios: NotificacoesEquipamento['usuarios'];
  mudar: (p: Partial<ConfigEvento>) => void;
}) {
  const escolhidos = usuarios.filter((u) => c.usuario_ids.includes(u.id));
  const semTelefone = c.canais.includes('whatsapp') ? escolhidos.filter((u) => !u.telefone).length : 0;
  const semEmail = c.canais.includes('email') ? escolhidos.filter((u) => !u.email).length : 0;
  const trocarCanal = (canal: Canal, on: boolean) => mudar({ canais: on ? [...c.canais, canal] : c.canais.filter((x) => x !== canal) });

  return (
    <li className="py-4 first:pt-0 last:pb-0">
      <label className="flex items-start justify-between gap-4">
        <span className="min-w-0">
          <span className="block text-sm font-medium">{c.rotulo}</span>
          <span className="block text-xs text-muted-foreground">{c.descricao}</span>
        </span>
        <Switch checked={c.ativo} onCheckedChange={(ativo) => mudar({ ativo })} aria-label={`Notificar ${c.rotulo}`} />
      </label>

      {c.ativo && (
        <div className="mt-3 grid gap-3 md:grid-cols-[auto_minmax(0,1fr)] md:items-start md:gap-x-6">
          <fieldset className="flex flex-wrap gap-x-4 gap-y-2">
            <legend className="mb-1.5 text-xs font-medium text-muted-foreground">Canais</legend>
            {CANAIS.map((k) => (
              <label key={k.valor} className="flex min-h-9 items-center gap-2 text-sm">
                <Checkbox checked={c.canais.includes(k.valor)} onCheckedChange={(v) => trocarCanal(k.valor, v === true)} />
                {k.rotulo}
              </label>
            ))}
          </fieldset>

          <div className="min-w-0">
            <span className="mb-1.5 block text-xs font-medium text-muted-foreground">Quem recebe (só quem tem acesso ao equipamento)</span>
            <MultiSelect
              options={opcoesUsuarios}
              selected={c.usuario_ids}
              onChange={(usuario_ids) => mudar({ usuario_ids })}
              placeholder="Escolher pessoas"
              maxCount={3}
            />
            {(semTelefone > 0 || semEmail > 0) && (
              <p className="mt-1 text-xs text-muted-foreground">
                {semTelefone > 0 && `${semTelefone} sem telefone (não recebe WhatsApp). `}
                {semEmail > 0 && `${semEmail} sem e-mail.`}
              </p>
            )}
          </div>

          {c.tem_lembrete && (
            <div className="flex flex-wrap items-center gap-3 md:col-span-2">
              <label className="flex min-h-9 items-center gap-2 text-sm">
                <Checkbox checked={c.lembrete} onCheckedChange={(v) => mudar({ lembrete: v === true })} />
                Lembrar enquanto durar, a cada
              </label>
              <Select value={String(c.lembrete_min)} onValueChange={(v) => mudar({ lembrete_min: Number(v) })} disabled={!c.lembrete}>
                <SelectTrigger className="w-32">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(INTERVALOS.some((i) => i.min === c.lembrete_min) ? INTERVALOS : [...INTERVALOS, { min: c.lembrete_min, rotulo: `${c.lembrete_min} min` }]).map((i) => (
                    <SelectItem key={i.min} value={String(i.min)}>{i.rotulo}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

function DialogoCopiar({
  aberto,
  fechar,
  origem,
  equipamentos,
  copiado,
}: {
  aberto: boolean;
  fechar: () => void;
  origem: { id: string; nome: string; familia: string };
  equipamentos: EquipamentoNotificavel[];
  copiado: (ids: string[]) => void;
}) {
  const [marcados, setMarcados] = useState<string[]>([]);
  const [enviando, setEnviando] = useState(false);
  useEffect(() => {
    if (aberto) setMarcados([]);
  }, [aberto]);

  // Mesmo tipo primeiro: são os que recebem todos os eventos.
  const lista = [...equipamentos].sort((a, b) => Number(b.familia === origem.familia) - Number(a.familia === origem.familia) || a.nome.localeCompare(b.nome));

  async function confirmar() {
    setEnviando(true);
    try {
      const r = await copiarNotificacoes(origem.id, marcados);
      const semAcesso = r.equipamentos.reduce((s, e) => s + e.sem_acesso, 0);
      toast.success(
        `Configuração repetida em ${r.copiados} equipamento${r.copiados === 1 ? '' : 's'}${semAcesso ? `; ${semAcesso} destinatário(s) sem acesso ficaram de fora` : ''}`,
      );
      copiado(r.equipamentos.length ? marcados : []);
      fechar();
    } catch (e) {
      toast.error(mensagemErro(e, 'Não foi possível repetir a configuração'));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Dialog open={aberto} onOpenChange={(v) => !v && fechar()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Repetir configuração</DialogTitle>
          <DialogDescription>
            Copia o que está salvo em {origem.nome} para os equipamentos marcados. Só vão os eventos que o destino tem, e só os destinatários com acesso a ele.
          </DialogDescription>
        </DialogHeader>
        <ul className="max-h-72 space-y-1 overflow-y-auto">
          {lista.map((e) => (
            <li key={e.id}>
              <label className="flex min-h-10 items-center gap-3 rounded-md px-2 text-sm hover:bg-muted/50">
                <Checkbox
                  checked={marcados.includes(e.id)}
                  onCheckedChange={(v) => setMarcados((m) => (v === true ? [...m, e.id] : m.filter((x) => x !== e.id)))}
                />
                <span className="min-w-0 flex-1 truncate">{e.nome}</span>
                <span className="text-xs text-muted-foreground">
                  {FAMILIA[e.familia]}
                  {e.configurado ? ' · já configurado' : ''}
                </span>
              </label>
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button variant="outline" onClick={fechar}>Cancelar</Button>
          <Button onClick={confirmar} disabled={!marcados.length || enviando}>
            {enviando ? 'Copiando…' : `Copiar para ${marcados.length || ''}`.trim()}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
