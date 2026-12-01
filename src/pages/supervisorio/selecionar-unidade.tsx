import { Layout } from "@/components/common/Layout";
import { TitleCard } from "@/components/common/title-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  MapPin, Zap, Factory, Building2,
  Search, Loader2, ArrowRight, RefreshCw
} from "lucide-react";
import { useEffect, useRef, useState, useMemo, useCallback } from "react";
import { BaseTable, limiteValido, paginaValida, POR_PAGINA_PADRAO } from "@/core/components/common/base-table/BaseTable";
import type { TableColumn } from "@/core/types/base";
import { useNavigate } from "react-router-dom";
import { PlantasService, type PlantaResponse } from "@/services/plantas.services";
import { type Unidade } from "@/services/unidades.services";
import { api } from "@/config/api";
import { useFiltrosNaUrl } from "@/hooks/useEstadoLembrado";
import { useUserStore } from "@/store/useUserStore";

const unidadeCasa = (u: Unidade, s: string) =>
  u.nome?.toLowerCase().includes(s) ||
  (u as any).cidade?.toLowerCase().includes(s) ||
  (u as any).tipo?.toLowerCase().includes(s);

/** A planta entra na busca pelos próprios campos ou por alguma unidade dela. */
const plantaCasa = (p: PlantaResponse, unidades: Unidade[], s: string) =>
  p.nome?.toLowerCase().includes(s) ||
  p.endereco?.cidade?.toLowerCase().includes(s) ||
  p.endereco?.uf?.toLowerCase().includes(s) ||
  p.cnpj?.includes(s) ||
  p.localizacao?.toLowerCase().includes(s) ||
  unidades.some((u) => unidadeCasa(u, s));

export function SelecionarUnidadePage() {
  // NEXON-20: o proprietário não vê o próprio nome na lista — a coluna some.
  const verNomeProprietario = useUserStore((s) => s.capacidades.verNomeProprietario);
  const navigate = useNavigate();
  const [plantas, setPlantas] = useState<PlantaResponse[]>([]);
  const [unidadesByPlanta, setUnidadesByPlanta] = useState<Record<string, Unidade[]>>({});
  // Busca, planta aberta, página e itens por página ficam na URL
  // (?busca=&planta=&page=&limit=) e são lembrados: ao voltar do sinóptico de
  // uma unidade, a lista está como foi deixada (NEXON-158).
  const [tela, setTela] = useFiltrosNaUrl("sinoptico:unidades", { busca: "", planta: "", page: 1, limit: POR_PAGINA_PADRAO });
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

  const loadPlantas = useCallback(async () => {
    try {
      setLoadingPlantas(true);
      const response = await PlantasService.getAllPlantas({ limit: 100 });
      const data = response.data || [];
      setPlantas(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error("Erro ao carregar plantas:", err);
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
    if (!search.trim()) return plantas;
    const s = search.toLowerCase();
    return plantas.filter((p) => plantaCasa(p, unidadesByPlanta[p.id] || [], s));
  }, [plantas, search, unidadesByPlanta]);

  const totalPaginas = Math.max(1, Math.ceil(filteredPlantas.length / limite));
  // Enquanto carrega, mantém a página pedida (a lista ainda está vazia).
  const atual = loadingPlantas && plantas.length === 0 ? pagina : Math.min(pagina, totalPaginas);

  const getStatusBadge = (status: string) => {
    const s = status?.toLowerCase();
    if (s === "ativo") return <Badge className="bg-emerald-500/15 text-emerald-500 border-emerald-500/30 text-[11px]">Ativo</Badge>;
    if (s === "inativo") return <Badge className="bg-zinc-500/15 text-zinc-400 border-zinc-500/30 text-[11px]">Inativo</Badge>;
    return <Badge variant="outline" className="text-[11px]">{status || "—"}</Badge>;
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
            <Factory className="h-4 w-4 text-blue-500" />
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
              <Building2 className="h-4 w-4 text-gray-500" />
              <div>
                <span className="text-sm">{(planta as any).proprietario?.nome || "—"}</span>
                {(planta as any).proprietario?.cpf_cnpj && (
                  <div className="text-xs text-muted-foreground">
                    {(planta as any).proprietario.tipo === 'pessoa_fisica' ? 'CPF' : 'CNPJ'}: {(planta as any).proprietario.cpf_cnpj}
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
    {
      key: "unidades",
      label: "Unidades",
      className: "w-28 text-center",
      render: (planta) =>
        unidadesByPlanta[planta.id]
          ? <span className="font-semibold">{unidadesByPlanta[planta.id].length}</span>
          : <Loader2 className="h-3.5 w-3.5 animate-spin mx-auto text-muted-foreground" />,
    },
  ];

  // Unidades da planta aberta: clicar abre o sinóptico da unidade.
  const renderUnidades = (planta: PlantaResponse) => {
    const unidades = unidadesByPlanta[planta.id];
    if (!unidades) {
      return (
        <div className="flex items-center gap-2 px-4 py-4 sm:pl-14 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Carregando unidades...
        </div>
      );
    }
    if (unidades.length === 0) {
      return (
        <div className="px-4 py-4 sm:pl-14 text-sm text-muted-foreground">
          Nenhuma unidade cadastrada nesta planta
        </div>
      );
    }
    return (
      <div className="divide-y">
        {unidades.map((unidade) => (
          <button
            type="button"
            key={unidade.id}
            className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 sm:pl-14 text-left hover:bg-primary/5"
            onClick={() => handleUnidadeClick(unidade.id)}
          >
            <span className="flex min-w-0 flex-1 basis-56 items-center gap-2">
              <Zap className="h-4 w-4 shrink-0 text-amber-500" />
              <span className="truncate text-sm font-medium">{unidade.nome}</span>
              {getStatusBadge((unidade as any).status)}
            </span>
            <span className="w-36 text-sm text-muted-foreground">
              {getTipoLabel((unidade as any).tipo)}
            </span>
            <span className="flex w-40 items-center gap-1.5 text-sm text-muted-foreground">
              <MapPin className="h-3.5 w-3.5 shrink-0" />
              {(unidade as any).cidade || planta.endereco?.cidade || ""}/{(unidade as any).estado || planta.endereco?.uf || ""}
            </span>
            <span className="w-20 text-sm text-muted-foreground sm:text-center">
              {(unidade as any).potencia ? `${(unidade as any).potencia} kW` : "—"}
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
            title="Sinóptico"
            description="Selecione uma unidade para visualizar o diagrama sinóptico"
          />

          {/* Filters */}
          <div className="flex items-center gap-3 flex-wrap mb-6">
            <div className="relative flex-1 min-w-0 w-full sm:min-w-[280px] max-w-lg">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Buscar planta, unidade, CNPJ ou localização..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="pl-9"
              />
            </div>
            <div className="flex-1" />
            <Button variant="outline" onClick={loadPlantas} className="flex items-center gap-2">
              <RefreshCw className="h-4 w-4" />
              Atualizar
            </Button>
          </div>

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
              emptyMessage={search ? "Nenhuma planta encontrada" : "Nenhuma planta cadastrada"}
              emptyIcon={<Factory className="h-8 w-8 opacity-30" />}
            />
          </div>
        </div>
      </Layout.Main>
    </Layout>
  );
}

export default SelecionarUnidadePage;
