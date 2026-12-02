import { useEffect, useState } from 'react';
import { FileText, Loader2, Sun } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/config/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { EstadoErro, EstadoVazio, Painel } from '@/core/components/common/padrao';
import { useEstadoLembrado } from '@/hooks/useEstadoLembrado';
import { BarraRelatorio, FolhaPrevia, Parametro } from '@/features/relatorios/molde';
import { EnvioSemanalPainel, msgErro, unwrap } from './envio-compartilhado';

interface Unidade { id: string; nome: string; provedor?: string }

/**
 * Aba "Geração" de Relatórios: boletim semanal da usina (PDF A4 da semana anterior), prévia
 * na tela e envio automático do link do PDF por WhatsApp (destinatários da aba Envio do BDO).
 */
export function BoletimSemanalFvPage() {
  const [unidades, setUnidades] = useState<Unidade[] | null>(null);
  const [unidadeId, setUnidadeId] = useEstadoLembrado('relatorios:boletim-fv:unidade', '');
  const [data, setData] = useState('');
  const [abrindoPdf, setAbrindoPdf] = useState(false);
  const [html, setHtml] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [erroPrevia, setErroPrevia] = useState<string | null>(null);
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    api.get('/monitoramento-fv/notificacao/envio/unidades')
      .then((u) => setUnidades(unwrap(u) ?? []))
      .catch(() => setUnidades([]));
  }, []);

  // Prévia na tela: HTML do boletim da semana anterior da usina escolhida.
  useEffect(() => {
    if (!unidadeId) { setHtml(''); setErroPrevia(null); return; }
    setPreviewLoading(true); setErroPrevia(null); setHtml('');
    const qs = new URLSearchParams({ unidadeId, formato: 'html' });
    if (data) qs.set('data', data);
    api.get(`/relatorios/semanal/preview?${qs.toString()}`, { responseType: 'text' })
      .then((r) => setHtml(typeof r.data === 'string' ? r.data : ''))
      .catch((e) => setErroPrevia(msgErro(e, 'Não foi possível gerar o boletim desta usina.')))
      .finally(() => setPreviewLoading(false));
  }, [unidadeId, data, tentativa]);

  const verPdf = async () => {
    if (!unidadeId) return;
    setAbrindoPdf(true);
    try {
      const qs = new URLSearchParams({ unidadeId, formato: 'pdf' });
      if (data) qs.set('data', data);
      const r = await api.get(`/relatorios/semanal/preview?${qs.toString()}`, { responseType: 'blob' });
      const url = URL.createObjectURL(new Blob([r.data], { type: 'application/pdf' }));
      window.open(url, '_blank');
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e: any) {
      let msg = 'Não foi possível gerar o PDF';
      try { const txt = e?.response?.data && (await e.response.data.text?.()); if (txt) msg = JSON.parse(txt)?.message || msg; } catch { /* */ }
      toast.error(msg);
    } finally { setAbrindoPdf(false); }
  };

  const nomeUsina = unidades?.find((u) => u.id === unidadeId)?.nome;

  return (
    <div>
      <BarraRelatorio
        parametros={
          <>
            <Parametro rotulo="Usina" largura="lg:w-80">
              <Select value={unidadeId} onValueChange={setUnidadeId} disabled={unidades == null}>
                <SelectTrigger>
                  <SelectValue placeholder={unidades == null ? 'Carregando usinas…' : unidades.length ? 'Selecionar usina' : 'Nenhuma usina no envio'} />
                </SelectTrigger>
                <SelectContent>{(unidades ?? []).map((u) => <SelectItem key={u.id} value={u.id}>{u.nome}</SelectItem>)}</SelectContent>
              </Select>
            </Parametro>
            <Parametro rotulo="Data de referência (opcional)" largura="lg:w-48">
              <Input type="date" value={data} onChange={(e) => setData(e.target.value)} />
            </Parametro>
          </>
        }
        acoes={
          <Button variant="outline" onClick={verPdf} disabled={abrindoPdf || !unidadeId}>
            {abrindoPdf ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileText className="mr-2 h-4 w-4" />}
            Ver PDF
          </Button>
        }
      />

      <div className="space-y-6">
        <Painel
          titulo="Boletim semanal de geração"
          descricao={nomeUsina ? `${nomeUsina} · semana anterior${data ? ' à data escolhida' : ''}` : 'PDF A4 de uma página com a semana anterior. Campos sem dado ficam de fora.'}
        >
          {!unidadeId ? (
            <EstadoVazio icone={Sun} titulo="Escolha uma usina" descricao="O boletim da semana anterior aparece aqui." />
          ) : previewLoading ? (
            <div className="mx-auto w-full max-w-[820px] space-y-3" aria-busy="true" aria-label="Gerando boletim">
              <Skeleton className="h-8 w-2/3" />
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-16" />)}
              </div>
              <Skeleton className="h-64 w-full" />
            </div>
          ) : erroPrevia ? (
            <EstadoErro mensagem="Não foi possível gerar o boletim." detalhe={erroPrevia} onTentarDeNovo={() => setTentativa((n) => n + 1)} />
          ) : html ? (
            <FolhaPrevia>
              <iframe title="Boletim semanal" srcDoc={html} className="block border-0" style={{ width: 820, height: 1180 }} />
            </FolhaPrevia>
          ) : null}
        </Painel>

        <EnvioSemanalPainel
          base="/relatorios/semanal"
          nome="boletim semanal de geração"
          descricao="Manda o link do PDF por WhatsApp para os destinatários da aba Envio do BDO."
          vazioAlvos="Sem grupo escolhido nem destinatários cadastrados."
        />
      </div>
    </div>
  );
}

export default BoletimSemanalFvPage;
