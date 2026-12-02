import { useEffect, useMemo, useState } from 'react';
import { FileBarChart2, FileSpreadsheet, FileText, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useEstadoLembrado } from '@/hooks/useEstadoLembrado';
import { toast } from 'sonner';
import { EstadoErro, EstadoVazio, Painel } from '@/core/components/common/padrao';
import { BarraRelatorio, Parametro } from '../molde';
import type { EscopoRelatorio, RelatorioOperacao, TipoRelatorioOperacao } from './tipos';
import { buscarEscopos, buscarRelatorio, mensagemErro } from './api';
import { RelatorioOperacaoDoc } from './RelatorioOperacaoDoc';
import { TIPOS_RELATORIO, ehTipo, opcoesMes } from './catalogo';
import { EscalaA4 } from './EscalaA4';
import { mesExtenso } from './formatos';
import { baixarPlanilha } from './planilha';

/** Aba "Operação" da área de Relatórios: irrigação, geração, consumo e recargas por unidade e mês. */
export function RelatorioOperacaoTab() {
  const meses = useMemo(() => opcoesMes(), []);
  const [tipoSalvo, setTipo] = useEstadoLembrado<string>('relatorios:operacao:tipo', 'irrigacao');
  const tipo: TipoRelatorioOperacao = ehTipo(tipoSalvo) ? tipoSalvo : 'irrigacao';
  const [unidadePorTipo, setUnidadePorTipo] = useEstadoLembrado<Record<string, string>>('relatorios:operacao:unidade', {});
  const unidadeId = unidadePorTipo[tipo] ?? '';
  const [mes, setMes] = useState<string>(() => meses[1]);

  const [escopos, setEscopos] = useState<EscopoRelatorio[] | null>(null);
  const [erroEscopos, setErroEscopos] = useState('');
  const [dados, setDados] = useState<RelatorioOperacao | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const [baixandoPlanilha, setBaixandoPlanilha] = useState(false);
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    let vivo = true;
    setEscopos(null);
    setErroEscopos('');
    buscarEscopos(tipo)
      .then((e) => vivo && setEscopos(Array.isArray(e) ? e : []))
      .catch((e) => {
        if (!vivo) return;
        setEscopos([]);
        setErroEscopos(mensagemErro(e, 'Não foi possível carregar as unidades.'));
      });
    return () => {
      vivo = false;
    };
  }, [tipo]);

  // Unidade lembrada que não existe mais para este tipo: limpa.
  const unidadeValida = !!unidadeId && !!escopos?.some((e) => e.unidadeId === unidadeId);

  useEffect(() => {
    if (!unidadeValida) {
      setDados(null);
      setErro('');
      return;
    }
    let vivo = true;
    setCarregando(true);
    setErro('');
    setDados(null);
    buscarRelatorio(tipo, unidadeId, mes, 'tela')
      .then((d) => vivo && setDados(d))
      .catch((e) => vivo && setErro(mensagemErro(e, 'Não foi possível gerar o relatório desta unidade.')))
      .finally(() => vivo && setCarregando(false));
    return () => {
      vivo = false;
    };
  }, [tipo, unidadeId, mes, unidadeValida, tentativa]);

  const escolherUnidade = (id: string) => setUnidadePorTipo((m) => ({ ...m, [tipo]: id }));

  const abrirPdf = () => {
    if (!unidadeValida) return;
    const q = new URLSearchParams({ tipo, unidadeId, mes });
    window.open(`/relatorios/operacao/imprimir?${q.toString()}`, '_blank', 'noopener');
  };

  const baixar = async () => {
    if (!unidadeValida) return;
    setBaixandoPlanilha(true);
    try {
      // Busca de novo com formato=xlsx para ficar na trilha de exportações.
      const d = await buscarRelatorio(tipo, unidadeId, mes, 'xlsx');
      await baixarPlanilha(tipo, d);
    } catch (e) {
      toast.error(mensagemErro(e, 'Não foi possível gerar a planilha.'));
    } finally {
      setBaixandoPlanilha(false);
    }
  };

  const tituloTipo = TIPOS_RELATORIO.find((t) => t.valor === tipo)?.rotulo ?? 'Operação';
  const escopo = escopos?.find((e) => e.unidadeId === unidadeId);

  return (
    <div>
      <BarraRelatorio
        parametros={
          <>
            <Parametro rotulo="Relatório" largura="lg:w-44">
              <Select value={tipo} onValueChange={(v) => setTipo(v)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TIPOS_RELATORIO.map((t) => (
                    <SelectItem key={t.valor} value={t.valor}>{t.rotulo}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Parametro>
            <Parametro rotulo="Planta · unidade" largura="lg:w-80">
              <Select value={unidadeValida ? unidadeId : ''} onValueChange={escolherUnidade} disabled={!escopos || escopos.length === 0}>
                <SelectTrigger>
                  <SelectValue
                    placeholder={
                      escopos == null ? 'Carregando unidades…' : escopos.length ? 'Selecionar unidade' : 'Nenhuma unidade com este tipo de equipamento'
                    }
                  />
                </SelectTrigger>
                <SelectContent>
                  {(escopos ?? []).map((e) => (
                    <SelectItem key={e.unidadeId} value={e.unidadeId}>
                      {e.plantaNome} · {e.unidadeNome}
                      <span className="ml-1 text-xs text-muted-foreground">({e.equipamentos})</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Parametro>
            <Parametro rotulo="Mês" largura="lg:w-52">
              <Select value={mes} onValueChange={setMes}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {meses.map((m, i) => (
                    <SelectItem key={m} value={m}>
                      {mesExtenso(m)}
                      {i === 0 ? ' (parcial)' : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Parametro>
          </>
        }
        acoes={
          <>
            <Button variant="outline" onClick={abrirPdf} disabled={!dados || carregando}>
              <FileText className="mr-2 h-4 w-4" />
              Baixar PDF
            </Button>
            <Button variant="outline" onClick={baixar} disabled={!dados || carregando || baixandoPlanilha}>
              {baixandoPlanilha ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileSpreadsheet className="mr-2 h-4 w-4" />}
              Baixar planilha
            </Button>
          </>
        }
      />

      <Painel
        titulo={`Relatório de ${tituloTipo.toLowerCase()}`}
        descricao={escopo ? `${escopo.plantaNome} · ${escopo.unidadeNome} · ${mesExtenso(mes)}` : 'Mensal, por unidade, em A4. Cada PDF ou planilha baixada fica registrada.'}
      >
        {erroEscopos ? (
          <EstadoErro mensagem="Não foi possível carregar as unidades." detalhe={erroEscopos} />
        ) : escopos == null ? (
          <div className="space-y-2" aria-busy="true">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-4 w-1/2" />
          </div>
        ) : !unidadeValida ? (
          <EstadoVazio
            icone={FileBarChart2}
            titulo={escopos.length ? 'Escolha a planta e a unidade' : 'Nenhuma unidade com este tipo de equipamento'}
            descricao={escopos.length ? 'O relatório do mês aparece aqui.' : 'Troque o tipo de relatório ou peça acesso à planta.'}
          />
        ) : carregando ? (
          <div className="mx-auto w-full max-w-[794px] space-y-3" aria-busy="true" aria-label="Gerando relatório">
            <Skeleton className="h-8 w-2/3" />
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-16" />)}
            </div>
            <Skeleton className="h-48 w-full" />
            <Skeleton className="h-32 w-full" />
          </div>
        ) : erro && !dados ? (
          <EstadoErro mensagem="Não foi possível gerar o relatório." detalhe={erro} onTentarDeNovo={() => setTentativa((n) => n + 1)} />
        ) : dados && dados.cabecalho.tipo === tipo ? (
          // Troca de tipo: os dados antigos ainda estão no estado até o efeito limpar.
          <EscalaA4>
            <RelatorioOperacaoDoc tipo={tipo} dados={dados} />
          </EscalaA4>
        ) : null}
      </Painel>
    </div>
  );
}

export default RelatorioOperacaoTab;
