import { useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, Copy, Cpu, Tag, Download, Upload, SearchX } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { ComDica } from '@/components/ui/com-dica';
import { BotaoAtualizar } from '@/core/components/common/padrao';
import { toast } from 'sonner';
import { baixarTemplateModelo, parseModeloPlanilha, type ModeloImportado } from './catalogo-planilha';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Layout } from '@/components/common/Layout';
import { TitleCard } from '@/components/common/title-card';
import { BaseFilters } from '@/core/components/common/base-filters/BaseFilters';
import { BaseTable, limiteValido, paginaValida, POR_PAGINA_PADRAO } from '@/core/components/common/base-table/BaseTable';
import type { FilterConfig, TableColumn } from '@/core/types/base';
import {
  useDuplicateIotDeviceModelo,
  useIotDeviceModelos,
  useIotDeviceTipos,
  useRemoveIotDeviceModelo,
  useRemoveIotDeviceTipo,
} from '@/hooks/useIotCatalog';
import type {
  IotDeviceModelo,
  IotDeviceTipo,
} from '@/services/iot-catalog.services';
import { formatApiError } from '@/utils/api-error';
import { TipoFormModal } from './TipoFormModal';
import { ModeloFormModal } from './ModeloFormModal';
import { useEstadoLembrado, useFiltrosNaUrl } from '@/hooks/useEstadoLembrado';

type TipoModalState = { open: false } | { open: true; tipo: IotDeviceTipo | null };
type ModeloModalState =
  | { open: false }
  | { open: true; modelo: IotDeviceModelo | null; importData?: ModeloImportado };

type Aba = 'modelos' | 'tipos';

/** Busca, filtro, página e itens por página na URL e lembrados, um conjunto por aba (NEXON-158). */
const FILTROS_MODELOS = { search: '', tipo: 'all', page: 1, limit: POR_PAGINA_PADRAO };
const FILTROS_TIPOS = { search: '', page: 1, limit: POR_PAGINA_PADRAO };

/** Paginação no cliente: página dentro do fim e o recorte da lista. */
function paginar<T>(lista: T[], page: unknown, limit: unknown, padrao: number, carregando: boolean) {
  const limite = limiteValido(limit, padrao);
  const pedida = paginaValida(page);
  const totalPages = Math.max(1, Math.ceil(lista.length / limite));
  // Enquanto carrega, mantém a página pedida (a lista ainda está vazia).
  const atual = carregando && lista.length === 0 ? pedida : Math.min(pedida, totalPages);
  return {
    itens: lista.slice((atual - 1) * limite, atual * limite),
    pagination: { page: atual, limit: limite, total: lista.length, totalPages },
  };
}

interface ModelosTabProps {
  modelos: IotDeviceModelo[];
  tipos: IotDeviceTipo[];
  carregando: boolean;
  erro: string | null;
  onRetry: () => void;
  onNovo: () => void;
  onEditar: (m: IotDeviceModelo) => void;
  onDuplicar: (m: IotDeviceModelo) => void;
  onExcluir: (m: IotDeviceModelo) => void;
  onTemplate: () => void;
  onImportar: (file: File) => void;
}

function ModelosTab({ modelos, tipos, carregando, erro, onRetry, onNovo, onEditar, onDuplicar, onExcluir, onTemplate, onImportar }: ModelosTabProps) {
  const [filtros, setFiltros] = useFiltrosNaUrl('iot:modelos', FILTROS_MODELOS);
  const fileImportRef = useRef<HTMLInputElement>(null);
  const busca = String(filtros.search ?? '');
  const tipoFiltro = String(filtros.tipo ?? 'all');
  const tipoById = useMemo(() => new Map(tipos.map((t) => [t.id, t])), [tipos]);

  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return modelos.filter((m) => {
      if (tipoFiltro !== 'all' && tipoById.get(m.tipo_id)?.codigo !== tipoFiltro) return false;
      if (q && !`${m.fabricante} ${m.modelo}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [modelos, busca, tipoFiltro, tipoById]);

  const { itens, pagination } = paginar(filtrados, filtros.page, filtros.limit, FILTROS_MODELOS.limit, carregando);

  const filtrosConfig: FilterConfig[] = [
    { key: 'search', label: 'Buscar', type: 'search', placeholder: 'Buscar por fabricante ou modelo...' },
    {
      key: 'tipo',
      label: 'Tipo',
      type: 'select',
      placeholder: 'Filtrar por tipo',
      options: [{ value: 'all', label: 'Todos os tipos' }, ...tipos.map((t) => ({ value: t.codigo, label: t.nome }))],
    },
  ];

  const colunas: TableColumn<IotDeviceModelo>[] = [
    { key: 'fabricante', label: 'Fabricante', render: (m) => <span className="font-medium">{m.fabricante}</span> },
    { key: 'modelo', label: 'Modelo', primaryOnMobile: true, render: (m) => <span className="font-medium">{m.modelo}</span> },
    {
      key: 'tipo',
      label: 'Tipo',
      render: (m) => {
        const tipo = tipoById.get(m.tipo_id);
        return tipo
          ? <span className="text-muted-foreground">{`${tipo.nome} (${tipo.codigo})`}</span>
          : <span className="text-destructive">tipo órfão</span>;
      },
    },
    { key: 'protocolo', label: 'Protocolo', render: (m) => <span className="text-muted-foreground uppercase text-xs">{m.protocolo}</span> },
  ];

  const semTipos = tipos.length === 0;

  return (
    <div className="flex flex-col w-full sm:flex-1 sm:min-h-0">
      <div className="flex flex-col lg:flex-row gap-3 mb-6 lg:items-start">
        <div className="flex-1">
          <BaseFilters
            filters={filtros}
            config={filtrosConfig}
            onFilterChange={(m) => setFiltros((f) => ({ ...f, ...m, page: 1 }))}
          />
        </div>
        <div className="flex flex-row gap-2 w-full lg:w-auto">
          <BotaoAtualizar onClick={onRetry} carregando={carregando} />
          <ComDica dica="Baixar planilha modelo" desabilitado={semTipos}>
            <button className="btn-minimal-outline flex-1 lg:flex-none whitespace-nowrap" onClick={onTemplate} disabled={semTipos} aria-label="Baixar planilha modelo">
              <Download className="h-4 w-4 md:mr-2" /><span className="hidden md:inline">Planilha modelo</span>
            </button>
          </ComDica>
          <ComDica dica="Importar planilha" desabilitado={semTipos}>
            <button className="btn-minimal-outline flex-1 lg:flex-none whitespace-nowrap" onClick={() => fileImportRef.current?.click()} disabled={semTipos} aria-label="Importar planilha">
              <Upload className="h-4 w-4 md:mr-2" /><span className="hidden md:inline">Importar</span>
            </button>
          </ComDica>
          <input ref={fileImportRef} type="file" accept=".xlsx" className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) onImportar(f); e.currentTarget.value = ''; }} />
          <ComDica dica={semTipos ? 'Crie um tipo antes' : undefined} desabilitado={semTipos}>
            <button
              className="btn-minimal-primary flex-1 lg:flex-none whitespace-nowrap"
              onClick={onNovo}
              disabled={semTipos}
              aria-label="Novo modelo"
            >
              <Plus className="h-4 w-4 md:mr-2" /><span className="hidden md:inline">Novo modelo</span>
            </button>
          </ComDica>
        </div>
      </div>

      {/* Desktop: só a tabela rola (NEXON-158). */}
      <div className="sm:flex-1 sm:min-h-64">
        <BaseTable
          data={itens}
          columns={colunas}
          pagination={pagination}
          loading={carregando}
          onPageChange={(page) => setFiltros((f) => ({ ...f, page }))}
          onLimitChange={(n) => setFiltros((f) => ({ ...f, limit: n, page: 1 }))}
          onEdit={onEditar}
          onDelete={onExcluir}
          customActions={[{ key: 'duplicar', label: 'Duplicar', icon: Copy, handler: onDuplicar }]}
          error={erro}
          onRetry={onRetry}
          emptyMessage={modelos.length === 0 ? 'Nenhum modelo cadastrado' : 'Nenhum modelo com esses filtros'}
          emptyIcon={modelos.length === 0 ? <Cpu className="h-5 w-5" /> : <SearchX className="h-5 w-5" />}
          emptyDescription={
            modelos.length === 0
              ? semTipos ? 'Crie um tipo na aba Tipos antes do primeiro modelo.' : 'Cadastre o modelo ou importe a planilha do fabricante.'
              : 'Tente outro tipo ou busca.'
          }
          emptyAction={
            modelos.length === 0 ? (
              !semTipos && (
                <button className="btn-minimal-primary" onClick={onNovo}>
                  <Plus className="mr-2 h-4 w-4" />
                  Novo modelo
                </button>
              )
            ) : (
              <button className="btn-minimal-outline" onClick={() => setFiltros((f) => ({ ...f, search: '', tipo: 'all', page: 1 }))}>
                Limpar filtros
              </button>
            )
          }
        />
      </div>
    </div>
  );
}

interface TiposTabProps {
  tipos: IotDeviceTipo[];
  modelos: IotDeviceModelo[];
  carregando: boolean;
  erro: string | null;
  onRetry: () => void;
  onNovo: () => void;
  onEditar: (t: IotDeviceTipo) => void;
  onExcluir: (t: IotDeviceTipo) => void;
}

function TiposTab({ tipos, modelos, carregando, erro, onRetry, onNovo, onEditar, onExcluir }: TiposTabProps) {
  const [filtros, setFiltros] = useFiltrosNaUrl('iot:tipos', FILTROS_TIPOS);
  const busca = String(filtros.search ?? '');

  const modelosPorTipo = useMemo(() => {
    const m = new Map<string, number>();
    for (const x of modelos) m.set(x.tipo_id, (m.get(x.tipo_id) ?? 0) + 1);
    return m;
  }, [modelos]);

  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    if (!q) return tipos;
    return tipos.filter((t) => t.nome.toLowerCase().includes(q) || t.codigo.toLowerCase().includes(q));
  }, [tipos, busca]);

  const { itens, pagination } = paginar(filtrados, filtros.page, filtros.limit, FILTROS_TIPOS.limit, carregando);

  const filtrosConfig: FilterConfig[] = [
    { key: 'search', label: 'Buscar', type: 'search', placeholder: 'Buscar por nome ou código...' },
  ];

  const colunas: TableColumn<IotDeviceTipo>[] = [
    { key: 'codigo', label: 'Código', render: (t) => <span className="font-mono text-xs">{t.codigo}</span> },
    { key: 'nome', label: 'Nome', primaryOnMobile: true },
    {
      key: 'modelos',
      label: 'Modelos',
      align: 'right',
      className: 'text-right',
      render: (t) => <span className="text-muted-foreground tabular-nums">{modelosPorTipo.get(t.id) ?? 0}</span>,
    },
  ];

  return (
    <div className="flex flex-col w-full sm:flex-1 sm:min-h-0">
      <div className="flex flex-col lg:flex-row gap-3 mb-6 lg:items-start">
        <div className="flex-1">
          <BaseFilters
            filters={filtros}
            config={filtrosConfig}
            onFilterChange={(m) => setFiltros((f) => ({ ...f, ...m, page: 1 }))}
          />
        </div>
        <div className="flex flex-row gap-2 w-full lg:w-auto">
          <BotaoAtualizar onClick={onRetry} carregando={carregando} />
          <button className="btn-minimal-primary flex-1 lg:flex-none whitespace-nowrap" onClick={onNovo}>
            <Plus className="mr-2 h-4 w-4" /><span>Novo tipo</span>
          </button>
        </div>
      </div>

      {/* Desktop: só a tabela rola (NEXON-158). */}
      <div className="sm:flex-1 sm:min-h-64">
        <BaseTable
          data={itens}
          columns={colunas}
          pagination={pagination}
          loading={carregando}
          onPageChange={(page) => setFiltros((f) => ({ ...f, page }))}
          onLimitChange={(n) => setFiltros((f) => ({ ...f, limit: n, page: 1 }))}
          onEdit={onEditar}
          onDelete={onExcluir}
          error={erro}
          onRetry={onRetry}
          emptyMessage={tipos.length === 0 ? 'Nenhum tipo cadastrado' : 'Nenhum tipo com essa busca'}
          emptyIcon={tipos.length === 0 ? <Tag className="h-5 w-5" /> : <SearchX className="h-5 w-5" />}
          emptyDescription={tipos.length === 0 ? 'O tipo agrupa os modelos (inversor, medidor, relé).' : undefined}
          emptyAction={
            tipos.length === 0 ? (
              <button className="btn-minimal-primary" onClick={onNovo}>
                <Plus className="mr-2 h-4 w-4" />
                Novo tipo
              </button>
            ) : (
              <button className="btn-minimal-outline" onClick={() => setFiltros((f) => ({ ...f, search: '', page: 1 }))}>
                Limpar busca
              </button>
            )
          }
        />
      </div>
    </div>
  );
}

export function IotCatalogPage() {
  const tiposQuery = useIotDeviceTipos();
  const modelosQuery = useIotDeviceModelos();

  const removeTipo = useRemoveIotDeviceTipo();
  const removeModelo = useRemoveIotDeviceModelo();
  const duplicateModelo = useDuplicateIotDeviceModelo();

  const [tipoModal, setTipoModal] = useState<TipoModalState>({ open: false });
  const [modeloModal, setModeloModal] = useState<ModeloModalState>({ open: false });
  const [templateDialog, setTemplateDialog] = useState(false);
  const [paraExcluir, setParaExcluir] = useState<
    { tipo: 'tipo'; item: IotDeviceTipo; vinculados: number } | { tipo: 'modelo'; item: IotDeviceModelo } | null
  >(null);

  const baixarTemplate = async (tipo: IotDeviceTipo) => {
    setTemplateDialog(false);
    try { await baixarTemplateModelo(tipo); } catch (e: any) { toast.error('Falha ao gerar template: ' + (e?.message || e)); }
  };
  const onImportPlanilha = async (file: File) => {
    try {
      const parsed = await parseModeloPlanilha(file);
      const nRegs = Object.keys((parsed.mapeamento as any).ai_map || {}).length;
      setModeloModal({ open: true, modelo: null, importData: parsed });
      toast.success(`Planilha lida: ${nRegs} registrador(es). Revise e salve.`);
    } catch (e: any) { toast.error('Falha ao importar: ' + (e?.message || e)); }
  };

  // Aba no endereço (`?aba=tipos`) e lembrada; cada aba guarda a própria busca e página (NEXON-158).
  const [params, setParams] = useSearchParams();
  const [abaLembrada, setAbaLembrada] = useEstadoLembrado<Aba>('iot:aba', 'modelos');
  const abaUrl = params.get('aba');
  const aba: Aba = abaUrl === 'tipos' || abaUrl === 'modelos' ? abaUrl : abaLembrada === 'tipos' ? 'tipos' : 'modelos';
  // Trocar de aba limpa a URL da outra; a nova volta com o que tinha da última vez.
  const trocarAba = (nova: string) => {
    const proxima: Aba = nova === 'tipos' ? 'tipos' : 'modelos';
    setAbaLembrada(proxima);
    setParams({ aba: proxima }, { replace: true });
  };

  const tipos = tiposQuery.data ?? [];
  const modelos = modelosQuery.data ?? [];

  const handleDeleteTipo = async (t: IotDeviceTipo) => {
    try {
      await removeTipo.mutateAsync(t.id);
      toast.success('Tipo excluído');
    } catch (e) {
      toast.error(formatApiError(e));
    }
  };

  const handleDeleteModelo = async (m: IotDeviceModelo) => {
    try {
      await removeModelo.mutateAsync(m.id);
      toast.success('Modelo excluído');
    } catch (e) {
      toast.error(formatApiError(e));
    }
  };

  const confirmarExclusao = () => {
    const alvo = paraExcluir;
    setParaExcluir(null);
    if (!alvo) return;
    if (alvo.tipo === 'tipo') void handleDeleteTipo(alvo.item);
    else void handleDeleteModelo(alvo.item);
  };

  const handleDuplicate = async (m: IotDeviceModelo) => {
    try {
      const novo = await duplicateModelo.mutateAsync(m.id);
      toast.success(`Duplicado como "${novo.modelo}"`);
      setModeloModal({ open: true, modelo: novo });
    } catch (e) {
      toast.error(formatApiError(e));
    }
  };

  return (
    <Layout>
      <Layout.Main>
        {/* Desktop: a tela ocupa a altura e só a tabela rola (NEXON-158). */}
        <Tabs value={aba} onValueChange={trocarAba} className="flex flex-col w-full sm:h-full">
          <TitleCard
            title="Drivers de equipamento"
            icon={Cpu}
            description="Tipos e modelos de aparelho usados no diagrama e no firmware"
            actions={
              <TabsList>
                <TabsTrigger value="modelos" className="gap-2">
                  <Cpu className="h-4 w-4" /> Modelos ({modelos.length})
                </TabsTrigger>
                <TabsTrigger value="tipos" className="gap-2">
                  <Tag className="h-4 w-4" /> Tipos ({tipos.length})
                </TabsTrigger>
              </TabsList>
            }
          />

          {aba === 'modelos' ? (
            <ModelosTab
              modelos={modelos}
              tipos={tipos}
              carregando={modelosQuery.isLoading}
              erro={modelosQuery.isError ? formatApiError(modelosQuery.error) : null}
              onRetry={() => void modelosQuery.refetch()}
              onNovo={() => setModeloModal({ open: true, modelo: null })}
              onEditar={(m) => setModeloModal({ open: true, modelo: m })}
              onDuplicar={(m) => void handleDuplicate(m)}
              onExcluir={(m) => setParaExcluir({ tipo: 'modelo', item: m })}
              onTemplate={() => setTemplateDialog(true)}
              onImportar={(f) => void onImportPlanilha(f)}
            />
          ) : (
            <TiposTab
              tipos={tipos}
              modelos={modelos}
              carregando={tiposQuery.isLoading}
              erro={tiposQuery.isError ? formatApiError(tiposQuery.error) : null}
              onRetry={() => void tiposQuery.refetch()}
              onNovo={() => setTipoModal({ open: true, tipo: null })}
              onEditar={(t) => setTipoModal({ open: true, tipo: t })}
              onExcluir={(t) => setParaExcluir({ tipo: 'tipo', item: t, vinculados: modelos.filter((m) => m.tipo_id === t.id).length })}
            />
          )}
        </Tabs>

        {tipoModal.open && (
          <TipoFormModal
            tipo={tipoModal.tipo}
            onClose={() => setTipoModal({ open: false })}
          />
        )}

        {modeloModal.open && (
          <ModeloFormModal
            modelo={modeloModal.modelo}
            importData={modeloModal.importData}
            tipos={tipos}
            onClose={() => setModeloModal({ open: false })}
          />
        )}

        <Dialog open={templateDialog} onOpenChange={setTemplateDialog}>
          <DialogContent className="sm:max-w-sm">
            <DialogHeader>
              <DialogTitle>Baixar planilha modelo</DialogTitle>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">Escolha o tipo de aparelho.</p>
            <div className="flex flex-col gap-1 py-1 overflow-y-auto">
              {tipos.map((t) => (
                <button
                  key={t.id}
                  onClick={() => baixarTemplate(t)}
                  className="flex items-center gap-2 rounded-md border px-3 py-2 text-left text-sm hover:bg-muted touch:min-h-11"
                >
                  <Download className="h-4 w-4 text-muted-foreground shrink-0" />
                  <span>{t.nome}</span>
                  <span className="text-xs text-muted-foreground">({t.codigo})</span>
                </button>
              ))}
              {tipos.length === 0 && <p className="text-xs text-muted-foreground">Nenhum tipo cadastrado.</p>}
            </div>
          </DialogContent>
        </Dialog>

        <AlertDialog open={!!paraExcluir} onOpenChange={(o) => !o && setParaExcluir(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{paraExcluir?.tipo === 'tipo' ? 'Excluir tipo?' : 'Excluir modelo?'}</AlertDialogTitle>
              <AlertDialogDescription>
                {paraExcluir?.tipo === 'tipo'
                  ? `"${paraExcluir.item.nome}" (${paraExcluir.item.codigo}) sai do catálogo.${
                      paraExcluir.vinculados > 0
                        ? ` ${paraExcluir.vinculados} ${paraExcluir.vinculados === 1 ? 'modelo deste tipo também é excluído' : 'modelos deste tipo também são excluídos'}.`
                        : ''
                    }`
                  : paraExcluir
                    ? `"${paraExcluir.item.fabricante} ${paraExcluir.item.modelo}" sai do catálogo.`
                    : ''}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction onClick={confirmarExclusao}>Excluir</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </Layout.Main>
    </Layout>
  );
}
