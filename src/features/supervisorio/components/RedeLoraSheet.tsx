import { useCallback, useEffect, useState } from 'react';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { api } from '@/config/api';
import { ESP_FILTERS } from './esp-flash';

/**
 * Rede LoRa binária (rev 16, docs/IOT-LORA-PROTOCOLO-BINARIO.md) — sem console nem Swagger.
 *
 * Central (TM, a TON com internet):
 *   "Preparar rede" = gera/manda a chave à TM, cadastra as satélites binárias ligadas a ela no
 *   diagrama (endereço e driver) e reinicia a TM para a chave valer. Pode repetir: a chave não muda.
 * Satélite (SL, só rádio):
 *   "Gravar chave pela USB" = busca os comandos da chave (só administradores) e escreve direto na
 *   placa pela Serial do navegador (`lnx chave` + `lnx end`), depois reinicia pela USB.
 *   A chave não aparece na tela, não vai no firmware e não passa pelo rádio.
 */

export interface SateliteLora { ton_id: string; nome: string; endereco: number; driver: number }

type Props =
  | { open: boolean; onClose: () => void; papel: 'tm'; tonEquipId: string; tonNome: string; satelites: SateliteLora[] }
  | { open: boolean; onClose: () => void; papel: 'sl'; tonEquipId: string; tonNome: string; tmEquipId: string | null; tmNome: string | null; endereco: number };

const DRIVERS: Record<number, string> = { 0: 'descobrir', 1: 'pivô', 2: 'bombeamento' };

const dados = (r: any) => r?.data?.data ?? r?.data;
const erroMsg = (e: any) => {
  const d = e?.response?.data;
  const m = d?.error?.message ?? d?.message ?? d?.data?.message ?? e?.message ?? String(e);
  return Array.isArray(m) ? m.join('; ') : String(m);
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Situacao {
  configurada: boolean; rede: number | null; chave_enviada_em: string | null;
  tons: Array<{ ton_id: string; nome: string | null; endereco: number; driver: number; ultimo_evento: any }>;
}

export function RedeLoraSheet(props: Props) {
  const { open, onClose, papel, tonEquipId, tonNome } = props;
  const [log, setLog] = useState<Array<{ t: string; tom: 'ok' | 'erro' | 'info' }>>([]);
  const [ocupado, setOcupado] = useState(false);
  const [sit, setSit] = useState<Situacao | null>(null);
  const [respostas, setRespostas] = useState<Record<string, string>>({});
  const add = useCallback((t: string, tom: 'ok' | 'erro' | 'info' = 'info') => setLog((l) => [...l, { t, tom }]), []);

  const tmId = papel === 'tm' ? tonEquipId : props.tmEquipId;

  const carregar = useCallback(async () => {
    if (!tmId) return;
    try { setSit(dados(await api.get(`/iot/lora/${tmId}`))); } catch { setSit(null); }
  }, [tmId]);
  useEffect(() => { if (open) void carregar(); }, [open, carregar]);

  // ---------------------------------------------------------------- central
  const preparar = async () => {
    if (papel !== 'tm') return;
    setOcupado(true); setLog([]);
    try {
      add('Mandando a chave e a rede para a central…');
      const c = dados(await api.post(`/iot/lora/${tonEquipId}/configurar`, { rede: sit?.rede ?? 0 }));
      add(c?.criada ? 'Chave da instalação criada e gravada na central.' : 'Central já tinha a chave da instalação: reenviada.', 'ok');
      if (!props.satelites.length) add('Nenhuma satélite binária ligada a esta central no diagrama (marque "Binário" e o endereço nela).', 'erro');
      // A TM só aceita cadastrar satélites com a chave ATIVA (vale no boot): sem ela responde lnx_sem_chave.
      let reiniciou = false;
      const reiniciar = async () => {
        add('Reiniciando a central para a chave valer…');
        try { await api.post(`/iot/lora/${tonEquipId}/reiniciar`); add('Central reiniciando — esperando ela voltar…', 'ok'); }
        catch (e) { add(`Não reiniciou pelo sistema (${erroMsg(e)}): desligue e ligue a central agora.`, 'erro'); }
        reiniciou = true;
        await sleep(20_000);
      };
      for (const s of props.satelites) {
        add(`Cadastrando ${s.nome} (endereço ${s.endereco}, ${DRIVERS[s.driver]})…`);
        const fim = Date.now() + 120_000;
        for (;;) {
          try {
            await api.post(`/iot/lora/${tonEquipId}/tons`, { ton_id: s.ton_id, endereco: s.endereco, driver: s.driver, rota: 0 });
            add(`${s.nome} cadastrada.`, 'ok');
            break;
          } catch (e) {
            const m = erroMsg(e);
            const semChave = /lnx_sem_chave/.test(m);
            const st = Number((e as any)?.response?.status) || 0;   // 500 = timeout do ack (a mensagem vem escondida)
            const semResposta = st >= 500 || /timeout|tempo|sem resposta|nao conectado|não conectado|offline/i.test(m);
            if (semChave && !reiniciou) { await reiniciar(); continue; }
            if ((semChave || semResposta) && reiniciou && Date.now() < fim) { await sleep(5_000); continue; }
            add(`${s.nome}: ${st >= 500 ? 'a central não respondeu (está ligada e online?)' : m}`, 'erro');
            break;
          }
        }
      }
      if (c?.criada && !reiniciou) await reiniciar();
      add('Falta gravar a chave em cada satélite: abra a satélite no diagrama → Rede LoRa → Gravar chave pela USB.');
    } catch (e) {
      add(erroMsg(e), 'erro');
    } finally {
      setOcupado(false); void carregar();
    }
  };

  const consultar = async (tonId: string) => {
    setRespostas((r) => ({ ...r, [tonId]: 'consultando…' }));
    try {
      const d = dados(await api.post(`/iot/lora/ton/${tonId}/consulta`));
      const ev = d?.evento ?? d;
      setRespostas((r) => ({ ...r, [tonId]: ev?.ev === 'resposta' ? `respondeu · BI ${fmtBits(ev.bi)} · BO ${fmtBits(ev.bo)}${typeof ev.ang === 'number' ? ` · ${ev.ang}°` : ''}` : JSON.stringify(ev) }));
    } catch (e) {
      setRespostas((r) => ({ ...r, [tonId]: `sem resposta: ${erroMsg(e)}` }));
    }
  };

  // ---------------------------------------------------------------- satélite (USB)
  const gravarChave = async () => {
    if (papel !== 'sl' || !props.tmEquipId) return;
    if (!('serial' in navigator)) { add('Este navegador não grava pela USB: use Chrome ou Edge.', 'erro'); return; }
    setOcupado(true); setLog([]);
    let port: any = null, reader: any = null, writer: any = null;
    try {
      add('Buscando a chave da instalação na central…');
      const k = dados(await api.get(`/iot/lora/${props.tmEquipId}/chave`));
      const linhaChave: string | undefined = (k?.comandos_sl ?? []).find((l: string) => l.startsWith('lnx chave '));
      if (!linhaChave) throw new Error('A central ainda não tem chave: rode "Preparar rede" nela primeiro.');
      const rede = Number(k?.rede ?? 0);
      add('Escolha a porta USB da satélite (feche o Serial Monitor se estiver aberto).');
      port = await (navigator as any).serial.requestPort({ filters: ESP_FILTERS });
      await port.open({ baudRate: 115200 });
      writer = port.writable.getWriter(); reader = port.readable.getReader();
      const dec = new TextDecoder();
      let buf = '';
      const esperar = async (re: RegExp, ms: number): Promise<string | null> => {
        const fim = Date.now() + ms;
        while (Date.now() < fim) {
          const t = sleep(Math.max(50, fim - Date.now())).then(() => null);
          const r: any = await Promise.race([reader.read(), t]);
          if (!r) break;
          if (r.done) break;
          buf += dec.decode(r.value, { stream: true });
          const m = re.exec(buf);
          if (m) { buf = ''; return m[0]; }
          if (buf.length > 8000) buf = buf.slice(-2000);
        }
        return null;
      };
      const enviar = (l: string) => writer.write(new TextEncoder().encode(l + '\n'));
      // Abrir a porta pode reiniciar o ESP32 (DTR/RTS): solta o reset e espera o boot terminar
      // ("Pronto!") antes de mandar — comando no meio do boot se perde.
      try { await port.setSignals({ dataTerminalReady: false, requestToSend: false }); } catch { /* */ }
      add('Esperando a placa ficar pronta…');
      await esperar(/Pronto!/, 8000);
      await sleep(500);
      const pedir = async (linha: string, re: RegExp) => {
        for (let i = 0; i < 2; i++) {
          buf = '';
          await enviar(linha);
          const r = await esperar(re, 4000);
          if (r) return r;
        }
        return null;
      };
      const r1 = await pedir(linhaChave, /lnx_chave_ok|lnx_\w*(erro|invalid)\w*/);
      if (!r1 || !r1.startsWith('lnx_chave_ok')) throw new Error(`A TON não aceitou a chave (${r1 ?? 'sem resposta na USB'}). Confira se é a satélite certa e se o firmware é o binário.`);
      add('Chave gravada na satélite (lnx chave ****).', 'ok');
      const r2 = await pedir(`lnx end ${props.endereco} ${rede}`, /lnx_end_ok|lnx_\w*(erro|invalid)\w*/);
      if (!r2 || !r2.startsWith('lnx_end_ok')) throw new Error(`A TON não aceitou o endereço ${props.endereco} (${r2 ?? 'sem resposta na USB'}).`);
      add(`Endereço ${props.endereco} na rede ${rede} gravado.`, 'ok');
      add('Reiniciando a satélite pela USB…');
      try {
        await port.setSignals({ dataTerminalReady: false, requestToSend: true });
        await sleep(120);
        await port.setSignals({ dataTerminalReady: false, requestToSend: false });
        add('Satélite reiniciada. Em ~30 s a central começa a consultá-la pelo rádio.', 'ok');
      } catch {
        add('Não deu para reiniciar pela USB: desligue e ligue a satélite.', 'erro');
      }
    } catch (e: any) {
      if (e?.name === 'NotFoundError') add('Nenhuma porta escolhida.', 'erro');
      else add(erroMsg(e), 'erro');
    } finally {
      try { await reader?.cancel(); } catch { /* */ }
      try { reader?.releaseLock(); } catch { /* */ }
      try { writer?.releaseLock(); } catch { /* */ }
      try { await port?.close(); } catch { /* */ }
      setOcupado(false);
    }
  };

  const minhaSl = papel === 'sl' ? sit?.tons.find((t) => t.ton_id === tonEquipId) : undefined;

  return (
    <Sheet open={open} onOpenChange={(o: boolean) => { if (!o && !ocupado) onClose(); }}>
      <SheetContent side="right" className="w-full sm:max-w-xl p-0 flex flex-col gap-0">
        <SheetHeader className="px-5 py-4 border-b shrink-0 space-y-0">
          <SheetTitle>Rede LoRa — {tonNome}</SheetTitle>
          <p className="text-xs text-muted-foreground">
            {papel === 'tm' ? 'Central (tem internet): guarda a chave da instalação e conversa com as satélites pelo rádio.' : `Satélite (só rádio), endereço ${props.endereco}${props.tmNome ? ` · central ${props.tmNome}` : ''}.`}
          </p>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5 text-sm">
          {papel === 'tm' && (
            <>
              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Situação</span>
                  <span className={`text-xs px-2 py-0.5 rounded-full ${sit?.configurada ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' : 'bg-muted text-muted-foreground'}`}>
                    {sit?.configurada ? `rede ${sit.rede} · chave enviada${sit.chave_enviada_em ? ` ${new Date(sit.chave_enviada_em).toLocaleString('pt-BR')}` : ''}` : 'rede não preparada'}
                  </span>
                </div>
                <div className="rounded-md border divide-y">
                  {props.satelites.length === 0 && <div className="p-3 text-muted-foreground">Nenhuma satélite binária ligada a esta central no diagrama.</div>}
                  {props.satelites.map((s) => {
                    const cad = sit?.tons.find((t) => t.ton_id === s.ton_id);
                    return (
                      <div key={s.ton_id} className="p-3 flex items-center gap-3">
                        <div className="flex-1 min-w-0">
                          <div className="font-medium">{s.nome} <span className="text-muted-foreground font-normal">· end. {s.endereco} · {DRIVERS[s.driver]}</span></div>
                          <div className="text-xs text-muted-foreground truncate">
                            {cad ? (respostas[s.ton_id] ?? (cad.ultimo_evento ? `última notícia: ${cad.ultimo_evento.ev}` : 'cadastrada, sem notícia ainda')) : 'não cadastrada na central'}
                          </div>
                        </div>
                        <Button size="sm" variant="outline" disabled={!cad || ocupado} onClick={() => void consultar(s.ton_id)}>Consultar</Button>
                      </div>
                    );
                  })}
                </div>
              </section>
              <Button className="w-full" disabled={ocupado} onClick={() => void preparar()}>
                {ocupado ? 'Preparando…' : 'Preparar rede'}
              </Button>
              <p className="text-xs text-muted-foreground">
                Manda a chave da instalação à central, cadastra as satélites acima e reinicia a central. Pode repetir sem problema: a chave não muda.
              </p>
            </>
          )}

          {papel === 'sl' && (
            <>
              {!props.tmEquipId && <p className="text-red-600">Esta satélite não está ligada por LoRa a uma central no diagrama.</p>}
              {props.tmEquipId && (
                <div className="rounded-md border p-3 text-xs text-muted-foreground">
                  {minhaSl ? `Cadastrada na central (endereço ${minhaSl.endereco}).${minhaSl.ultimo_evento ? ` Última notícia: ${minhaSl.ultimo_evento.ev}.` : ' Sem notícia pelo rádio ainda.'}`
                    : 'Ainda não cadastrada na central: rode "Preparar rede" na central antes.'}
                </div>
              )}
              <Button className="w-full" disabled={ocupado || !props.tmEquipId} onClick={() => void gravarChave()}>
                {ocupado ? 'Gravando…' : 'Gravar chave pela USB'}
              </Button>
              <p className="text-xs text-muted-foreground">
                Com a satélite no cabo USB deste computador. Grava a chave da instalação e o endereço {props.endereco} direto na placa e reinicia. Só uma vez por placa (de novo só se apagar a flash ou trocar a placa).
              </p>
            </>
          )}

          {log.length > 0 && (
            <section className="rounded-md border bg-muted/30 p-3 space-y-1 font-mono text-xs">
              {log.map((l, i) => (
                <div key={i} className={l.tom === 'ok' ? 'text-emerald-600 dark:text-emerald-400' : l.tom === 'erro' ? 'text-red-600 dark:text-red-400' : ''}>{l.t}</div>
              ))}
            </section>
          )}
        </div>
        <div className="px-5 py-3 border-t shrink-0 flex justify-end">
          <Button variant="outline" disabled={ocupado} onClick={onClose}>Fechar</Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function fmtBits(v: unknown): string {
  const n = Number(v);
  if (!Number.isFinite(n)) return '—';
  return n.toString(2).padStart(8, '0').split('').reverse().join('');   // posição 1 primeiro
}
