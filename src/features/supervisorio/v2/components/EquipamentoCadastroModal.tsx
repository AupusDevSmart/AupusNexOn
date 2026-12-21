import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Loader2 } from 'lucide-react';
import { equipamentosApi, type EquipamentoApiResponse, type PontoAlarmeCadastro, type PontosNativos } from '@/services/equipamentos.services';
import { alarmesVisiveis, PontosAlarmePicker } from './PontosAlarmePicker';

/**
 * Cadastro SIMPLIFICADO do equipamento no unifilar (Fase 7). Substitui o modal de
 * criação rápida e o de edição. Proprietário/planta/unidade vêm do contexto do
 * unifilar; nome vira TAG (auto do tipo, prefixo editável); sem modelo/criticidade/
 * nº série/dados técnicos. O núcleo é a CONFIGURAÇÃO: Possui medição (monitoramento)
 * e Possui SCS (automação → comando/status/alarmes) — é aqui, na criação/edição, que isso é
 * definido (não no sheet de visualização). O tipo pm/ied da medição vem da associação
 * no IoT.
 */
type Isolamento = 'seco' | 'oleo' | null;
const padraoDe = (n: PontosNativos, k: 'comando' | 'status') => n[k].filter((p) => !n.opcionais?.includes(p));
type Tipo = { id: string; codigo: string; nome: string; sigla: string | null; pontos_nativos?: PontosNativos; somente_visual?: boolean };

/**
 * Seletor de pontos de uma capacidade (comando ou status). Os nativos do tipo vêm
 * marcáveis um a um — ter status não significa ter todos (um DJ pode ter aberto/
 * fechado sem local/remoto) — e dá pra acrescentar pontos customizados.
 */
function PontosPicker({ nativos, automaticos = [], selecionados, onChange }: { nativos: string[]; automaticos?: string[]; selecionados: string[]; onChange: (v: string[]) => void }) {
  const [novo, setNovo] = useState('');
  const customs = selecionados.filter((s) => !nativos.includes(s));
  const todos = [...nativos, ...customs];
  const alternar = (nome: string, on: boolean) =>
    onChange(on ? [...selecionados, nome] : selecionados.filter((s) => s !== nome));
  const adicionar = () => {
    const n = novo.trim();
    if (!n || selecionados.includes(n)) { setNovo(''); return; }
    onChange([...selecionados, n]);
    setNovo('');
  };
  return (
    <div className="pl-6 pt-1">
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {todos.map((p) => (
          <label key={p} className="flex items-center gap-1.5 cursor-pointer">
            <Checkbox checked={selecionados.includes(p)} onCheckedChange={(v) => alternar(p, !!v)} />
            <span className="text-[13px]">{p}</span>
            {!nativos.includes(p) && <span className="text-[10px] text-muted-foreground">(custom)</span>}
          </label>
        ))}
        {todos.length === 0 && <span className="text-[11px] text-muted-foreground">Este tipo não tem pontos nativos — adicione abaixo.</span>}
      </div>
      {automaticos.length > 0 && (
        <p className="text-[11px] text-muted-foreground pt-1">Automáticos, calculados pelo NexON: {automaticos.join(', ')}.</p>
      )}
      <div className="flex gap-1.5 mt-1.5">
        <Input
          value={novo}
          onChange={(e) => setNovo(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); adicionar(); } }}
          placeholder="adicionar ponto…"
          className="h-7 text-xs max-w-[190px]"
        />
        <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={adicionar} disabled={!novo.trim()}>Adicionar</Button>
      </div>
    </div>
  );
}

interface Props {
  open: boolean;
  onClose: () => void;
  unidadeId: string;
  mode: 'create' | 'edit';
  equipmentId?: string;      // edit
  equipmentTipoLabel?: string; // edit: rótulo do tipo (fallback)
  initialTipoId?: string; // create: tipo pré-escolhido no select "Adicionar" da barra do unifilar
  onCreated?: (equip: EquipamentoApiResponse) => void;
  /** `tipo` só vem quando o tipo foi trocado (código + nome, pro diagrama trocar o símbolo na hora). */
  onSaved?: (v: { tag: string; localizacao: string; tipo?: { codigo: string; nome: string } }) => void;
}

export function EquipamentoCadastroModal({ open, onClose, unidadeId, mode, equipmentId, equipmentTipoLabel, initialTipoId, onCreated, onSaved }: Props) {
  const [tipos, setTipos] = useState<Tipo[]>([]);
  const [tipoId, setTipoId] = useState('');
  // Edição: tipo gravado hoje. Trocar (ex.: DJ desenhado errado → Soft-starter) mantém id,
  // posição, ligações, vínculos e rótulos — só muda símbolo, pontos nativos e ficha.
  const [tipoOriginal, setTipoOriginal] = useState('');
  const [tipoLabel, setTipoLabel] = useState(equipmentTipoLabel ?? '');
  const [tag, setTag] = useState('');
  const [localizacao, setLocalizacao] = useState('');
  const [possuiMedicao, setPossuiMedicao] = useState(false);
  const [possuiScs, setPossuiScs] = useState(false);
  const [scsComando, setScsComando] = useState(false);
  const [scsStatus, setScsStatus] = useState(false);
  const [nativos, setNativos] = useState<PontosNativos>({ comando: [], status: [] });
  const [pontosComando, setPontosComando] = useState<string[]>([]);
  const [pontosStatus, setPontosStatus] = useState<string[]>([]);
  const [scsAlarmes, setScsAlarmes] = useState(false);
  const [pontosAlarme, setPontosAlarme] = useState<PontoAlarmeCadastro[]>([]);
  const [isolamento, setIsolamento] = useState<Isolamento>(null);
  // Tipo só de desenho (ex.: Carga): esconde e zera o SCS.
  const [somenteVisual, setSomenteVisual] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  // Reset + carga inicial
  useEffect(() => {
    if (!open) return;
    setErro(null);
    if (mode === 'create') {
      setTipoId(''); setTag(''); setLocalizacao('');
      setPossuiMedicao(false); setPossuiScs(false); setScsComando(false); setScsStatus(false);
      setNativos({ comando: [], status: [] }); setPontosComando([]); setPontosStatus([]);
      setScsAlarmes(false); setPontosAlarme([]); setIsolamento(null);
      setSomenteVisual(false);
      setLoading(true);
      equipamentosApi.tiposUnifilar()
        .then((t) => {
          const lista = Array.isArray(t) ? t : [];
          setTipos(lista);
          // Veio da barra "Adicionar" com o tipo já escolhido: pré-seleciona e sugere a TAG.
          if (initialTipoId && lista.some((x) => x.id === initialTipoId)) void escolherTipoDe(lista, initialTipoId);
        })
        .catch(() => setTipos([]))
        .finally(() => setLoading(false));
    } else if (mode === 'edit' && equipmentId) {
      setLoading(true);
      setTipos([]); setTipoId(''); setTipoOriginal('');
      equipamentosApi.tiposUnifilar().then((t) => setTipos(Array.isArray(t) ? t : [])).catch(() => setTipos([]));
      equipamentosApi.getCadastroUnifilar(equipmentId)
        .then((c) => {
          setTipoId(c?.tipo_id ?? ''); setTipoOriginal(c?.tipo_id ?? '');
          setTag(c?.tag ?? '');
          setLocalizacao(c?.localizacao_especifica ?? '');
          setPossuiMedicao(!!c?.possui_medicao);
          // Migração de conceito: medição agora vive DENTRO do SCS. Equipamento antigo
          // que só tinha medição passa a ser "Possui SCS" (com só Medição marcada).
          setPossuiScs(!!c?.possui_scs || !!c?.possui_medicao);
          // Equipamento anterior ao grupo Alarmes abre com os padrões do tipo desmarcados.
          const al: PontoAlarmeCadastro[] = Array.isArray(c?.pontos_alarme) ? c.pontos_alarme : [];
          setPontosAlarme(al); setScsAlarmes(al.length > 0);
          setIsolamento(c?.isolamento ?? null);
          setScsComando(!!c?.scs_comando);
          setScsStatus(!!c?.scs_status);
          setTipoLabel(c?.tipo_nome ?? equipmentTipoLabel ?? '');
          setSomenteVisual(c?.somente_visual === true);
          setNativos(c?.pontos_nativos ?? { comando: [], status: [] });
          setPontosComando(Array.isArray(c?.pontos_comando) ? c.pontos_comando : []);
          setPontosStatus(Array.isArray(c?.pontos_status) ? c.pontos_status : []);
        })
        .catch(() => setErro('Falha ao carregar o equipamento'))
        .finally(() => setLoading(false));
    }
  }, [open, mode, equipmentId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Ao escolher o tipo (create), sugere a TAG (sigla + sequencial).
  const escolherTipoDe = async (lista: Tipo[], id: string) => {
    setTipoId(id);
    const t = lista.find((x) => x.id === id);
    setTipoLabel(t?.nome ?? '');
    const visual = t?.somente_visual === true;
    setSomenteVisual(visual);
    if (visual) { setPossuiScs(false); setPossuiMedicao(false); setScsComando(false); setScsStatus(false); }
    const nat = t?.pontos_nativos ?? { comando: [], status: [] };
    setNativos(nat);
    // Os nativos já vêm marcados (o padrão do tipo); desmarca-se o que não se aplica. Tipo com pontos
    // padrão definidos já liga o SCS e os três grupos.
    const pre = !visual && nat.premarcar === true;
    const cmd = pre ? nat.comando.length > 0 : !visual && scsComando;
    const sts = pre ? nat.status.length > 0 : !visual && scsStatus;
    const alm = pre ? !!nat.alarme?.length : !visual && scsAlarmes;
    if (pre) setPossuiScs(true);
    setScsComando(cmd); setPontosComando(cmd ? padraoDe(nat, 'comando') : []);
    setScsStatus(sts); setPontosStatus(sts ? padraoDe(nat, 'status') : []);
    setScsAlarmes(alm); setPontosAlarme(alm ? nat.alarme ?? [] : []);
    setIsolamento(null);
    try {
      const { tag: prox } = await equipamentosApi.proximaTag(id, unidadeId);
      setTag(prox ?? '');
    } catch { /* mantém o que estiver */ }
  };
  const escolherTipo = (id: string) => escolherTipoDe(tipos, id);

  // Troca de tipo na edição: não sugere TAG nova; os pontos nativos do tipo antigo saem e
  // entram os do novo (customizados ficam).
  const trocarTipo = (id: string) => {
    const t = tipos.find((x) => x.id === id);
    if (!t) return;
    setTipoId(id);
    setTipoLabel(t.nome);
    const visual = t.somente_visual === true;
    setSomenteVisual(visual);
    if (visual) { setPossuiScs(false); setPossuiMedicao(false); setScsComando(false); setScsStatus(false); }
    const nat = t.pontos_nativos ?? { comando: [], status: [] };
    const customs = (sel: string[], antigos: string[]) => sel.filter((p) => !antigos.includes(p));
    setPontosComando(!visual && scsComando ? [...padraoDe(nat, 'comando'), ...customs(pontosComando, nativos.comando)] : []);
    setPontosStatus(!visual && scsStatus ? [...padraoDe(nat, 'status'), ...customs(pontosStatus, nativos.status)] : []);
    const antigos = new Set((nativos.alarme ?? []).map((p) => p.nome));
    setPontosAlarme(!visual && scsAlarmes ? [...(nat.alarme ?? []), ...pontosAlarme.filter((p) => !antigos.has(p.nome))] : []);
    if (visual) setScsAlarmes(false);
    setIsolamento(null);
    setNativos(nat);
  };
  const tipoTrocado = mode === 'edit' && !!tipoId && !!tipoOriginal && tipoId !== tipoOriginal;

  const alarmesDoTipo = alarmesVisiveis(nativos.alarme ?? [], isolamento);
  const temIsolamento = (nativos.alarme ?? []).some((p) => p.oleo);
  const escolherIsolamento = (v: Isolamento) => {
    setIsolamento(v);
    if (v !== 'seco') return;
    const deOleo = new Set((nativos.alarme ?? []).filter((p) => p.oleo).map((p) => p.nome));
    setPontosAlarme((sel) => sel.filter((p) => !deOleo.has(p.nome)));
  };
  const alarmesDoEnvio = () => ({
    pontos_alarme: possuiScs && scsAlarmes ? pontosAlarme.map(({ nome, evento }) => ({ nome, evento })) : [],
    ...(temIsolamento ? { isolamento } : {}),
  });

  const podeSalvar = mode === 'create' ? !!tipoId && !saving : !saving;

  const salvar = async () => {
    setErro(null); setSaving(true);
    try {
      if (mode === 'create') {
        const resp = await equipamentosApi.criarEquipamentoRapido(unidadeId, tipoId, undefined, tag || undefined, {
          localizacao_especifica: localizacao || undefined,
          possui_medicao: possuiScs && possuiMedicao,
          possui_scs: possuiScs,
          scs_comando: possuiScs && scsComando,
          scs_status: possuiScs && scsStatus,
          pontos_comando: possuiScs && scsComando ? pontosComando : [],
          pontos_status: possuiScs && scsStatus ? pontosStatus : [],
          ...alarmesDoEnvio(),
        });
        onCreated?.(resp.data);
      } else if (equipmentId) {
        await equipamentosApi.editarCadastroUnifilar(equipmentId, {
          tag: tag,
          localizacao_especifica: localizacao,
          ...(tipoTrocado ? { tipo_equipamento_id: tipoId } : {}),
          possui_medicao: possuiScs && possuiMedicao,
          possui_scs: possuiScs,
          scs_comando: possuiScs && scsComando,
          scs_status: possuiScs && scsStatus,
          pontos_comando: possuiScs && scsComando ? pontosComando : [],
          pontos_status: possuiScs && scsStatus ? pontosStatus : [],
          ...alarmesDoEnvio(),
        });
        const novo = tipoTrocado ? tipos.find((x) => x.id === tipoId) : undefined;
        onSaved?.({ tag, localizacao, ...(novo ? { tipo: { codigo: novo.codigo, nome: novo.nome } } : {}) });
      }
      onClose();
    } catch (e: any) {
      setErro(e?.response?.data?.message || e?.message || 'Erro ao salvar');
    } finally { setSaving(false); }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="w-[95vw] sm:max-w-[480px] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{mode === 'create' ? 'Novo equipamento' : 'Editar equipamento'}</DialogTitle>
          <DialogDescription className="text-xs">
            Cadastro do unifilar — proprietário, planta e unidade vêm da instalação.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="py-8 flex items-center justify-center text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin mr-2" />Carregando…</div>
        ) : (
          <div className="space-y-4">
            {erro && <div className="text-xs px-2 py-1 rounded bg-red-500/15 text-red-600 dark:text-red-400">{erro}</div>}

            {/* Tipo */}
            <div className="space-y-1.5">
              <Label className="text-sm font-medium">Tipo <span className="text-red-500">*</span></Label>
              {mode === 'create' || tipos.length ? (
                <Select value={tipoId} onValueChange={mode === 'create' ? escolherTipo : trocarTipo}>
                  <SelectTrigger><SelectValue placeholder="Selecione o tipo" /></SelectTrigger>
                  <SelectContent>
                    {tipos.map((t) => <SelectItem key={t.id} value={t.id}>{t.nome}{t.sigla ? ` (${t.sigla})` : ''}</SelectItem>)}
                  </SelectContent>
                </Select>
              ) : (
                <div className="px-3 py-2 bg-muted/50 rounded-md text-sm">{tipoLabel || '—'}</div>
              )}
              {tipoTrocado && (
                <p className="text-[11px] text-amber-700 dark:text-amber-400">
                  Trocar o tipo mantém posição, ligações, vínculos da Topologia e rótulos; muda o símbolo, os pontos nativos e a ficha.
                </p>
              )}
            </div>

            {/* TAG */}
            <div className="space-y-1.5">
              <Label htmlFor="tag" className="text-sm font-medium">TAG</Label>
              <Input id="tag" value={tag} onChange={(e) => setTag(e.target.value)} placeholder="Ex: DJ-01" />
              <p className="text-[11px] text-muted-foreground">Gerada pelo tipo (prefixo editável, número sequencial por unidade).</p>
            </div>

            {temIsolamento && (
              <div className="space-y-1.5">
                <Label htmlFor="isolamento" className="text-sm font-medium">Isolamento</Label>
                <Select value={isolamento ?? ''} onValueChange={(v) => escolherIsolamento(v as Isolamento)}>
                  <SelectTrigger id="isolamento"><SelectValue placeholder="Seco ou óleo" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="seco">Seco</SelectItem>
                    <SelectItem value="oleo">Óleo</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}

            {/* Localização */}
            <div className="space-y-1.5">
              <Label htmlFor="loc" className="text-sm font-medium">Localização específica</Label>
              <Input id="loc" value={localizacao} onChange={(e) => setLocalizacao(e.target.value)} placeholder="Ex: Sala de controle, Painel A" />
            </div>

            {/* Supervisão e controle (SCS) — SCS é o guarda-chuva: ao marcá-lo,
                perguntamos as capacidades: Medição, Comando, Status e/ou Alarmes. */}
            {somenteVisual ? (
              <p className="pt-3 border-t text-xs text-muted-foreground">Equipamento só visual no unifilar: sem medição, comando, status ou alarmes.</p>
            ) : (
            <div className="pt-1 border-t">
              <div className="text-[11px] uppercase tracking-wide text-muted-foreground font-semibold pt-3 pb-1">Supervisão e controle</div>
              <label className="flex items-center gap-2 py-1.5 cursor-pointer">
                <Checkbox checked={possuiScs} onCheckedChange={(v) => { const b = !!v; setPossuiScs(b); if (!b) { setPossuiMedicao(false); setScsComando(false); setScsStatus(false); setScsAlarmes(false); setPontosAlarme([]); } }} />
                <span className="text-sm">Possui SCS</span>
                <span className="text-[11px] text-muted-foreground">(medição, comando, status e/ou alarmes)</span>
              </label>
              {possuiScs && (
                <div className="pl-6 space-y-1">
                  <label className="flex items-center gap-2 py-1 cursor-pointer">
                    <Checkbox checked={possuiMedicao} onCheckedChange={(v) => setPossuiMedicao(!!v)} />
                    <span className="text-sm">Medição</span>
                    <span className="text-[11px] text-muted-foreground">(monitoramento; PM/IED definido na associação na Topologia)</span>
                  </label>
                  <label className="flex items-center gap-2 py-1 cursor-pointer">
                    <Checkbox
                      checked={scsComando}
                      onCheckedChange={(v) => {
                        const b = !!v; setScsComando(b);
                        setPontosComando(b ? (pontosComando.length ? pontosComando : padraoDe(nativos, 'comando')) : []);
                      }}
                    />
                    <span className="text-sm">Comando</span>
                    <span className="text-[11px] text-muted-foreground">(abrir/fechar, ligar/desligar)</span>
                  </label>
                  {scsComando && <PontosPicker nativos={nativos.comando} selecionados={pontosComando} onChange={setPontosComando} />}

                  <label className="flex items-center gap-2 py-1 cursor-pointer">
                    <Checkbox
                      checked={scsStatus}
                      onCheckedChange={(v) => {
                        const b = !!v; setScsStatus(b);
                        setPontosStatus(b ? (pontosStatus.length ? pontosStatus : padraoDe(nativos, 'status')) : []);
                      }}
                    />
                    <span className="text-sm">Status</span>
                    <span className="text-[11px] text-muted-foreground">(aberto/fechado, estados)</span>
                  </label>
                  {scsStatus && <PontosPicker nativos={nativos.status} automaticos={nativos.automaticos} selecionados={pontosStatus} onChange={setPontosStatus} />}

                  <label className="flex items-center gap-2 py-1 cursor-pointer">
                    <Checkbox
                      checked={scsAlarmes}
                      onCheckedChange={(v) => {
                        const b = !!v; setScsAlarmes(b);
                        // Na edição os padrões vêm desmarcados: quem cadastra escolhe o que existe em campo.
                        setPontosAlarme(b && mode === 'create' ? alarmesDoTipo : []);
                      }}
                    />
                    <span className="text-sm">Alarmes</span>
                    <span className="text-[11px] text-muted-foreground">(ocorrências que geram notificação)</span>
                  </label>
                  {scsAlarmes && <PontosAlarmePicker nativos={alarmesDoTipo} selecionados={pontosAlarme} onChange={setPontosAlarme} />}
                </div>
              )}
            </div>
            )}
          </div>
        )}

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button type="button" onClick={salvar} disabled={!podeSalvar} className="bg-green-600 hover:bg-green-700">
            {saving ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Salvando…</> : (mode === 'create' ? 'Criar e adicionar' : 'Salvar')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default EquipamentoCadastroModal;
