import { Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { useUserStore } from '@/store/useUserStore';
import { OscEstilo } from './apresentacao';
import { dataHora } from './formato';
import { useConfigRele, useSalvarConfigRele } from './hooks';
import { mensagemErroSync } from './oscilografias.service';
import { COR_CANAL } from './analiseTrip';
import type { CanalConfig, CanalMapeado, CorCanal, TipoCanal } from './tipos';

/**
 * Cadastro do relé para a oscilografia (NEXON-230): mapa dos canais digitais (tipo, função ANSI,
 * fase, nome curto, cor), RTP/RTC real, tensão nominal e ajuste do 78. A análise do trip usa o TIPO
 * do canal, nunca o texto do relé; canal novo chega com o tipo sugerido pelo nome e marcado
 * «sem mapeamento» até alguém salvar.
 */

const TIPOS: Array<{ v: TipoCanal; rotulo: string }> = [
  { v: 'TRIP', rotulo: 'TRIP' },
  { v: 'PARTIDA', rotulo: 'Partida' },
  { v: 'ESTADO_DJ', rotulo: 'Estado do DJ (52)' },
  { v: 'COMANDO_ABRIR', rotulo: 'Comando abrir' },
  { v: 'COMANDO_FECHAR', rotulo: 'Comando fechar' },
  { v: 'BLOQUEIO_86', rotulo: 'Bloqueio 86' },
  { v: 'OUTRO', rotulo: 'Outro' },
];
const CORES: Array<{ v: CorCanal; rotulo: string }> = [
  { v: 'vermelho', rotulo: 'Vermelho' },
  { v: 'ambar', rotulo: 'Âmbar' },
  { v: 'verde', rotulo: 'Verde' },
  { v: 'azul', rotulo: 'Azul' },
  { v: 'cinza', rotulo: 'Cinza' },
  { v: 'roxo', rotulo: 'Roxo' },
];
const COR_DO_TIPO: Record<TipoCanal, CorCanal> = {
  TRIP: 'vermelho', PARTIDA: 'ambar', ESTADO_DJ: 'verde', COMANDO_ABRIR: 'azul', COMANDO_FECHAR: 'azul', BLOQUEIO_86: 'roxo', OUTRO: 'cinza',
};
const SEM_FASE = '-';
/** Mesma grade no cabeçalho (desktop) e nas linhas; no celular, 2 colunas empilhadas. */
const GRADE_CANAL = 'grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1.1fr)_64px_72px_minmax(0,1fr)_minmax(0,0.9fr)]';

/** "120" → 120; vazio → null; inválido → undefined (mostra erro). */
function lerNumero(txt: string): number | null | undefined {
  const t = txt.trim().replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}
const txtNum = (v: number | null | undefined) => (v == null ? '' : String(v).replace('.', ','));

export function ConfigCanaisRele({ equipamentoId, oscId, aberto, onFechar }: {
  equipamentoId: string;
  oscId?: string;
  aberto: boolean;
  onFechar: () => void;
}) {
  const cfg = useConfigRele(equipamentoId, oscId, aberto);
  const salvar = useSalvarConfigRele();
  const podeEditar = useUserStore((s) => s.hasPermission('equipamentos.manage'));
  const [canais, setCanais] = useState<CanalConfig[]>([]);
  const [rtp, setRtp] = useState('');
  const [rtc, setRtc] = useState('');
  const [vn, setVn] = useState('');
  const [aj78, setAj78] = useState('');

  useEffect(() => {
    const d = cfg.data;
    if (!d || !aberto) return;
    setCanais(d.canais);
    setRtp(txtNum(d.rtp_real));
    setRtc(txtNum(d.rtc_real));
    setVn(txtNum(d.tensao_nominal_kv));
    setAj78(txtNum(d.ajuste_78_graus));
  }, [cfg.data, aberto]);

  const numeros = { rtp: lerNumero(rtp), rtc: lerNumero(rtc), vn: lerNumero(vn), aj78: lerNumero(aj78) };
  const invalido = Object.values(numeros).some((v) => v === undefined);
  const semMapa = canais.filter((c) => c.sem_mapa).length;

  const mudar = (i: number, p: Partial<CanalMapeado>) => setCanais((cs) => cs.map((c, k) => {
    if (k !== i) return c;
    const novo = { ...c, ...p };
    // Trocar o tipo leva a cor padrão dele (se a cor ainda era a padrão do tipo anterior).
    if (p.tipo && c.cor === COR_DO_TIPO[c.tipo]) novo.cor = COR_DO_TIPO[p.tipo];
    if (p.tipo && p.tipo !== 'ESTADO_DJ') novo.contato = null;
    if (p.tipo === 'ESTADO_DJ' && !novo.contato) novo.contato = 'a';
    return novo;
  }));

  const enviar = () => {
    if (invalido) return;
    salvar.mutate(
      {
        equipamento_id: equipamentoId,
        mapa: canais.map(({ origem: _o, visto: _v, sem_mapa: _s, ...c }) => ({ ...c, nome_curto: c.nome_curto.trim() || c.canal })),
        rtp_real: numeros.rtp ?? null,
        rtc_real: numeros.rtc ?? null,
        tensao_nominal_kv: numeros.vn ?? null,
        ajuste_78_graus: numeros.aj78 ?? null,
      },
      { onSuccess: onFechar },
    );
  };

  const d = cfg.data;
  const rel = d?.relacoes_rele;

  return (
    <Dialog open={aberto} onOpenChange={(v) => !v && onFechar()}>
      <DialogContent className="osc max-w-3xl">
        <OscEstilo />
        <DialogHeader>
          <DialogTitle>Canais do relé{d?.rele_nome ? ` · ${d.rele_nome}` : ''}</DialogTitle>
          <DialogDescription>
            O tipo de cada canal decide o zero do gráfico (TRIP, senão partida) e a linha do tempo. O nome do relé não entra na conta.
            {d?.tem_template ? ' Canais conhecidos do modelo já vêm preenchidos.' : ''}
          </DialogDescription>
        </DialogHeader>

        {cfg.isLoading ? (
          <div className="flex flex-col gap-2" aria-busy="true">
            {[0, 1, 2].map((k) => <Skeleton key={k} className="h-16 w-full rounded-lg" />)}
          </div>
        ) : cfg.isError || !d ? (
          <p role="alert" className="text-sm text-muted-foreground">{mensagemErroSync(cfg.error, 'Não foi possível abrir o cadastro do relé.')}</p>
        ) : (
          <div className="flex min-w-0 flex-col gap-5">
            <fieldset disabled={!podeEditar} className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <legend className="sr-only">Relações e ajustes do relé</legend>
              <Campo id="cfg-rtp" rotulo="RTP real" dica={rel?.rtp ? `No relé: ${rel.rtp}` : undefined} valor={rtp} onChange={setRtp} erro={numeros.rtp === undefined} />
              <Campo id="cfg-rtc" rotulo="RTC real" dica={rel?.rtc ? `No relé: ${rel.rtc}` : undefined} valor={rtc} onChange={setRtc} erro={numeros.rtc === undefined} />
              <Campo id="cfg-vn" rotulo="Tensão nominal (kV)" dica="Fase-fase" valor={vn} onChange={setVn} erro={numeros.vn === undefined} />
              <Campo id="cfg-78" rotulo="Ajuste 78 (°)" valor={aj78} onChange={setAj78} erro={numeros.aj78 === undefined} />
            </fieldset>

            <div className="min-w-0">
              <h3 className="m-0 text-sm font-bold">
                Canais digitais
                {semMapa > 0 && <span className="ml-2 rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-bold text-amber-800 dark:text-amber-300">{semMapa} sem mapeamento</span>}
              </h3>
              {canais.length === 0 ? (
                <p className="mt-2 text-sm text-muted-foreground">Nenhuma oscilografia baixada deste relé ainda: os canais aparecem aqui depois da primeira.</p>
              ) : (
                <>
                <div aria-hidden className={cn(GRADE_CANAL, 'mt-2 hidden text-xs font-semibold text-muted-foreground sm:grid')}>
                  <span>Canal</span><span>Tipo</span><span>Função</span><span>Fase</span><span>Nome curto</span><span>Cor</span>
                </div>
                <ul className="m-0 mt-1 flex list-none flex-col p-0">
                  {canais.map((c, i) => (
                    <LinhaCanal key={c.canal} c={c} podeEditar={podeEditar} onChange={(p) => mudar(i, p)} />
                  ))}
                </ul>
                </>
              )}
            </div>
            {d.atualizado_em && (
              <p className="m-0 text-xs text-muted-foreground">
                Alterado em {dataHora(d.atualizado_em)}{d.atualizado_por_nome ? ` por ${d.atualizado_por_nome}` : ''}.
              </p>
            )}
          </div>
        )}

        <DialogFooter className="mt-auto gap-2 sm:gap-0">
          <Button variant="outline" onClick={onFechar}>{podeEditar ? 'Cancelar' : 'Fechar'}</Button>
          {podeEditar && (
            <Button onClick={enviar} disabled={!d || invalido || salvar.isPending}>
              {salvar.isPending && <Loader2 className="animate-spin" aria-hidden />}Salvar canais
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Campo({ id, rotulo, dica, valor, onChange, erro }: {
  id: string; rotulo: string; dica?: string; valor: string; onChange: (v: string) => void; erro: boolean;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-xs font-semibold text-muted-foreground">{rotulo}</label>
      <Input id={id} inputMode="decimal" value={valor} onChange={(e) => onChange(e.target.value)} aria-invalid={erro} className={cn('h-9 tabular-nums', erro && 'border-destructive')} />
      {erro ? <span className="text-xs text-destructive">Número maior que zero</span> : dica ? <span className="text-xs text-muted-foreground">{dica}</span> : null}
    </div>
  );
}

function LinhaCanal({ c, podeEditar, onChange }: { c: CanalConfig; podeEditar: boolean; onChange: (p: Partial<CanalMapeado>) => void }) {
  const idBase = `canal-${c.canal.replace(/\W/g, '_')}`;
  return (
    <li className={cn(GRADE_CANAL, 'border-t border-border/60 py-3 sm:items-end')}>
      <div className="col-span-2 min-w-0 sm:col-span-1">
        <p className="m-0 truncate text-sm font-bold" title={c.descricao}>
          {c.canal}
          {c.sem_mapa && <span className="ml-1.5 text-xs font-bold text-amber-700 dark:text-amber-300">sem mapeamento</span>}
          {!c.visto && <span className="ml-1.5 text-xs font-semibold text-muted-foreground">não visto</span>}
        </p>
        <p className="m-0 truncate text-xs text-muted-foreground" title={c.descricao}>{c.descricao || '—'}</p>
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        <label htmlFor={`${idBase}-tipo`} className="text-xs text-muted-foreground sm:sr-only">Tipo</label>
        <div className="flex gap-1">
          <Select value={c.tipo} onValueChange={(v) => onChange({ tipo: v as TipoCanal })} disabled={!podeEditar}>
            <SelectTrigger id={`${idBase}-tipo`} className="h-9 min-w-0 flex-1"><SelectValue /></SelectTrigger>
            <SelectContent>{TIPOS.map((t) => <SelectItem key={t.v} value={t.v}>{t.rotulo}</SelectItem>)}</SelectContent>
          </Select>
          {c.tipo === 'ESTADO_DJ' && (
            <Select value={c.contato ?? 'a'} onValueChange={(v) => onChange({ contato: v as 'a' | 'b', nome_curto: v === 'b' ? '52 aberto' : '52 fechado' })} disabled={!podeEditar}>
              <SelectTrigger aria-label="Contato" className="h-9 w-[64px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="a">52a</SelectItem>
                <SelectItem value="b">52b</SelectItem>
              </SelectContent>
            </Select>
          )}
        </div>
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        <label htmlFor={`${idBase}-funcao`} className="text-xs text-muted-foreground sm:sr-only">Função ANSI</label>
        <Input id={`${idBase}-funcao`} value={c.funcao ?? ''} maxLength={8} onChange={(e) => onChange({ funcao: e.target.value.toUpperCase() || null })} disabled={!podeEditar} className="h-9" />
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        <label htmlFor={`${idBase}-fase`} className="text-xs text-muted-foreground sm:sr-only">Fase</label>
        <Select value={c.fase ?? SEM_FASE} onValueChange={(v) => onChange({ fase: v === SEM_FASE ? null : (v as CanalMapeado['fase']) })} disabled={!podeEditar}>
          <SelectTrigger id={`${idBase}-fase`} className="h-9"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={SEM_FASE}>—</SelectItem>
            {(['A', 'B', 'C', 'N'] as const).map((f) => <SelectItem key={f} value={f}>{f}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        <label htmlFor={`${idBase}-nome`} className="text-xs text-muted-foreground sm:sr-only">Nome curto</label>
        <Input id={`${idBase}-nome`} value={c.nome_curto} maxLength={24} onChange={(e) => onChange({ nome_curto: e.target.value })} disabled={!podeEditar} className="h-9" />
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        <label htmlFor={`${idBase}-cor`} className="text-xs text-muted-foreground sm:sr-only">Cor</label>
        <Select value={c.cor} onValueChange={(v) => onChange({ cor: v as CorCanal })} disabled={!podeEditar}>
          <SelectTrigger id={`${idBase}-cor`} className="h-9">
            <span className="flex min-w-0 items-center gap-2">
              <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: COR_CANAL[c.cor] }} />
              <SelectValue />
            </span>
          </SelectTrigger>
          <SelectContent>{CORES.map((k) => <SelectItem key={k.v} value={k.v}>{k.rotulo}</SelectItem>)}</SelectContent>
        </Select>
      </div>
    </li>
  );
}
