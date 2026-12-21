import type { Tom } from '@/core/components/common/padrao';
import type { CanalNotificacao, EventoNotificacao } from '@/services/regras-notificacao.services';

export const EVENTOS: { value: EventoNotificacao; label: string; tom: Tom }[] = [
  { value: 'falha', label: 'Falha', tom: 'perigo' },
  { value: 'alerta', label: 'Alerta', tom: 'aviso' },
  { value: 'sem_comunicacao', label: 'Sem comunicação', tom: 'neutro' },
  { value: 'falta_energia', label: 'Falta de energia', tom: 'info' },
];

export const CANAIS: { value: CanalNotificacao; label: string; curto: string }[] = [
  { value: 'push', label: 'Push no app', curto: 'Push' },
  { value: 'email', label: 'E-mail', curto: 'E-mail' },
  { value: 'whatsapp', label: 'WhatsApp', curto: 'WhatsApp' },
];

/** Grupos de "Quem recebe" (os mesmos da API). */
export const GRUPOS: { id: string; rotulo: string; papeis: string[] }[] = [
  { id: 'administradores', rotulo: 'Administradores', papeis: ['admin', 'admin_conta'] },
  { id: 'operadores', rotulo: 'Operadores', papeis: ['operador'] },
  { id: 'proprietarios', rotulo: 'Proprietários', papeis: ['proprietario'] },
  { id: 'analistas', rotulo: 'Analistas', papeis: ['analista_automacao', 'analista_operacao'] },
];

/** "Push · E-mail · WhatsApp", sempre na mesma ordem. */
export const textoCanais = (canais: string[]) =>
  CANAIS.filter((c) => canais.includes(c.value))
    .map((c) => c.curto)
    .join(' · ');
