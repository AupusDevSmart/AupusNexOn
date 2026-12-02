import { EnvioSemanalPainel } from '@/features/monitoramento-fv/envio-compartilhado';

/**
 * Envio automático do Relatório de Gestão de Energia (consumo). Mesmo esquema do boletim de
 * geração (dia, horário, grupo, prévia e envio); nasce desligado.
 */
export function ConsumoEnvioConfig() {
  return (
    <EnvioSemanalPainel
      base="/relatorios/consumo"
      nome="relatório de consumo"
      descricao="Manda o link do PDF por WhatsApp toda semana, no dia e horário escolhidos."
      vazioAlvos="Sem grupo escolhido nem destinatários com unidade medida."
    />
  );
}

export default ConsumoEnvioConfig;
