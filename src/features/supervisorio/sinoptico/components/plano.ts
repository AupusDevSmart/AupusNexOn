import { createContext, useContext } from "react";

/**
 * Dentro do painel de leituras do unifilar os blocos (KPIs, grandezas, demanda) são
 * seções de UMA superfície, não cartões soltos: sem borda própria e sem repetir o aviso
 * de comunicação (o cabeçalho do painel mostra um só).
 */
export const PlanoContext = createContext(false);
export const usePlano = () => useContext(PlanoContext);
