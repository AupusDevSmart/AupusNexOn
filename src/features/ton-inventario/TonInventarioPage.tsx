import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, BookOpen, Cpu, FileDown, Plus, Trash2, Upload, Usb, Wrench } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/config/api";
import { Layout } from "@/components/common/Layout";
import { TitleCard } from "@/components/common/title-card";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatApiError } from "@/utils/api-error";
import { ESP_FILTERS, escutarMacAposGravar, flashESP32 } from "@/features/supervisorio/components/esp-flash";

/**
 * Inventário das placas TON (SN físico) + etiquetas A para a Elgin i8.
 * O SN é o sequencial global (000001…), dado pelo NexON; o MAC é a identidade da placa.
 * O PDF sai do mesmo gerador já testado na impressora (1 bit, 203 dpi, folhas 72 x 210 mm).
 */

interface Ton {
  seq: number;
  tipo: number;
  versao: "V1" | "V2";
  mac: string;
  observacao: string | null;
  criado_em: string;
  impresso_em: string | null;
  defeito: boolean;
  defeito_obs: string | null;
  defeito_em: string | null;
  sn_completo: string;
  sn_etiqueta: string;
  equipamento: { id: string; nome: string; unidade: string | null; planta: string | null } | null;
}
interface Resposta { tons: Ton[]; proximo_seq: number; manual_url: string }

const corpo = (r: any) => r?.data?.data?.data ?? r?.data?.data ?? r?.data;
const seq6 = (n: number) => String(n).padStart(6, "0");
const modelo = (t: { tipo: number; versao: string }) => `TON ${t.tipo}${t.versao === "V2" ? "00" : ""}`;
const dataCurta = (s: string | null) => (s ? new Date(s).toLocaleDateString("pt-BR") : "—");

type Modo = "marcadas" | "faixa" | "pendentes";
type Situacao = "todas" | "instaladas" | "estoque" | "defeito";

export function TonInventarioPage() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["ton-inventario"],
    queryFn: async (): Promise<Resposta> => corpo(await api.get("/ton-inventario")),
  });
  const tons = q.data?.tons ?? [];
  const [busca, setBusca] = useState("");
  const [fModelo, setFModelo] = useState("todos");
  const [fSituacao, setFSituacao] = useState<Situacao>("todas");
  const [defeitoDe, setDefeitoDe] = useState<Ton | null>(null);
  const [marcadas, setMarcadas] = useState<Set<number>>(new Set());
  const [modo, setModo] = useState<Modo>("marcadas");
  const [faixaDe, setFaixaDe] = useState("");
  const [faixaQtd, setFaixaQtd] = useState("12");
  const [porFolha, setPorFolha] = useState<"12" | "9">("12");
  const [cadastroAberto, setCadastroAberto] = useState(false);
  const [importAberto, setImportAberto] = useState(false);
  const [gerando, setGerando] = useState(false);
  // Texto da tarja "DEFEITO:" na etiqueta, por SN (sem entrada = observação do cadastro).
  const [textoDefeito, setTextoDefeito] = useState<Record<number, string>>({});

  // Modelos presentes no inventário (ordem: tipo, depois versão).
  const modelos = useMemo(() => {
    const m = new Map<string, string>();
    [...tons].sort((a, b) => a.tipo - b.tipo || a.versao.localeCompare(b.versao))
      .forEach((t) => m.set(`${t.tipo}-${t.versao}`, `${modelo(t)} (${t.versao})`));
    return [...m.entries()];
  }, [tons]);
  const contagem = useMemo(() => ({
    instaladas: tons.filter((t) => t.equipamento).length,
    estoque: tons.filter((t) => !t.equipamento).length,
    defeito: tons.filter((t) => t.defeito).length,
  }), [tons]);

  const visiveis = useMemo(() => {
    const b = busca.trim().toUpperCase().replace(/[-:\s]/g, "");
    const filtradas = tons.filter((t) =>
      (fModelo === "todos" || `${t.tipo}-${t.versao}` === fModelo) &&
      (fSituacao === "todas" ||
        (fSituacao === "instaladas" && !!t.equipamento) ||
        (fSituacao === "estoque" && !t.equipamento) ||
        (fSituacao === "defeito" && t.defeito)));
    if (!b) return filtradas;
    return filtradas.filter((t) =>
      [seq6(t.seq), t.sn_etiqueta, t.mac, modelo(t), t.equipamento?.nome, t.equipamento?.unidade, t.equipamento?.planta]
        .some((x) => String(x ?? "").toUpperCase().replace(/[-:\s]/g, "").includes(b)));
  }, [tons, busca, fModelo, fSituacao]);
  const filtroAtivo = fModelo !== "todos" || fSituacao !== "todas" || !!busca.trim();

  // TONs que entram no PDF, na ordem do SN.
  const paraImprimir = useMemo(() => {
    if (modo === "marcadas") return tons.filter((t) => marcadas.has(t.seq));
    if (modo === "pendentes") return tons.filter((t) => !t.impresso_em);
    const de = parseInt(faixaDe, 10), n = parseInt(faixaQtd, 10);
    if (!Number.isFinite(de) || !Number.isFinite(n) || n < 1) return [];
    return tons.filter((t) => t.seq >= de).slice(0, n);
  }, [modo, tons, marcadas, faixaDe, faixaQtd]);
  const nFolhas = Math.ceil(paraImprimir.length / Number(porFolha));
  const comDefeitoNoPdf = paraImprimir.filter((t) => t.defeito);
  const textoTarja = (t: Ton) => textoDefeito[t.seq] ?? t.defeito_obs ?? "";

  const alternar = (seq: number, v: boolean) =>
    setMarcadas((s) => { const n = new Set(s); v ? n.add(seq) : n.delete(seq); return n; });
  const todasVisiveisMarcadas = visiveis.length > 0 && visiveis.every((t) => marcadas.has(t.seq));
  const marcarVisiveis = (v: boolean) =>
    setMarcadas((s) => { const n = new Set(s); for (const t of visiveis) v ? n.add(t.seq) : n.delete(t.seq); return n; });

  const remover = useMutation({
    mutationFn: async (seq: number) => api.delete(`/ton-inventario/${seq}`),
    onSuccess: (_r, seq) => { toast.success(`SN ${seq6(seq)} removido`); qc.invalidateQueries({ queryKey: ["ton-inventario"] }); },
    onError: (e) => toast.error(formatApiError(e)),
  });

  const gerarPdf = async () => {
    if (!paraImprimir.length) return;
    // Abre a aba antes do await (senão o navegador bloqueia como pop-up).
    const aba = window.open("", "_blank");
    setGerando(true);
    try {
      const r = await api.post("/ton-inventario/etiquetas",
        {
          seqs: paraImprimir.map((t) => t.seq),
          por_folha: Number(porFolha),
          defeitos: Object.fromEntries(comDefeitoNoPdf.map((t) => [String(t.seq), textoTarja(t).trim()])),
        },
        { responseType: "blob" });
      const url = URL.createObjectURL(new Blob([r.data], { type: "application/pdf" }));
      if (aba) aba.location.href = url;
      else { const a = document.createElement("a"); a.href = url; a.download = "Etiquetas_TON_i8.pdf"; a.click(); }
      toast.success(`${paraImprimir.length} etiqueta(s), ${nFolhas} folha(s) de ${porFolha}`);
      qc.invalidateQueries({ queryKey: ["ton-inventario"] });
    } catch (e: any) {
      aba?.close();
      let msg = formatApiError(e);
      const d = e?.response?.data;
      if (d instanceof Blob) { try { msg = JSON.parse(await d.text())?.message ?? msg; } catch { /* mantém */ } }
      toast.error(`PDF não gerado: ${msg}`);
    } finally {
      setGerando(false);
    }
  };

  return (
    <Layout>
      <Layout.Main>
        <div className="flex w-full flex-col gap-4">
          <TitleCard
            title="TONs"
            icon={Cpu}
            count={tons.length}
            description={
              <span>
                SN e MAC de cada placa, e etiquetas para a Elgin i8.{" "}
                {q.data?.manual_url && (
                  <a href={q.data.manual_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium underline underline-offset-2">
                    <BookOpen className="h-3.5 w-3.5" /> Manual (QR da etiqueta)
                  </a>
                )}
              </span>
            }
            actions={
              <div className="flex gap-2">
                <Button variant="outline" onClick={() => setImportAberto(true)}><Upload className="mr-2 h-4 w-4" />Importar do scanner</Button>
                <Button onClick={() => setCadastroAberto(true)}><Plus className="mr-2 h-4 w-4" />Cadastrar TON</Button>
              </div>
            }
          />

          {/* Impressão */}
          <section className="flex flex-wrap items-end gap-3 rounded-md border p-3" aria-label="Gerar etiquetas">
            <div className="flex flex-col gap-1">
              <Label className="text-xs">Quais entram no PDF</Label>
              <Select value={modo} onValueChange={(v) => setModo(v as Modo)}>
                <SelectTrigger className="h-9 w-[210px]"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="marcadas">Marcadas na lista</SelectItem>
                  <SelectItem value="faixa">A partir de um SN</SelectItem>
                  <SelectItem value="pendentes">Ainda não impressas</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {modo === "faixa" && (
              <>
                <div className="flex flex-col gap-1">
                  <Label htmlFor="faixa-de" className="text-xs">A partir do SN</Label>
                  <Input id="faixa-de" inputMode="numeric" className="h-9 w-24" placeholder="ex.: 13" value={faixaDe} onChange={(e) => setFaixaDe(e.target.value)} />
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor="faixa-qtd" className="text-xs">Quantidade</Label>
                  <Input id="faixa-qtd" inputMode="numeric" className="h-9 w-20" value={faixaQtd} onChange={(e) => setFaixaQtd(e.target.value)} />
                </div>
              </>
            )}
            <div className="flex flex-col gap-1">
              <Label className="text-xs">Por folha (72 x 210 mm)</Label>
              <Select value={porFolha} onValueChange={(v) => setPorFolha(v as "12" | "9")}>
                <SelectTrigger className="h-9 w-[90px]"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="12">12</SelectItem>
                  <SelectItem value="9">9</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Button onClick={gerarPdf} disabled={!paraImprimir.length || gerando}>
              <FileDown className="mr-2 h-4 w-4" />
              {gerando ? "Gerando…" : paraImprimir.length ? `Gerar PDF · ${paraImprimir.length} etiqueta(s), ${nFolhas} folha(s)` : "Gerar PDF"}
            </Button>
            {paraImprimir.length > 0 && modo !== "marcadas" && (
              <span className="text-xs text-muted-foreground tabular-nums">
                SN {seq6(paraImprimir[0].seq)} a {seq6(paraImprimir[paraImprimir.length - 1].seq)}
              </span>
            )}
            {comDefeitoNoPdf.length > 0 && (
              <div className="basis-full rounded-md border border-red-200 bg-red-50/60 p-2 dark:border-red-900 dark:bg-red-950/30">
                <p className="mb-2 text-xs font-medium text-red-800 dark:text-red-300">
                  Texto do defeito na etiqueta ({comDefeitoNoPdf.length}). Sai numa tarja preta "DEFEITO: …" no lugar de "5 Vcc / 5 A". Cabem uns 34 caracteres; em branco, a etiqueta sai sem tarja.
                </p>
                <div className="flex flex-col gap-1.5">
                  {comDefeitoNoPdf.map((t) => {
                    const v = textoTarja(t);
                    return (
                      <div key={t.seq} className="flex items-center gap-2">
                        <span className="w-36 shrink-0 text-xs tabular-nums">{t.sn_etiqueta}</span>
                        <Input
                          className="h-8 max-w-md text-xs"
                          maxLength={60}
                          placeholder="ex.: AN1 morto, relé 3 não arma"
                          value={v}
                          onChange={(e) => setTextoDefeito((m) => ({ ...m, [t.seq]: e.target.value }))}
                          aria-label={`Texto do defeito na etiqueta de ${t.sn_etiqueta}`}
                        />
                        <span className={`text-[11px] tabular-nums ${v.trim().length > 34 ? "text-red-600" : "text-muted-foreground"}`}>
                          {v.trim().length}/34{v.trim().length > 34 ? " · será cortado" : ""}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
            <p className="basis-full text-xs text-muted-foreground">
              Para escrever o defeito de outra TON, marque-a como com defeito pela chave inglesa na lista.{" "}
              Imprima pelo Chrome: papel <b>80(72.1) x 210 mm</b>, escala <b>Tamanho real</b>, margens <b>Nenhuma</b>. Na última folha, as vagas que sobram ficam em branco.
            </p>
          </section>

          {/* Lista */}
          <div className="flex flex-wrap items-center gap-3">
            <Input className="h-9 max-w-xs" placeholder="Buscar por SN, MAC, modelo ou usina" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar TON" />
            <Select value={fModelo} onValueChange={setFModelo}>
              <SelectTrigger className="h-9 w-[170px]" aria-label="Filtrar por modelo"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos os modelos</SelectItem>
                {modelos.map(([k, rotulo]) => <SelectItem key={k} value={k}>{rotulo}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={fSituacao} onValueChange={(v) => setFSituacao(v as Situacao)}>
              <SelectTrigger className="h-9 w-[190px]" aria-label="Filtrar por situação"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="todas">Todas as situações</SelectItem>
                <SelectItem value="instaladas">Instaladas ({contagem.instaladas})</SelectItem>
                <SelectItem value="estoque">Em estoque ({contagem.estoque})</SelectItem>
                <SelectItem value="defeito">Com defeito ({contagem.defeito})</SelectItem>
              </SelectContent>
            </Select>
            {filtroAtivo && (
              <>
                <span className="text-xs text-muted-foreground tabular-nums">{visiveis.length} de {tons.length}</span>
                <button type="button" className="text-xs text-muted-foreground hover:text-foreground hover:underline"
                  onClick={() => { setBusca(""); setFModelo("todos"); setFSituacao("todas"); }}>
                  Limpar filtros
                </button>
              </>
            )}
            {marcadas.size > 0 && (
              <button type="button" className="text-xs text-muted-foreground hover:text-foreground hover:underline" onClick={() => setMarcadas(new Set())}>
                Desmarcar {marcadas.size}
              </button>
            )}
          </div>
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="w-10 px-3 py-2"><Checkbox aria-label="Marcar todas da lista" checked={todasVisiveisMarcadas} onCheckedChange={(v) => marcarVisiveis(v === true)} /></th>
                  <th className="px-3 py-2 font-medium">SN</th>
                  <th className="px-3 py-2 font-medium">Etiqueta</th>
                  <th className="px-3 py-2 font-medium">Modelo</th>
                  <th className="px-3 py-2 font-medium">MAC</th>
                  <th className="px-3 py-2 font-medium">Instalada em</th>
                  <th className="px-3 py-2 font-medium">Impressa</th>
                  <th className="w-20 px-3 py-2"><span className="sr-only">Ações</span></th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {q.isLoading ? (
                  <tr><td colSpan={8} className="px-3 py-6 text-center text-muted-foreground">Carregando…</td></tr>
                ) : visiveis.length === 0 ? (
                  <tr><td colSpan={8} className="px-3 py-6 text-center text-muted-foreground">
                    {tons.length ? "Nenhuma TON com esses filtros." : "Nenhuma TON cadastrada. Cadastre uma ou importe a tabela do scanner."}
                  </td></tr>
                ) : visiveis.map((t) => (
                  <tr key={t.seq} className={paraImprimir.some((p) => p.seq === t.seq) ? "bg-primary/5" : "hover:bg-muted/40"}>
                    <td className="px-3 py-2"><Checkbox aria-label={`Marcar SN ${seq6(t.seq)}`} checked={marcadas.has(t.seq)} onCheckedChange={(v) => alternar(t.seq, v === true)} /></td>
                    <td className="px-3 py-2 font-semibold tabular-nums">{seq6(t.seq)}</td>
                    <td className="px-3 py-2 tabular-nums">{t.sn_etiqueta}</td>
                    <td className="px-3 py-2">{modelo(t)} <span className="text-xs text-muted-foreground">({t.versao})</span></td>
                    <td className="px-3 py-2 font-mono text-xs">{t.mac}</td>
                    <td className="px-3 py-2 text-xs">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {t.equipamento ? <span>{t.equipamento.unidade ?? "—"}<span className="text-muted-foreground"> · {t.equipamento.nome}</span></span> : <span className="text-muted-foreground">estoque</span>}
                        {t.defeito && (
                          <span title={t.defeito_obs ?? "Com defeito"}
                            className="inline-flex items-center gap-1 rounded border border-red-300 bg-red-50 px-1.5 py-0.5 text-[11px] font-medium text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
                            <AlertTriangle className="h-3 w-3" />defeito{t.defeito_obs ? `: ${t.defeito_obs}` : ""}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-xs tabular-nums text-muted-foreground">{dataCurta(t.impresso_em)}</td>
                    <td className="flex gap-1 px-3 py-2">
                      <Button variant="ghost" size="icon" className={`h-7 w-7 ${t.defeito ? "text-red-600" : ""}`}
                        aria-label={t.defeito ? `Editar defeito do SN ${seq6(t.seq)}` : `Marcar SN ${seq6(t.seq)} com defeito`}
                        title={t.defeito ? "Editar / tirar defeito" : "Marcar com defeito"} onClick={() => setDefeitoDe(t)}>
                        <Wrench className="h-4 w-4" />
                      </Button>
                      <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={`Remover SN ${seq6(t.seq)}`} disabled={remover.isPending}
                        onClick={() => { if (window.confirm(`Remover o SN ${seq6(t.seq)} (${t.mac})? Use só para corrigir cadastro errado.`)) remover.mutate(t.seq); }}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <CadastroDialog open={cadastroAberto} onOpenChange={setCadastroAberto} proximo={q.data?.proximo_seq ?? 1}
          onSalvo={(t) => { qc.invalidateQueries({ queryKey: ["ton-inventario"] }); setMarcadas((s) => new Set(s).add(t.seq)); }} />
        <DefeitoDialog ton={defeitoDe} onClose={() => setDefeitoDe(null)} onSalvo={() => qc.invalidateQueries({ queryKey: ["ton-inventario"] })} />
        <ImportarDialog open={importAberto} onOpenChange={setImportAberto} onSalvo={() => qc.invalidateQueries({ queryKey: ["ton-inventario"] })} />
      </Layout.Main>
    </Layout>
  );
}

/** Sem MAC na serial: a placa está sem firmware (ou com um antigo). Leva a porta para gravar o teste. */
class SemMacError extends Error {
  porta: any;
  constructor(porta: any) { super("A TON não respondeu com o MAC."); this.porta = porta; }
}

/** Firmware de teste de bancada por versão da placa (imprime "[SN] mac=" no boot e no comando `sn`). */
const BIN_TESTE: Record<"V1" | "V2", string> = { V1: "ton-teste-v2.full.bin", V2: "ton-teste-ton-v2.full.bin" };

/**
 * Lê o MAC pela USB (Web Serial): manda `sn` e procura o MAC no que a TON imprime. Chrome/Edge desktop.
 * O seletor só lista conversores USB de ESP32 (Espressif, CP210x, CH340, FTDI, PL2303).
 */
async function lerMacUsb(portaPrevia?: any): Promise<string> {
  const serial = (navigator as any).serial;
  if (!serial) throw new Error("Este navegador não lê USB. Use Chrome ou Edge no computador.");
  const porta = portaPrevia ?? await serial.requestPort({ filters: ESP_FILTERS });
  if (porta.readable || porta.writable) await porta.close().catch(() => undefined);
  await porta.open({ baudRate: 115200 });
  const dec = new TextDecoder();
  let texto = "";
  const leitor = porta.readable.getReader();
  try {
    const w = porta.writable.getWriter();
    await w.write(new TextEncoder().encode("sn\r\n"));
    w.releaseLock();
    const fim = Date.now() + 8000;
    const padroes = [/\[SN\]\s*mac=((?:[0-9A-F]{2}:){5}[0-9A-F]{2})/i, /\[BOOT\]\s*MAC:\s*((?:[0-9A-F]{2}:){5}[0-9A-F]{2})/i, /TON-([0-9A-F]{12})\b/i];
    while (Date.now() < fim) {
      const r = await Promise.race([leitor.read(), new Promise<{ value?: undefined; done: boolean }>((ok) => setTimeout(() => ok({ done: false }), 500))]);
      if (r.value) texto += dec.decode(r.value as Uint8Array, { stream: true });
      for (const p of padroes) {
        const m = texto.match(p);
        if (m) {
          const h = m[1].replace(/:/g, "").toUpperCase();
          return h.match(/.{2}/g)!.join(":");
        }
      }
      if (r.done) break;
    }
  } finally {
    await leitor.cancel().catch(() => undefined);
    leitor.releaseLock();
    await porta.close().catch(() => undefined);
  }
  throw new SemMacError(porta);
}

function CadastroDialog({ open, onOpenChange, proximo, onSalvo }: {
  open: boolean; onOpenChange: (v: boolean) => void; proximo: number; onSalvo: (t: Ton) => void;
}) {
  const [tipo, setTipo] = useState("1");
  const [versao, setVersao] = useState<"V1" | "V2">("V2");
  const [mac, setMac] = useState("");
  const [seq, setSeq] = useState("");
  const [lendo, setLendo] = useState(false);
  const [semMacPorta, setSemMacPorta] = useState<any>(null);
  const [gravando, setGravando] = useState(false);
  const [logGrav, setLogGrav] = useState("");
  const [defeito, setDefeito] = useState(false);
  const [defeitoObs, setDefeitoObs] = useState("");
  const salvar = useMutation({
    mutationFn: async () => corpo(await api.post("/ton-inventario", {
      tipo: Number(tipo), versao, mac: mac.trim(), ...(seq.trim() ? { seq: Number(seq) } : {}),
      ...(defeito ? { defeito: true, defeito_obs: defeitoObs.trim() || undefined } : {}),
    })) as Ton,
    onSuccess: (t) => {
      toast.success(`Cadastrada: SN ${seq6(t.seq)} · ${t.sn_etiqueta}`);
      onSalvo(t);
      setMac(""); setSeq(""); setSemMacPorta(null); setLogGrav(""); setDefeito(false); setDefeitoObs(""); // tipo e versão ficam: cadastro em lote
    },
    onError: (e) => toast.error(formatApiError(e)),
  });
  const ler = async (portaPrevia?: any) => {
    setLendo(true);
    try {
      setMac(await lerMacUsb(portaPrevia));
      setSemMacPorta(null);
    } catch (e: any) {
      if (e instanceof SemMacError) setSemMacPorta(e.porta);
      else if (e?.name !== "NotFoundError") toast.error(e?.message ?? String(e));
    } finally { setLendo(false); }
  };
  const gravarTeste = async () => {
    const bin = BIN_TESTE[versao];
    if (!window.confirm(`Gravar o firmware de TESTE da ${versao} nesta TON?\n\nO que estiver gravado nela é substituído. Depois de instalada, ela recebe o firmware definitivo pelo diagrama IoT.`)) return;
    setGravando(true); setLogGrav("Baixando o firmware de teste…");
    try {
      const resp = await fetch(`/iot-compile/prebuilt/${bin}`);
      const data = await resp.json().catch(() => ({}));
      if (!data?.firmware) throw new Error("Firmware de teste não encontrado no servidor.");
      let portaGravada: any = null;
      const ok = await flashESP32(data.firmware, (m) => setLogGrav(m), 0x0, (p) => { portaGravada = p; }, semMacPorta ?? undefined);
      if (!ok) throw new Error("Falha na gravação. Segure BOOT, aperte RST, solte BOOT e tente de novo.");
      const lido = await escutarMacAposGravar(portaGravada, (m) => setLogGrav(m));
      if (lido) {
        setMac(lido); setSemMacPorta(null); setLogGrav("");
        toast.success(`Firmware de teste gravado · MAC ${lido}`);
      } else {
        toast.warning("Gravado, mas o MAC não apareceu. Aperte RST na placa e clique em Ler pela USB.");
      }
    } catch (e: any) {
      toast.error(e?.message ?? String(e));
    } finally { setGravando(false); }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Cadastrar TON</DialogTitle>
          <DialogDescription>O SN é o próximo da sequência: <b className="tabular-nums">{seq6(proximo)}</b>. Anote-o na placa. Tipo e versão continuam marcados para a próxima.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <Label className="text-xs">Tipo</Label>
              <Select value={tipo} onValueChange={setTipo}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="1">TON 1 · base</SelectItem>
                  <SelectItem value="2">TON 2 · LoRa</SelectItem>
                  <SelectItem value="3">TON 3 · relés</SelectItem>
                  <SelectItem value="4">TON 4 · LoRa + relés</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1">
              <Label className="text-xs">Versão da placa</Label>
              <Select value={versao} onValueChange={(v) => setVersao(v as "V1" | "V2")}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="V1">V1 (TON 1–4)</SelectItem>
                  <SelectItem value="V2">V2 (TON 100–400)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="ton-mac" className="text-xs">MAC (o do WiFi, linha [BOOT] MAC)</Label>
            <div className="flex gap-2">
              <Input id="ton-mac" className="font-mono" placeholder="28:37:2F:9D:8E:08" value={mac} onChange={(e) => setMac(e.target.value)} />
              <Button type="button" variant="outline" onClick={() => ler()} disabled={lendo || gravando}><Usb className="mr-2 h-4 w-4" />{lendo ? "Lendo…" : "Ler pela USB"}</Button>
            </div>
            {semMacPorta && !mac && (
              <div className="mt-2 flex flex-col gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                <p>
                  <b>A TON não mostrou o MAC.</b> Ela deve estar sem firmware (ou com um antigo). Grave o firmware de teste da{" "}
                  <b>{versao}</b> e o MAC é lido em seguida. Confira a versão da placa acima antes.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" onClick={gravarTeste} disabled={gravando || lendo}>
                    {gravando ? "Gravando…" : `Gravar firmware de teste (${versao})`}
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => ler(semMacPorta)} disabled={gravando || lendo}>
                    Tentar ler de novo
                  </Button>
                </div>
                {logGrav && <p className="font-mono text-[11px] text-muted-foreground">{logGrav}</p>}
              </div>
            )}
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="ton-seq" className="text-xs">SN já anotado na placa (opcional)</Label>
            <Input id="ton-seq" inputMode="numeric" className="w-32" placeholder={seq6(proximo)} value={seq} onChange={(e) => setSeq(e.target.value)} />
          </div>
          <div className="flex flex-col gap-2 rounded-md border p-3">
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={defeito} onCheckedChange={(v) => setDefeito(v === true)} />
              Placa com defeito
            </label>
            {defeito && (
              <Input placeholder="O que tem? (ex.: AN1 morto, RS485 não responde)" maxLength={300} value={defeitoObs} onChange={(e) => setDefeitoObs(e.target.value)} aria-label="Descrição do defeito" />
            )}
          </div>
        </div>
        <DialogFooter className="mt-auto">
          <Button variant="outline" onClick={() => onOpenChange(false)}>Fechar</Button>
          <Button onClick={() => salvar.mutate()} disabled={!mac.trim() || salvar.isPending}>{salvar.isPending ? "Salvando…" : "Cadastrar"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DefeitoDialog({ ton, onClose, onSalvo }: { ton: Ton | null; onClose: () => void; onSalvo: () => void }) {
  const [obs, setObs] = useState("");
  const [abertoPara, setAbertoPara] = useState<number | null>(null);
  if (ton && abertoPara !== ton.seq) { setAbertoPara(ton.seq); setObs(ton.defeito_obs ?? ""); }
  const salvar = useMutation({
    mutationFn: async (defeito: boolean) =>
      corpo(await api.patch(`/ton-inventario/${ton!.seq}/defeito`, { defeito, ...(defeito && obs.trim() ? { defeito_obs: obs.trim() } : {}) })),
    onSuccess: (_r, defeito) => {
      toast.success(defeito ? `SN ${seq6(ton!.seq)} marcado com defeito` : `SN ${seq6(ton!.seq)} sem defeito`);
      onSalvo(); setAbertoPara(null); onClose();
    },
    onError: (e) => toast.error(formatApiError(e)),
  });
  return (
    <Dialog open={!!ton} onOpenChange={(v) => { if (!v) { setAbertoPara(null); onClose(); } }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{ton?.defeito ? "Defeito da TON" : "Marcar TON com defeito"}</DialogTitle>
          <DialogDescription>
            SN <b className="tabular-nums">{ton ? seq6(ton.seq) : ""}</b> · {ton ? modelo(ton) : ""} · <span className="font-mono">{ton?.mac}</span>
            {ton?.defeito_em ? <> · marcada em {dataCurta(ton.defeito_em)}</> : null}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-1">
          <Label htmlFor="defeito-obs" className="text-xs">O que tem? (opcional)</Label>
          <Textarea id="defeito-obs" maxLength={300} className="min-h-[80px]" placeholder="ex.: AN1 morto, RS485 não responde" value={obs} onChange={(e) => setObs(e.target.value)} />
        </div>
        <DialogFooter className="mt-auto gap-2">
          {ton?.defeito && (
            <Button variant="outline" onClick={() => salvar.mutate(false)} disabled={salvar.isPending}>Tirar defeito</Button>
          )}
          <Button variant="destructive" onClick={() => salvar.mutate(true)} disabled={salvar.isPending}>
            {salvar.isPending ? "Salvando…" : ton?.defeito ? "Salvar" : "Marcar com defeito"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ImportarDialog({ open, onOpenChange, onSalvo }: { open: boolean; onOpenChange: (v: boolean) => void; onSalvo: () => void }) {
  const [texto, setTexto] = useState("");
  const [resultado, setResultado] = useState<{ lidos: number; inseridos: number; ja_existiam: number; conflitos: string[] } | null>(null);
  const importar = useMutation({
    mutationFn: async () => corpo(await api.post("/ton-inventario/importar", { texto })),
    onSuccess: (r) => { setResultado(r); onSalvo(); toast.success(`${r.inseridos} TON(s) importada(s)`); },
    onError: (e) => toast.error(formatApiError(e)),
  });
  return (
    <Dialog open={open} onOpenChange={(v) => { onOpenChange(v); if (!v) { setResultado(null); setTexto(""); } }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Importar do scanner</DialogTitle>
          <DialogDescription>
            No mac-scanner, use "Copiar" (ou selecione a tabela, do SEQ até o SN COMPLETO) e cole aqui. Só entra o que ainda não existe; nada é sobrescrito.
          </DialogDescription>
        </DialogHeader>
        <Textarea className="min-h-[220px] font-mono text-xs" value={texto} onChange={(e) => setTexto(e.target.value)}
          placeholder={"SEQ\tTIPO\tVERSÃO\tMAC\tSN COMPLETO\n00015\tTON 3\tV1\t28:37:2F:9D:8E:08\t3 - V1 - 00015 - 28:37:2F:9D:8E:08"} />
        {resultado && (
          <div className="rounded-md border p-3 text-sm">
            <p>Lidas <b>{resultado.lidos}</b> · novas <b>{resultado.inseridos}</b> · já cadastradas {resultado.ja_existiam}</p>
            {resultado.conflitos.length > 0 && (
              <div className="mt-2 text-amber-700 dark:text-amber-300">
                <p className="font-medium">Não importadas (conflito, confira):</p>
                <ul className="list-inside list-disc text-xs">{resultado.conflitos.map((c) => <li key={c}>{c}</li>)}</ul>
              </div>
            )}
          </div>
        )}
        <DialogFooter className="mt-auto">
          <Button variant="outline" onClick={() => onOpenChange(false)}>Fechar</Button>
          <Button onClick={() => importar.mutate()} disabled={!texto.trim() || importar.isPending}>{importar.isPending ? "Importando…" : "Importar"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default TonInventarioPage;
