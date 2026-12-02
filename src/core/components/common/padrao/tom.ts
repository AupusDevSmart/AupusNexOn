/** Tom semântico do padrão NexON (NEXON-168). Mapeia para as classes `.nx-tom-*` do globals.css. */
export type Tom = 'sucesso' | 'aviso' | 'perigo' | 'info' | 'neutro';

export const classeTom = (tom: Tom = 'neutro') => `nx-tom-${tom}`;
