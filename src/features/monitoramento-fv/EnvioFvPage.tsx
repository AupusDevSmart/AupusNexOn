import { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/config/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { TelefoneInput } from '@/components/ui/input-documento';
import { erroTelefone, exibirTelefone, normalizarTelefone } from '@/lib/documentos';
import { Skeleton } from '@/components/ui/skeleton';
import { Aviso, EstadoErro, Painel } from '@/core/components/common/padrao';
import { BaseTable, limiteValido, paginaValida, POR_PAGINA_PADRAO } from '@/core/components/common/base-table/BaseTable';
import type { TableColumn } from '@/core/types/base';
import { useFiltrosNaUrl } from '@/hooks/useEstadoLembrado';
import { ComDica } from '@/components/ui/com-dica';

import {
  AcoesDisparo, CampoForm, ChaveEnvio, DestinosEnvio, ListaAlvos, SeletorGrupo,
  msgErro, unwrap, useConfirmar, useGruposWhatsapp, type Alvo,
} from './envio-compartilhado';

// `unwrap` (envio-compartilhado) não desce um nível a mais: o payload do disparo tem um campo
// `data` (a data do boletim, string), e a busca gulosa de 3 níveis zerava os alvos em silêncio.

interface EnvioConfig {
  ativo: boolean;
  horario: string;
  grupo_jid: string | null;
  enviar_grupo: boolean;
  enviar_individual: boolean;
  ultimo_envio_data: string | null;
}
interface Unidade { id: string; nome: string; provedor?: string; sync_ativo?: boolean }
interface Destinatario {
  id: string; unidade_id: string | null; unidade_nome: string | null;
  nome: string; telefone: string; ativo: boolean;
}

/** Página e itens por página na URL com prefixo da aba (`?envioPage=&envioLimit=`), NEXON-158. */
const FILTROS_INICIAIS = { envioPage: 1, envioLimit: POR_PAGINA_PADRAO };

const hojeSP = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

export function EnvioFvPage() {
  const [cfg, setCfg] = useState<EnvioConfig | null>(null);
  const grupos = useGruposWhatsapp();
  const [unidades, setUnidades] = useState<Unidade[]>([]);
  const [dests, setDests] = useState<Destinatario[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [confirmar, dialogo] = useConfirmar();
  const [loading, setLoading] = useState(true);
  const [filtros, setFiltros] = useFiltrosNaUrl('monitoramento-fv:envio', FILTROS_INICIAIS);
  const limite = limiteValido(filtros.envioLimit, FILTROS_INICIAIS.envioLimit);
  const pagina = paginaValida(filtros.envioPage);

  // input de "adicionar número" por usina (keyed por unidade_id)
  const [novoPorUsina, setNovoPorUsina] = useState<Record<string, { nome: string; telefone: string }>>({});
  const inputUsina = (uid: string) => novoPorUsina[uid] ?? { nome: '', telefone: '' };
  const setInputUsina = (uid: string, patch: Partial<{ nome: string; telefone: string }>) =>
    setNovoPorUsina((p) => ({ ...p, [uid]: { ...inputUsina(uid), ...patch } }));

  // preview
  const [data, setData] = useState(hojeSP());
  const [alvos, setAlvos] = useState<Alvo[] | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [previando, setPreviando] = useState(false);

  const carregar = useCallback(async () => {
    setLoading(true);
    setErro(null);
    try {
      const [c, u, d] = await Promise.all([
        api.get('/monitoramento-fv/notificacao/envio/config'),
        api.get('/monitoramento-fv/notificacao/envio/unidades'),
        api.get('/monitoramento-fv/notificacao/envio/destinatarios'),
      ]);
      setCfg(unwrap(c));
      setUnidades(unwrap(u) ?? []);
      setDests(unwrap(d) ?? []);
    } catch (e: any) {
      setErro(msgErro(e, 'Não foi possível carregar a configuração do envio.'));
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  const salvarConfig = async (patch: Partial<EnvioConfig>) => {
    try {
      const r = await api.put('/monitoramento-fv/notificacao/envio/config', patch);
      setCfg(unwrap(r));
      toast.success('Configuração salva');
    } catch (e: any) {
      toast.error(msgErro(e, 'Não foi possível salvar'));
    }
  };

  const toggleAtivo = async () => {
    if (!cfg) return;
    if (!cfg.ativo) {
      const ok = await confirmar({
        titulo: 'Ligar o envio automático?',
        descricao: 'O boletim diário passa a ser enviado de verdade por WhatsApp todo dia no horário configurado, para o grupo e os destinatários.',
        confirmar: 'Ligar envio',
      });
      if (!ok) return;
    }
    await salvarConfig({ ativo: !cfg.ativo });
  };

  const addDestinatario = async (unidadeId: string) => {
    const inp = inputUsina(unidadeId);
    if (!inp.nome.trim() || !inp.telefone.trim()) { toast.error('Preencha o nome e o número'); return; }
    const erroTel = erroTelefone(inp.telefone);
    if (erroTel) { toast.error(erroTel); return; }
    try {
      await api.post('/monitoramento-fv/notificacao/envio/destinatarios', {
        unidade_id: unidadeId, nome: inp.nome.trim(), telefone: normalizarTelefone(inp.telefone), ativo: true,
      });
      setNovoPorUsina((p) => ({ ...p, [unidadeId]: { nome: '', telefone: '' } }));
      toast.success('Número adicionado');
      await carregar();
    } catch (e: any) { toast.error(msgErro(e, 'Não foi possível adicionar')); }
  };

  const removerDest = async (d: Destinatario) => {
    const ok = await confirmar({
      titulo: `Remover ${d.nome}?`,
      descricao: `${exibirTelefone(d.telefone)} deixa de receber o boletim desta usina.`,
      confirmar: 'Remover número',
      perigo: true,
    });
    if (!ok) return;
    try {
      await api.delete(`/monitoramento-fv/notificacao/envio/destinatarios/${d.id}`);
      toast.success('Número removido');
      await carregar();
    } catch (e: any) { toast.error(msgErro(e, 'Não foi possível remover')); }
  };

  const preview = async () => {
    setAlvos(null);
    setPreviando(true);
    try {
      const r = await api.post(`/monitoramento-fv/notificacao/envio/disparar?dryRun=true&data=${data}`);
      setAlvos(unwrap(r)?.alvos ?? []);
    } catch (e: any) { toast.error(msgErro(e, 'Não foi possível montar a prévia')); }
    finally { setPreviando(false); }
  };

  const enviarReal = async () => {
    const ok = await confirmar({
      titulo: 'Enviar agora?',
      descricao: `O boletim de ${data} vai agora para o grupo e todos os destinatários ativos. Não dá para desfazer.`,
      confirmar: 'Enviar agora',
      perigo: true,
    });
    if (!ok) return;
    setEnviando(true);
    try {
      const r = await api.post(`/monitoramento-fv/notificacao/envio/disparar?dryRun=false&data=${data}`);
      const res = unwrap(r);
      setAlvos(res?.alvos ?? []);
      const okN = (res?.alvos ?? []).filter((a: Alvo) => a.status === 'ok').length;
      toast.success(`Envio concluído: ${okN} enviado(s)`);
    } catch (e: any) { toast.error(msgErro(e, 'Não foi possível enviar')); }
    finally { setEnviando(false); }
  };

  if (loading && !cfg) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Carregando envio">
        <Painel titulo="Envio automático" carregando />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (erro && !cfg) {
    return <EstadoErro variante="pagina" mensagem="Não foi possível carregar o envio." detalhe={erro} onTentarDeNovo={carregar} />;
  }

  const totalPages = Math.max(1, Math.ceil(unidades.length / limite));
  const atual = Math.min(pagina, totalPages);

  // O campo de "adicionar número" é por usina (keyed por id): trocar de página não perde o que foi digitado.
  const colunas: TableColumn<Unidade>[] = [
    {
      key: 'nome',
      label: 'Usina',
      primaryOnMobile: true,
      className: 'w-[240px] align-top',
      render: (u) => (
        <div>
          <div className="font-medium">{u.nome}</div>
          {u.provedor && <div className="text-xs text-muted-foreground">{u.provedor}</div>}
        </div>
      ),
    },
    {
      key: 'numeros',
      label: 'Números',
      render: (u) => {
        const nums = dests.filter((d) => d.unidade_id === u.id);
        const inp = inputUsina(u.id);
        return (
          <div className="flex flex-col gap-1.5 text-left">
            {nums.length === 0 && <span className="text-xs text-muted-foreground">Ninguém recebe ainda</span>}
            {nums.map((d) => (
              <div key={d.id} className="flex flex-wrap items-center gap-x-2 text-sm">
                <span className="font-medium">{d.nome}</span>
                <span className="text-muted-foreground">{exibirTelefone(d.telefone)}</span>
                <ComDica dica="Remover número">
                  <Button aria-label="Remover número" size="sm" variant="ghost" className="h-6 w-6 p-0" onClick={() => removerDest(d)}>
                    <Trash2 className="h-3.5 w-3.5 text-destructive" />
                  </Button>
                </ComDica>
              </div>
            ))}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Input value={inp.nome} onChange={(e) => setInputUsina(u.id, { nome: e.target.value })}
                placeholder="Nome" aria-label={`Nome para ${u.nome}`} className="h-8 w-full sm:w-36" />
              <div className="w-full sm:w-44">
                <TelefoneInput value={inp.telefone} onChange={(v) => setInputUsina(u.id, { telefone: v })}
                  onKeyDown={(e) => e.key === 'Enter' && addDestinatario(u.id)}
                  mostrarErro={false} className="h-8" />
              </div>
              <Button size="sm" variant="outline" className="h-8" onClick={() => addDestinatario(u.id)}>
                <Plus className="mr-1 h-3.5 w-3.5" />Adicionar
              </Button>
            </div>
          </div>
        );
      },
    },
  ];

  return (
    // Desktop: a aba ocupa a altura e só a tabela de destinatários rola (NEXON-158).
    <div className="space-y-6 sm:flex sm:h-full sm:flex-col sm:space-y-0 sm:gap-6">
      {dialogo}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Painel
          titulo="Envio automático"
          descricao="Boletim diário de geração por WhatsApp, para o grupo e para cada dono. Usa os dados já consolidados no NexON."
          acoes={cfg && <ChaveEnvio ativo={cfg.ativo} onToggle={toggleAtivo} />}
        >
          <div className="space-y-4">
            {!cfg?.ativo && (
              <Aviso tom="aviso">Desligado: nada é enviado sozinho. Use Pré-visualizar para revisar antes de ligar.</Aviso>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <CampoForm rotulo="Horário (Brasília)">
                <Input value={cfg?.horario ?? ''} inputMode="numeric" placeholder="21:05"
                  onChange={(e) => setCfg((p) => p && { ...p, horario: e.target.value })}
                  onBlur={() => cfg && salvarConfig({ horario: cfg.horario })} />
              </CampoForm>
              <CampoForm rotulo={`Grupo (${grupos.length} disponíveis)`} className="sm:col-span-2">
                <SeletorGrupo grupos={grupos} valor={cfg?.grupo_jid} onChange={(v) => salvarConfig({ grupo_jid: v })} />
              </CampoForm>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <DestinosEnvio grupo={cfg?.enviar_grupo ?? false} individual={cfg?.enviar_individual ?? false} onChange={salvarConfig} />
              {cfg?.ultimo_envio_data && <span className="text-xs text-muted-foreground">Último envio: {cfg.ultimo_envio_data}</span>}
            </div>
          </div>
        </Painel>

        <Painel titulo="Pré-visualizar e enviar" descricao="Monte a mensagem de um dia para conferir, ou mande agora.">
          <AcoesDisparo
            onPrevia={preview}
            onEnviar={enviarReal}
            previando={previando}
            enviando={enviando}
            extra={
              <CampoForm rotulo="Dia do boletim" className="sm:w-44">
                <Input type="date" value={data} onChange={(e) => setData(e.target.value)} />
              </CampoForm>
            }
          />
          {alvos && (
            <div className="mt-4 sm:max-h-80 sm:overflow-y-auto">
              <ListaAlvos alvos={alvos} vazio="Sem grupo escolhido, sem destinatários ou sem geração nesse dia." />
            </div>
          )}
        </Painel>
      </div>

      {/* Destinatários por usina */}
      <section className="sm:flex sm:min-h-64 sm:flex-1 sm:flex-col">
        <div className="mb-3">
          <h2 className="text-sm font-semibold">Quem recebe cada usina</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Cada usina vai só para os números dela; usina sem número não recebe. Aparecem só as usinas do controle de sync.
          </p>
        </div>
        <div className="sm:min-h-0 sm:flex-1">
          <BaseTable
            data={unidades.slice((atual - 1) * limite, atual * limite)}
            columns={colunas}
            pagination={{ page: atual, limit: limite, total: unidades.length, totalPages }}
            onPageChange={(envioPage) => setFiltros((f) => ({ ...f, envioPage }))}
            onLimitChange={(envioLimit) => setFiltros((f) => ({ ...f, envioLimit, envioPage: 1 }))}
            error={erro}
            onRetry={carregar}
            emptyMessage="Nenhuma usina no sync"
            emptyDescription="Cadastre as usinas na aba Controle de sync para escolher quem recebe."
          />
        </div>
      </section>
    </div>
  );
}

export default EnvioFvPage;
