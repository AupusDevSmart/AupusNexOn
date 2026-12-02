// @ts-nocheck — RelatorioConsumo é um componente .jsx sem tipos (portado do designer).
import { useEffect, useState } from 'react';
import { FileBarChart2, FileText, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/config/api';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { EstadoErro, EstadoVazio, Painel } from '@/core/components/common/padrao';
import RelatorioConsumo from './RelatorioConsumo.jsx';
import './relatorio-consumo.css';
import { useEstadoLembrado } from '@/hooks/useEstadoLembrado';
import { BarraRelatorio, FolhaPrevia, Parametro } from '../molde';

const unwrap = (r: any) => r?.data?.data ?? r?.data;

interface UnidadeElegivel {
  id: string;
  nome: string;
  ultima: string | null;
}

function online(ultima: string | null): boolean {
  if (!ultima) return false;
  return Date.now() - new Date(ultima).getTime() < 30 * 60 * 1000;
}
function fmtUltima(ultima: string | null): string {
  if (!ultima) return 'sem leitura';
  const d = new Date(ultima);
  return d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

/**
 * Relatório de Gestão de Energia (CONSUMO) POR UNIDADE. Seleciona uma unidade medida
 * (M160/Power Meter) → backend monta o payload real da semana anterior. Unidades OFF no
 * momento também aparecem (têm o medidor). Sem seleção: nada é mostrado (nada de dados fake).
 */
export function ConsumoReportPreview() {
  const [unidades, setUnidades] = useState<UnidadeElegivel[] | null>(null);
  const [unidadeId, setUnidadeId] = useEstadoLembrado<string>('relatorios:consumo:unidade', '');
  const [dados, setDados] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [carregandoPdf, setCarregandoPdf] = useState(false);
  const [erro, setErro] = useState<string>('');
  const [tentativa, setTentativa] = useState(0);

  const abrirPdf = async () => {
    if (!unidadeId) return;
    setCarregandoPdf(true);
    try {
      const r = await api.get(`/relatorios/consumo/preview?unidadeId=${encodeURIComponent(unidadeId)}&formato=pdf`, {
        responseType: 'blob',
      });
      const url = URL.createObjectURL(new Blob([r.data], { type: 'application/pdf' }));
      window.open(url, '_blank');
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e: any) {
      let msg = 'Não foi possível gerar o PDF';
      try {
        const txt = e?.response?.data && (await e.response.data.text?.());
        if (txt) msg = JSON.parse(txt)?.message || msg;
      } catch {
        /* */
      }
      toast.error(msg);
    } finally {
      setCarregandoPdf(false);
    }
  };

  useEffect(() => {
    api
      .get('/relatorios/consumo/unidades')
      .then((r) => setUnidades(unwrap(r) ?? []))
      .catch(() => setUnidades([]));
  }, []);

  useEffect(() => {
    if (!unidadeId) {
      setDados(null);
      setErro('');
      return;
    }
    setLoading(true);
    setErro('');
    setDados(null);
    api
      .get(`/relatorios/consumo/dados?unidadeId=${encodeURIComponent(unidadeId)}`)
      .then((r) => setDados(unwrap(r)))
      .catch((e) => setErro(e?.response?.data?.message || 'Não foi possível gerar o relatório desta unidade.'))
      .finally(() => setLoading(false));
  }, [unidadeId, tentativa]);

  const lista = unidades ?? [];

  return (
    <div>
      <BarraRelatorio
        parametros={
          <Parametro rotulo="Unidade medida" largura="lg:w-96">
            <Select value={unidadeId} onValueChange={setUnidadeId} disabled={unidades == null}>
              <SelectTrigger>
                <SelectValue
                  placeholder={unidades == null ? 'Carregando unidades…' : lista.length ? 'Selecionar unidade medida' : 'Nenhuma unidade medida disponível'}
                />
              </SelectTrigger>
              <SelectContent>
                {lista.map((u) => (
                  <SelectItem key={u.id} value={u.id}>
                    <span className="inline-flex items-center gap-2">
                      <span
                        aria-hidden
                        className={`inline-block h-2 w-2 rounded-full ${online(u.ultima) ? 'bg-primary' : 'bg-muted-foreground/40'}`}
                      />
                      {u.nome}
                      <span className="text-xs text-muted-foreground">
                        · {online(u.ultima) ? 'online' : 'sem sinal'} · {fmtUltima(u.ultima)}
                      </span>
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Parametro>
        }
        acoes={
          <Button variant="outline" onClick={abrirPdf} disabled={!unidadeId || carregandoPdf || loading}>
            {carregandoPdf ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileText className="mr-2 h-4 w-4" />}
            Ver PDF
          </Button>
        }
      />

      <Painel
        titulo="Relatório de gestão de energia"
        descricao={
          dados
            ? `Dados reais da semana anterior · medidor ${dados?.unidade?.ponto ?? '—'}. Disponibilidade, FIC e DIC vêm das falhas de leitura do medidor; tempo por posto e acionamentos ainda são aproximados.`
            : 'Semana anterior da unidade medida, em PDF A4.'
        }
      >
        {!unidadeId ? (
          <EstadoVazio icone={FileBarChart2} titulo="Escolha uma unidade medida" descricao="O relatório da semana anterior aparece aqui." />
        ) : loading ? (
          <div className="mx-auto w-full max-w-[820px] space-y-3" aria-busy="true" aria-label="Gerando relatório">
            <Skeleton className="h-8 w-2/3" />
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-16" />)}
            </div>
            <Skeleton className="h-64 w-full" />
          </div>
        ) : erro ? (
          <EstadoErro mensagem="Não foi possível gerar o relatório." detalhe={erro} onTentarDeNovo={() => setTentativa((n) => n + 1)} />
        ) : dados ? (
          <FolhaPrevia>
            <RelatorioConsumo dados={dados} logo={undefined} />
          </FolhaPrevia>
        ) : null}
      </Painel>
    </div>
  );
}

export default ConsumoReportPreview;
