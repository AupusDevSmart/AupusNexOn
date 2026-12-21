import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Loader2 } from 'lucide-react';
import { equipamentosApi, type EquipamentoApiResponse, type PontosNativos } from '@/services/equipamentos.services';
import { classeTom, type Tom } from '@/core/components/common/padrao';
import { cn } from '@/lib/utils';
import { GrupoPontos, type PontoDoGrupo } from './GrupoPontos';
import {
  alarmesDe, doGravado, ehOperacao, grupoVisivel, GRUPOS, igual, marcarGrupo, nativosDe, nomeEmUso, paraEnvio, trocarTipo as trocarPontos, VAZIO, type Cadastro, type Grupo,
} from './pontos-cadastro';

/**
 * Cadastro SIMPLIFICADO do equipamento no unifilar (Fase 7). Substitui o modal de
 * criação rápida e o de edição. Proprietário/planta/unidade vêm do contexto do
 * unifilar; nome vira TAG (auto do tipo, prefixo editável); sem modelo/criticidade/
 * nº série/dados técnicos. O núcleo é a CONFIGURAÇÃO (NEXON-250): Possui SCS mostra os grupos
 * do tipo (medição, comandos, estados e eventos); marcar o grupo traz os pontos dele marcados.
 * O driver da medição (PM/IED) não se escolhe aqui: vem da associação na Topologia.
 */
type Isolamento = 'seco' | 'oleo' | null;
type Tipo = { id: string; codigo: string; nome: string; sigla: string | null; pontos_nativos?: PontosNativos; somente_visual?: boolean };

const SEM_NATIVOS: PontosNativos = { comando: [], status: [] };
const TITULO: Record<Grupo, string> = {
  medicao: 'Medição', comando: 'Operação · Comandos', status: 'Operação · Estados', falha: 'Falha', alerta: 'Alerta', falta_energia: 'Falta de energia',
};
const TOM: Partial<Record<Grupo, Tom>> = { falha: 'perigo', alerta: 'aviso', falta_energia: 'info' };
const PRAZO = { min: 5, max: 1800 };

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
  const [possuiScs, setPossuiScs] = useState(false);
  const [nativos, setNativos] = useState<PontosNativos>(SEM_NATIVOS);
  const [cad, setCad] = useState<Cadastro>(VAZIO);
  const [abertos, setAbertos] = useState<Grupo[]>([]);
  const [prazo, setPrazo] = useState<number | null>(null);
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
      setPossuiScs(false); setNativos(SEM_NATIVOS); setCad(VAZIO); setAbertos([]); setPrazo(null); setIsolamento(null);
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
          const nat: PontosNativos = c?.pontos_nativos ?? SEM_NATIVOS;
          setNativos(nat);
          setCad(doGravado(c, nat));
          setAbertos([]);
          setPrazo(c?.prazo_retorno_s ?? nat.prazo_retorno_s ?? null);
          setPossuiScs(!!c?.possui_scs || !!c?.possui_medicao);
          setIsolamento(c?.isolamento ?? null);
          setTipoLabel(c?.tipo_nome ?? equipmentTipoLabel ?? '');
          setSomenteVisual(c?.somente_visual === true);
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
    // Trocou o tipo antes de criar: os grupos já marcados seguem marcados, com os pontos do tipo novo.
    const nat = t?.pontos_nativos ?? SEM_NATIVOS;
    if (visual) setPossuiScs(false);
    setCad(visual ? VAZIO : trocarPontos(cad, nativos, nat));
    setPrazo(nat.prazo_retorno_s ?? null);
    setNativos(nat);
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
    const nat = t.pontos_nativos ?? SEM_NATIVOS;
    if (visual) setPossuiScs(false);
    setCad(visual ? VAZIO : trocarPontos(cad, nativos, nat));
    setPrazo(nat.prazo_retorno_s ?? null);
    setIsolamento(null);
    setNativos(nat);
  };
  const tipoTrocado = mode === 'edit' && !!tipoId && !!tipoOriginal && tipoId !== tipoOriginal;

  const temIsolamento = (nativos.alarme ?? []).some((p) => p.oleo);
  const escolherIsolamento = (v: Isolamento) => {
    setIsolamento(v);
    if (v !== 'seco') return;
    const deOleo = (nativos.alarme ?? []).filter((p) => p.oleo);
    setCad((c) => ({ ...c, alarmes: c.alarmes.filter((p) => !deOleo.some((o) => igual(o.nome, p.nome))) }));
  };

  const abrir = (g: Grupo, v: boolean) => setAbertos((a) => (v ? [...a.filter((x) => x !== g), g] : a.filter((x) => x !== g)));
  const pontosDo = (g: Grupo): PontoDoGrupo[] => {
    if (ehOperacao(g)) {
      const nat = nativosDe(nativos, g);
      const sel = cad.operacao[g];
      return [
        ...nat.map((nome) => ({ nome, marcado: sel.includes(nome), sinal: nativos.sinais?.includes(nome) })),
        ...sel.filter((nome) => !nat.includes(nome)).map((nome) => ({ nome, marcado: true, custom: true })),
      ];
    }
    const nat = alarmesDe(nativos, isolamento);
    const escolhido = (nome: string) => cad.alarmes.find((p) => igual(p.nome, nome));
    return [
      // O evento gravado vale mais que o do tipo: o ponto aparece no grupo em que está.
      ...nat.filter((p) => (escolhido(p.nome)?.evento ?? p.evento) === g).map((p) => ({
        nome: p.nome, marcado: !!escolhido(p.nome), semOrigem: p.sem_origem, parametro: p.parametro, valor: escolhido(p.nome)?.parametro,
      })),
      ...cad.alarmes.filter((p) => p.evento === g && !nat.some((x) => igual(x.nome, p.nome))).map((p) => ({ nome: p.nome, marcado: true, custom: true, semOrigem: p.sem_origem })),
    ];
  };
  const mudarPonto = (g: Grupo, nome: string, v: boolean) =>
    setCad((c) => {
      if (ehOperacao(g)) return { ...c, operacao: { ...c.operacao, [g]: v ? [...c.operacao[g], nome] : c.operacao[g].filter((x) => x !== nome) } };
      const resto = c.alarmes.filter((p) => !igual(p.nome, nome));
      const nat = nativos.alarme?.find((p) => igual(p.nome, nome));
      return { ...c, alarmes: v ? [...resto, { nome, evento: g, sem_origem: nat ? nat.sem_origem : true, parametro: nat?.parametro?.padrao ?? null }] : resto };
    });
  const mudarValor = (nome: string, v: number | null) =>
    setCad((c) => ({ ...c, alarmes: c.alarmes.map((p) => (igual(p.nome, nome) ? { ...p, parametro: v } : p)) }));

  const conferir = (): string | null => {
    if (!possuiScs) return null;
    if (cad.grupos.includes('comando') && prazo !== null && !(Number.isInteger(prazo) && prazo >= PRAZO.min && prazo <= PRAZO.max)) {
      return `O prazo do retorno vai de ${PRAZO.min} a ${PRAZO.max} segundos.`;
    }
    for (const p of cad.alarmes) {
      const lim = nativos.alarme?.find((x) => igual(x.nome, p.nome))?.parametro;
      if (lim && !(typeof p.parametro === 'number' && p.parametro >= lim.min && p.parametro <= lim.max)) return `${p.nome}: informe um valor de ${lim.min} a ${lim.max}.`;
    }
    return null;
  };
  const doEnvio = () => ({ ...paraEnvio(cad, possuiScs, prazo), ...(temIsolamento ? { isolamento } : {}) });
  const semOrigem = possuiScs && GRUPOS.some((g) => pontosDo(g).some((p) => p.semOrigem && p.marcado));

  const podeSalvar = mode === 'create' ? !!tipoId && !saving : !saving;

  const salvar = async () => {
    const invalido = conferir();
    setErro(invalido);
    if (invalido) return;
    setSaving(true);
    try {
      if (mode === 'create') {
        const resp = await equipamentosApi.criarEquipamentoRapido(unidadeId, tipoId, undefined, tag || undefined, {
          localizacao_especifica: localizacao || undefined,
          ...doEnvio(),
        });
        onCreated?.(resp.data);
      } else if (equipmentId) {
        await equipamentosApi.editarCadastroUnifilar(equipmentId, {
          tag: tag,
          localizacao_especifica: localizacao,
          ...(tipoTrocado ? { tipo_equipamento_id: tipoId } : {}),
          ...doEnvio(),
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
            {erro && <div role="alert" className="text-xs px-2 py-1 rounded bg-red-500/15 text-red-600 dark:text-red-400">{erro}</div>}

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

            {/* Supervisão e controle: Possui SCS mostra os grupos do tipo. */}
            {somenteVisual ? (
              <p className="pt-3 border-t text-xs text-muted-foreground">Equipamento só visual no unifilar: sem medição, comando, estado ou alarme.</p>
            ) : (
              <div className="space-y-2 border-t pt-4">
                <h3 className="text-sm font-medium">Supervisão e controle</h3>
                <label className="flex min-h-9 cursor-pointer items-center gap-2.5 touch:min-h-11">
                  <Checkbox checked={possuiScs} onCheckedChange={(v) => setPossuiScs(v === true)} disabled={!tipoId && mode === 'create'} />
                  <span className="text-sm">Possui SCS</span>
                  {!tipoId && mode === 'create' && <span className="text-xs text-muted-foreground">Escolha o tipo primeiro.</span>}
                </label>
                {possuiScs && (
                  <>
                    <div className="rounded-md border">
                      {GRUPOS.filter((g) => grupoVisivel(nativos, g, isolamento, cad)).map((g) => (
                        <GrupoPontos
                          key={g}
                          titulo={TITULO[g]}
                          tom={TOM[g]}
                          nota={g === 'medicao' ? (nativosDe(nativos, 'medicao').length ? undefined : 'Vem do PM ou IED associado na Topologia.') : undefined}
                          rotuloSinais={g === 'comando' ? 'Saídas do painel, ligadas na Topologia' : 'Entradas do painel, ligadas na Topologia'}
                          marcado={cad.grupos.includes(g)}
                          aberto={abertos.includes(g)}
                          pontos={pontosDo(g)}
                          jaExiste={(nome) => nomeEmUso(nativos, cad, isolamento, nome)}
                          onMarcar={(v) => { setCad((c) => marcarGrupo(c, nativos, g, isolamento, v)); abrir(g, v); }}
                          onAbrir={(v) => abrir(g, v)}
                          onPonto={(nome, v) => mudarPonto(g, nome, v)}
                          onValor={mudarValor}
                          onAdicionar={(nome) => mudarPonto(g, nome, true)}
                        >
                          {g === 'comando' && prazo !== null && (
                            <label className="flex flex-wrap items-center gap-1.5 pt-2 text-[13px] text-muted-foreground">
                              Avisar sem confirmação após
                              <Input
                                type="number"
                                inputMode="numeric"
                                aria-label="Prazo do retorno do comando, em segundos"
                                min={PRAZO.min}
                                max={PRAZO.max}
                                value={Number.isNaN(prazo) ? '' : prazo}
                                onChange={(e) => setPrazo(e.target.value === '' ? NaN : Number(e.target.value))}
                                className="h-8 w-20 px-2 text-center text-[13px] tabular-nums touch:h-10"
                              />
                              segundos
                            </label>
                          )}
                        </GrupoPontos>
                      ))}
                      <div role="group" aria-label="Sem comunicação" className="flex min-h-10 items-center gap-2.5 px-3 py-1.5 text-sm text-muted-foreground">
                        <Checkbox checked disabled aria-label="Sem comunicação" />
                        <span className={cn('h-2 w-2 shrink-0 rounded-full', classeTom('neutro'), 'nx-tom-ponto')} aria-hidden />
                        <span className="flex-1">Sem comunicação</span>
                        <span className="text-xs">automático</span>
                      </div>
                    </div>
                    {semOrigem && (
                      <p className="text-xs text-muted-foreground">Ponto sem origem fica no cadastro, mas só notifica depois de ligado na Topologia.</p>
                    )}
                  </>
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
