/**
 * Padrão visual do NexON web (NEXON-168). Toda tela monta com estes blocos:
 * TitleCard → filtros (BaseFilters + BotaoAtualizar + ação principal) → FiltroAtivo →
 * KpiFaixa (telas operacionais) → BaseTable ou Painéis. Estados: EstadoVazio / EstadoErro.
 */
export type { Tom } from './tom';
export { classeTom } from './tom';
export { StatusBadge } from './StatusBadge';
export { Painel, Secao, Campo } from './Painel';
export { Kpi, KpiFaixa } from './Kpi';
export type { KpiProps } from './Kpi';
export { EstadoVazio, EstadoErro } from './Estados';
export { Aviso } from './Aviso';
export { FiltroAtivo } from './FiltroAtivo';
export { BotaoAtualizar } from './BotaoAtualizar';
