import { Layout } from "@/components/common/Layout";
import { TitleCard } from "@/components/common/title-card";
import { BaseFilters } from "@/components/common/base-filters/BaseFilters";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  MapPin, Zap, Factory, Building2, ArrowRight, Workflow, CircleCheck, CircleOff,
} from "lucide-react";
import { BotaoAtualizar, Kpi, KpiFaixa, StatusBadge } from "@/core/components/common/padrao";
import type { BaseFilters as FiltrosBase, FilterConfig } from "@/core/types/base";

type FiltrosTela = FiltrosBase & { busca: string; status: string };
import { useEffect, useRef, useState, useMemo, useCallback } from "react";
import { BaseTable, limiteValido, paginaValida, POR_PAGINA_PADRAO } from "@/core/components/common/base-table/BaseTable";
import type { TableColumn } from "@/core/types/base";
import { useNavigate } from "react-router-dom";
import { PlantasService, type PlantaResponse } from "@/services/plantas.services";
import { type Unidade as UnidadeBase } from "@/services/unidades.services";

/** Campos que a rota /plantas/:id/unidades devolve além do tipo base. */
type Unidade = UnidadeBase & {
  status?: string;
  tipo?: string;
  cidade?: string;
  estado?: string;
  potencia?: number | string;
};
type PlantaComDono = PlantaResponse & {
  proprietario?: { nome?: string; cpf_cnpj?: string; tipo?: string };
};
import { api } from "@/config/api";
import { useFiltrosNaUrl } from "@/hooks/useEstadoLembrado";
import { useUserStore } from "@/store/useUserStore";

const unidadeCasa = (u: Unidade, s: string) =>
  u.nome?.toLowerCase().includes(s) ||
  u.cidade?.toLowerCase().includes(s) ||
  u.tipo?.toLowerCase().includes(s);

/** A planta entra na busca pelos próprios campos ou por alguma unidade dela. */
const plantaCasa = (p: PlantaResponse, unidades: Unidade[], s: string) =>
  p.nome?.toLowerCase().includes(s) ||
  p.endereco?.cidade?.toLowerCase().includes(s) ||
  p.endereco?.uf?.toLowerCase().includes(s) ||
  p.cnpj?.includes(s) ||
  p.localizacao?.toLowerCase().includes(s) ||
  unidades.some((u) => unidadeCasa(u, s));

/** Filtro por situação da unidade: a planta aparece se tiver ao menos uma unidade na situação. */
const statusCasa = (u: Unidade, status: string) =>
  !status || (u.status ?? "").toString().toLowerCase() === status;

const filtrosConfig: FilterConfig[] = [
  { key: "busca", type: "search", placeholder: "Buscar planta, unidade, CNPJ ou cidade" },
  {
    key: "status",
    type: "select",
    placeholder: "Situação",
    options: [
      { value: "todas", label: "Todas as situações" },
      { value: "ativo", label: "Ativas" },
      { value: "inativo", label: "Inativas" },
    ],
  },
];

export function SelecionarUnidadePage() {
  // NEXON-20: o proprietário não vê o próprio nome na lista — a coluna some.
  const verNomeProprietario = useUserStore((s) => s.capacidades.verNomeProprietario);
  const navigate = useNavigate();
  const [plantas, setPlantas] = useState<PlantaResponse[]>([]);
  const [unidadesByPlanta, setUnidadesByPlanta] = useState<Record<string, Unidade[]>>({});
  // Busca, planta aberta, página e itens por página ficam na URL
  // (?busca=&planta=&page=&limit=) e são lembrados: ao voltar do sinóptico de
  // uma unidade, a lista está como foi deixada (NEXON-158).
  const [tela, setTela] = useFiltrosNaUrl("sinoptico:unidades", { busca: "", status: "", planta: "", page: 1, limit: POR_PAGINA_PADRAO });
  const status = tela.status === "ativo" || tela.status === "inativo" ? tela.status : "";
  const limite = limiteValido(tela.limit, POR_PAGINA_PADRAO);
  const pagina = paginaValida(tela.page);
  const expandedPlantaId = tela.planta || null;
  const setExpandedPlantaId = useCallback(
    (id: string | null) => setTela((t) => ({ ...t, planta: id ?? "" })),
    [setTela],
  );
  const search = tela.busca;
  const setSearch = useCallback(
    (busca: string) => setTela((t) => ({ ...t, busca, page: 1 })),
    [setTela],
  );
  // Planta restaurada não pode ser trocada pela auto-expansão da busca
  // enquanto a pessoa não mexer na busca.
  const buscaRestauradaRef = useRef<string | null>(tela.planta ? tela.busca : null);
  const [loadingPlantas, setLoadingPlantas] = useState(true);
  const [erroPlantas, setErroPlantas] = useState(false);

  const loadPlantas = useCallback(async () => {
    try {
      setLoadingPlantas(true);
      setErroPlantas(false);
      const response = await PlantasService.getAllPlantas({ limit: 100 });
      const data = response.data || [];
      setPlantas(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error("Erro ao carregar plantas:", err);
      setErroPlantas(true);
    } finally {
      setLoadingPlantas(false);
    }
  }, []);

  useEffect(() => { loadPlantas(); }, [loadPlantas]);

  useEffect(() => {
    if (plantas.length === 0) return;
    plantas.forEach(async (p) => {
      if (unidadesByPlanta[p.id]) return;
      try {
        const response = await api.get(`/plantas/${p.id}/unidades`);
        const data = response.data?.data?.data || response.data?.data || response.data || [];
        setUnidadesByPlanta(prev => ({ ...prev, [p.id]: Array.isArray(data) ? data : [] }));
      } catch { /* ignore */ }
    });
  }, [plantas]);

  const handlePlantaClick = (planta: PlantaResponse) => {
    setExpandedPlantaId(expandedPlantaId === planta.id ? null : planta.id);
  };

  // Auto-expand plantas that match search by unidade name
  useEffect(() => {
    if (buscaRestauradaRef.current !== null) {
      if (buscaRestauradaRef.current === search) return;
      buscaRestauradaRef.current = null;
    }
    if (!search.trim()) return;
    const s = search.toLowerCase();
    const filtradas = plantas.filter((p) => plantaCasa(p, unidadesByPlanta[p.id] || [], s));
    const i = filtradas.findIndex((p) => (unidadesByPlanta[p.id] || []).some((u) => unidadeCasa(u, s)));
    if (i < 0) return;
    // Abre a planta e vai para a página em que ela está.
    setTela((t) => ({ ...t, planta: filtradas[i].id, page: Math.floor(i / limiteValido(t.limit, POR_PAGINA_PADRAO)) + 1 }));
  }, [search, plantas, unidadesByPlanta, setTela]);

  const handleUnidadeClick = (unidadeId: string) => {
    navigate(`/supervisorio/sinoptico-ativo/${unidadeId.trim()}`);
  };

  const filteredPlantas = useMemo(() => {
    const s = search.trim().toLowerCase();
    return plantas.filter((p) => {
      const unidades = unidadesByPlanta[p.id] || [];
      if (s && !plantaCasa(p, unidades, s)) return false;
      if (status && !unidades.some((u) => statusCasa(u, status))) return false;
      return true;
    });
  }, [plantas, search, status, unidadesByPlanta]);

  // Indicadores do que já foi carregado (plantas + unidades de cada uma).
  const indicadores = useMemo(() => {
    const todas = Object.values(unidadesByPlanta).flat();
    const ativas = todas.filter((u) => statusCasa(u, "ativo")).length;
    const inativas = todas.filter((u) => statusCasa(u, "inativo")).length;
    const potencia = todas.reduce((t, u) => t + (Number(u.potencia) || 0), 0);
    return { unidades: todas.length, ativas, inativas, potencia };
  }, [unidadesByPlanta]);
  const unidadesCarregando =
    loadingPlantas || plantas.some((p) => unidadesByPlanta[p.id] === undefined);
  const temFiltro = Boolean(search.trim() || status);
  const limparFiltros = () => setTela((t) => ({ ...t, busca: "", status: "", page: 1 }));

  const totalPaginas = Math.max(1, Math.ceil(filteredPlantas.length / limite));
  // Enquanto carrega, mantém a página pedida (a lista ainda está vazia).
  const atual = loadingPlantas && plantas.length === 0 ? pagina : Math.min(pagina, totalPaginas);

  const getStatusBadge = (situacao: string) => {
    const s = situacao?.toLowerCase();
    if (s === "ativo") return <StatusBadge tom="sucesso" ponto>Ativa</StatusBadge>;
    if (s === "inativo") return <StatusBadge tom="neutro" ponto>Inativa</StatusBadge>;
    return <StatusBadge>{situacao || "—"}</StatusBadge>;
  };

  const getTipoLabel = (tipo: string) => {
    const t: Record<string, string> = { UFV: "Usina Fotovoltaica", OUTRO: "Outro", Carga: "Carga" };
    return t[tipo] || tipo || "—";
  };

  const colunas: TableColumn<PlantaResponse>[] = [
    {
      key: "nome",
      label: "Planta",
      primaryOnMobile: true,
      render: (planta) => (
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Factory className="h-4 w-4 shrink-0 text-primary" />
            <span className="font-medium">{planta.nome}</span>
          </div>
          {planta.cnpj && (
            <div className="text-xs font-mono text-muted-foreground">
              CNPJ: {planta.cnpj}
            </div>
          )}
        </div>
      ),
    },
    // NEXON-20: o proprietário não vê o próprio nome na lista — a coluna some.
    ...(verNomeProprietario
      ? [{
          key: "proprietario",
          label: "Proprietário",
          render: (planta: PlantaResponse) => (
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 shrink-0 text-muted-foreground" />
              <div>
                <span className="text-sm">{(planta as PlantaComDono).proprietario?.nome || "—"}</span>
                {(planta as PlantaComDono).proprietario?.cpf_cnpj && (
                  <div className="text-xs text-muted-foreground">
                    {(planta as PlantaComDono).proprietario.tipo === 'pessoa_fisica' ? 'CPF' : 'CNPJ'}: {(planta as PlantaComDono).proprietario.cpf_cnpj}
                  </div>
                )}
              </div>
            </div>
          ),
        }]
      : []),
    {
      key: "localizacao",
      label: "Localização",
      render: (planta) => (
        <div className="space-y-1">
          <div className="flex items-center gap-1.5">
            <MapPin className="h-3.5 w-3.5 text-muted-foreground" />
            <span className="text-sm">{planta.endereco?.cidade || "—"}/{planta.endereco?.uf || "—"}</span>
          </div>
          {planta.localizacao && (
            <div className="text-xs text-muted-foreground truncate max-w-[200px]">{planta.localizacao}</div>
          )}
        </div>
      ),
    },
  ];

  // Unidades da planta aberta: clicar abre o sinóptico da unidade.
  const renderUnidades = (planta: PlantaResponse) => {
    const todasDaPlanta = unidadesByPlanta[planta.id];
    if (!todasDaPlanta) {
      return (
        <div className="divide-y" aria-busy="true" aria-label="Carregando unidades">
          {[0, 1].map((i) => (
            <div key={i} className="flex items-center gap-3 px-4 py-3 sm:pl-14">
              <Skeleton className="h-4 w-4 rounded-full" />
              <Skeleton className="h-4 w-48 max-w-[50%]" />
              <Skeleton className="ml-auto h-4 w-24" />
            </div>
          ))}
        </div>
      );
    }
    const unidades = todasDaPlanta.filter((u) => statusCasa(u, status));
    if (unidades.length === 0) {
      return (
        <div className="px-4 py-4 sm:pl-14 text-sm text-muted-foreground">
          {todasDaPlanta.length === 0
            ? "Nenhuma unidade cadastrada nesta planta."
            : "Nenhuma unidade nesta situação."}
        </div>
      );
    }
    return (
      <div className="divide-y">
        {unidades.map((unidade) => (
          <button
            type="button"
            key={unidade.id}
            className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 sm:pl-14 text-left transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none"
            onClick={() => handleUnidadeClick(unidade.id)}
          >
            <span className="flex min-w-0 flex-1 basis-56 items-center gap-2">
              <Zap className="h-4 w-4 shrink-0 text-muted-foreground" />
              <span className="truncate text-sm font-medium">{unidade.nome}</span>
              {getStatusBadge(unidade.status)}
            </span>
            <span className="text-sm text-muted-foreground sm:w-36">
              {getTipoLabel(unidade.tipo)}
            </span>
            <span className="flex items-center gap-1.5 text-sm text-muted-foreground sm:w-40">
              <MapPin className="h-3.5 w-3.5 shrink-0" />
              {unidade.cidade || planta.endereco?.cidade || ""}/{unidade.estado || planta.endereco?.uf || ""}
            </span>
            <span className="text-sm tabular-nums text-muted-foreground sm:w-20 sm:text-center">
              {unidade.potencia ? `${unidade.potencia} kW` : "—"}
            </span>
            <ArrowRight className="ml-auto h-4 w-4 shrink-0 text-muted-foreground" />
          </button>
        ))}
      </div>
    );
  };

  return (
    <Layout>
      <Layout.Main>
        {/* Desktop: a tela ocupa a altura e só a tabela rola (NEXON-158). */}
        <div className="flex flex-col w-full sm:h-full">
          <TitleCard
            title="Sinóptico do ativo"
            description="Escolha a unidade para abrir o diagrama ao vivo."
            icon={Workflow}
            count={loadingPlantas ? undefined : filteredPlantas.length}
          />

          <div className="flex flex-col lg:flex-row gap-3 mb-6">
            <div className="flex-1">
              <BaseFilters<FiltrosTela>
                filters={{ busca: search, status: status || "todas" }}
                config={filtrosConfig}
                onFilterChange={(f) => {
                  if (f.busca !== undefined) setSearch(f.busca);
                  if (f.status !== undefined) {
                    const novo = f.status === "todas" ? "" : f.status;
                    setTela((t) => ({ ...t, status: novo, page: 1 }));
                  }
                }}
              />
            </div>
            <BotaoAtualizar onClick={loadPlantas} carregando={loadingPlantas} />
          </div>

          <KpiFaixa colunas={4}>
            <Kpi rotulo="Plantas" icone={Factory} valor={plantas.length} carregando={loadingPlantas}
              dica="Plantas (clientes ou locais) que você pode ver. Abra uma na lista para escolher a unidade." />
            <Kpi rotulo="Unidades" icone={Zap} valor={indicadores.unidades} carregando={unidadesCarregando}
              dica="Total de unidades somando todas as plantas, e a potência instalada delas."
              detalhe={indicadores.potencia > 0 ? `${indicadores.potencia.toLocaleString("pt-BR")} kW no total` : undefined} />
            <Kpi rotulo="Ativas" icone={CircleCheck} valor={indicadores.ativas} carregando={unidadesCarregando}
              dica="Unidades em operação. Clique para mostrar só as plantas com unidade ativa."
              onClick={() => setTela((t) => ({ ...t, status: status === "ativo" ? "" : "ativo", page: 1 }))}
              ativo={status === "ativo"} />
            <Kpi rotulo="Inativas" icone={CircleOff} valor={indicadores.inativas} carregando={unidadesCarregando}
              dica="Unidades desativadas no cadastro. Clique para mostrar só as plantas com unidade inativa."
              tom={indicadores.inativas > 0 ? "aviso" : undefined}
              onClick={() => setTela((t) => ({ ...t, status: status === "inativo" ? "" : "inativo", page: 1 }))}
              ativo={status === "inativo"} />
          </KpiFaixa>

          <div className="sm:flex-1 sm:min-h-64">
            <BaseTable
              data={filteredPlantas.slice((atual - 1) * limite, atual * limite)}
              columns={colunas}
              pagination={{ page: atual, limit: limite, total: filteredPlantas.length, totalPages: totalPaginas }}
              loading={loadingPlantas}
              onPageChange={(page) => setTela((t) => ({ ...t, page }))}
              onLimitChange={(limit) => setTela((t) => ({ ...t, limit, page: 1 }))}
              renderExpandedRow={renderUnidades}
              expandedRowId={expandedPlantaId}
              onRowToggle={handlePlantaClick}
              error={erroPlantas ? "Não foi possível carregar as plantas." : undefined}
              onRetry={loadPlantas}
              emptyMessage={temFiltro ? "Nenhuma planta encontrada" : "Nenhuma planta cadastrada"}
              emptyDescription={temFiltro ? "Tente outra busca ou situação." : "Cadastre uma planta para ver o sinóptico dela aqui."}
              emptyAction={temFiltro ? (
                <Button variant="outline" size="sm" onClick={limparFiltros}>Limpar filtros</Button>
              ) : undefined}
              emptyIcon={<Factory className="h-8 w-8 opacity-30" />}
            />
          </div>
        </div>
      </Layout.Main>
    </Layout>
  );
}

export default SelecionarUnidadePage;
