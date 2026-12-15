/**
 * Texto de proteção de relé numa linha, igual em todo lugar (modal do DJ, Alarmes ativos,
 * tela de Eventos): «Trip: Sobretensão (59)»; só partida (pickup, sem trip) = «Partida: …».
 * As bandeirolas que o URP6000 entrega por Modbus são de atuação — hoje tudo é «Trip»;
 * `partida` fica pronto para quando houver fonte (pontos DNP3 do relé).
 */
export const NOME_PROTECAO: Record<string, string> = {
  '27': 'Subtensão (27)',
  '59': 'Sobretensão (59)',
  '50': 'Sobrecorrente Inst. (50)',
  '51': 'Sobrecorrente Temp. (51)',
  '67': 'Sobrecorrente Dir. (67)',
  '32': 'Potência Dir. (32)',
  '46': 'Deseq. Corrente (46)',
  '47': 'Seq. de Fase (47)',
  '78': 'Osc. Potência (78)',
  '81': 'Frequência (81)',
  '86': 'Bloqueio (86)',
  '86_painel': 'Bloqueio (86)',
  fba: 'Falha Bobina Abertura',
};

export function textoProtecao(codigo: string, partida = false): string {
  const nome = NOME_PROTECAO[codigo] ?? codigo;
  if (codigo === 'fba') return `Alarme: ${nome}`;
  return `${partida ? 'Partida' : 'Trip'}: ${nome}`;
}

/** Alarme de proteção de relé (dados_snapshot.kind = 'protecao_rele') → «Trip: …»; outro tipo → null. */
export function textoAlarmeProtecao(log: { dados_snapshot?: unknown } | null | undefined): string | null {
  const s = (log?.dados_snapshot ?? null) as { kind?: string; codigo?: unknown; partida?: unknown } | null;
  if (!s || s.kind !== 'protecao_rele' || s.codigo == null) return null;
  return textoProtecao(String(s.codigo), !!s.partida);
}
