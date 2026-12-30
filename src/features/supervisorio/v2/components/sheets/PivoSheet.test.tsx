import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { TooltipProvider } from '@/components/ui/tooltip';
import { api } from '@/config/api';
import { useUserStore } from '@/store/useUserStore';
import { PivoSheet } from './PivoSheet';

vi.mock('@/config/api', () => ({ api: { get: vi.fn(), post: vi.fn(), delete: vi.fn() } }));
vi.mock('./GraficoPivo', () => ({ GraficoPivo: ({ resumo }: { resumo: string }) => <div>Gráfico {resumo}</div> }));

// NEXON-257 — a ficha só mostra o que o servidor calculou (`situacao`): texto, botão e trava.
const parado = {
  estado: 'parado', operando: false, texto: 'Parado · Pronto para ligar', detalhe: null, rotulo: 'Normal', tom: 'ok', sentido: null, percentual: null,
  com_agua: null, origem: null, chave: 'remoto', bomba_ligada: false, lido_em: new Date().toISOString(),
  botao: { acao: 'ligar', rotulo: 'Ligar', ativo: true, aviso: null },
};
const irrigando = {
  ...parado, estado: 'operando', operando: true, texto: 'Irrigando · Direita · 50% · Molhado', sentido: 'direita', percentual: 50, com_agua: true, origem: 'nexon', bomba_ligada: true,
  botao: { acao: 'desligar_modificar', rotulo: 'Desligar / Modificar', ativo: true, aviso: null },
};
const LOCAL = 'Chave em Local · comando pelo NexON bloqueado';
const inicio = '2026-12-24T20:10:00.000Z';
const estadoCom = (situacao: object) => ({
  situacao,
  // Entradas atrasadas de propósito: dizem «parado» e a tela não pode deduzir nada delas.
  pivo: { comandos: { direita: true, esquerda: true, desligar: true }, status: { direita: 0, esquerda: 0, desligado: null, erro: 0 }, irrigacao_h: { horas: 0.6, em_curso: false, inicio, fim: '2026-12-24T20:47:00.000Z' } },
  bombeamento: null, sequencia_cfg: { pressurizacao_s: 0, confirma_giro_s: 0 },
  sequencia: { id: 's', acao: 'girar_direita', status: 'falhou', passos: [], erro: 'Falha na TON: Queda de pressão', created_at: inicio, finished_at: inicio },
});
const custos = {
  energia_kwh: 122, custo_total: 85.4,
  linhas: [{ posto: 'ponta', kwh: 0, tarifa: 2.1, custo: 0 }, { posto: 'fora_ponta', kwh: 122, tarifa: 0.7, custo: 85.4 }, { posto: 'reservado', kwh: 0, tarifa: 0.7, custo: 0 }],
};
const eventos = [{
  id: 'a1', em: new Date(Date.now() - 12 * 60_000).toISOString(), fim_em: null, equipamento: { id: 'pv', nome: 'Pivo 11', local: null, tipo: 'pivo' }, categoria: 'alarme',
  titulo: 'Encoder não responde', etiqueta: { texto: 'Ativo', tom: 'alerta' }, origem: 'Sistema', confirmacao: null, criticidade: 'alta', resumo: null, chamado: null,
  linha_do_tempo: [{ em: '2026-12-24T20:10:00.000Z', texto: 'Encoder parou de responder', tom: 'alerta' }],
}];

function abrir(situacao: object, consulta: Promise<unknown> = Promise.resolve({ data: estadoCom(situacao) })) {
  vi.mocked(api.post).mockImplementation((url: string) => (url.endsWith('/consultar') ? consulta : Promise.resolve({ data: {} })) as never);
  vi.mocked(api.get).mockImplementation((url: string) => {
    if (url.endsWith('/estado')) return Promise.resolve({ data: estadoCom(situacao) }) as never;
    if (url.includes('custos-horario')) return Promise.resolve({ data: custos }) as never;
    if (url.includes('historico-eventos')) return Promise.resolve({ data: { eventos, proximo: null } }) as never;
    return Promise.resolve({ data: null }) as never;
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><TooltipProvider><PivoSheet equipamentoId="pv" nome="Pivo 11" onClose={() => {}} /></TooltipProvider></MemoryRouter>
    </QueryClientProvider>,
  );
}
const botao = (nome: string | RegExp) => screen.findByRole('button', { name: nome }) as Promise<HTMLButtonElement>;

describe('ficha do pivô: estado e botão vêm do servidor (NEXON-257)', () => {
  beforeEach(() => {
    vi.mocked(api.post).mockReset(); vi.mocked(api.get).mockReset();
    const st = useUserStore.getState();
    useUserStore.setState({ capacidades: { ...st.capacidades, comandar: true, verValores: true } });
  });

  it('ao abrir consulta a TON; até responder, «Atualizando status do pivô…» sem ação', async () => {
    let responde: (v: unknown) => void = () => undefined;
    abrir(irrigando, new Promise((ok) => { responde = ok; }));
    const b = await botao('Atualizando status do pivô…');
    expect(b.disabled).toBe(true);
    expect(vi.mocked(api.post).mock.calls[0][0]).toBe('/pivos/pv/consultar');
    await waitFor(() => expect(vi.mocked(api.get).mock.calls.some(([u]) => u === '/pivos/pv/estado')).toBe(true));
    expect(screen.queryByText(/Irrigando/)).toBeNull();
    responde({ data: estadoCom(irrigando) });
    expect(await botao('Desligar / Modificar')).toBeTruthy();
  });

  it('Pivô 11: servidor diz irrigando → um botão só, vermelho, mesmo com entradas em 0 e partida «falhou»', async () => {
    abrir(irrigando);
    const b = await botao('Desligar / Modificar');
    expect(b.disabled).toBe(false);
    expect(screen.getByText(/Irrigando · Direita · 50% · Molhado/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ligar' })).toBeNull();
    expect(screen.queryByText(/Irrigação avançada/)).toBeNull();
    expect(screen.queryByText(/NexON\b.*origem|painel local/i)).toBeNull();
    fireEvent.click(b);
    expect(await screen.findByText('Desligar')).toBeTruthy();
  });

  it('parado: só o Ligar (sem o link Irrigação avançada, que abria a mesma tela)', async () => {
    abrir(parado);
    expect((await botao('Ligar')).disabled).toBe(false);
    expect(screen.queryByText(/Irrigação avançada/)).toBeNull();
    expect(screen.getByText(/Parado · Pronto para ligar/)).toBeTruthy();
  });

  it.each([
    ['parado', { ...parado, texto: 'Parado · Chave em Local', chave: 'local', botao: { acao: 'ligar', rotulo: 'Ligar', ativo: false, aviso: LOCAL } }, 'Ligar'],
    ['operando', { ...irrigando, origem: 'painel', chave: 'local', botao: { acao: 'desligar_modificar', rotulo: 'Desligar / Modificar', ativo: false, aviso: LOCAL } }, 'Desligar / Modificar'],
  ])('chave em Local, %s: botão inativo com o aviso', async (_n, sit, rotulo) => {
    abrir(sit);
    expect((await botao(rotulo)).disabled).toBe(true);
    expect(screen.getByText(LOCAL)).toBeTruthy();
    expect(screen.queryByText(/Irrigação avançada/)).toBeNull();
  });

  it('a consulta falhou: usa a leitura do servidor em vez de travar', async () => {
    abrir(parado, Promise.reject(new Error('rede')));
    expect((await botao('Ligar')).disabled).toBe(false);
  });

  it('custo da irrigação: janela dela no card; diálogo com Irrigação · Mês, sem Safra nem rodapé, com download', async () => {
    abrir(parado);
    expect(await screen.findByText('R$ 85,40')).toBeTruthy();
    const pedido = vi.mocked(api.get).mock.calls.find(([u]) => String(u).includes('custos-horario'))!;
    expect(pedido[1]).toMatchObject({ params: { periodo: 'intervalo', inicio, fim: '2026-12-24T20:47:00.000Z' } });
    fireEvent.click(screen.getByText('Custos por horário'));
    expect((await botao('Baixar planilha (.xlsx)')).title).toBe('Baixar planilha (.xlsx)');
    expect(screen.getByRole('button', { name: 'Mês' })).toBeTruthy();
    expect(screen.queryByText('Safra')).toBeNull();
    expect(screen.queryByText(/R\$\/mm\/ha|Bombeamento 122/)).toBeNull();
    const postos = ['Reservado', 'Fora de ponta', 'Ponta', 'Demanda'].map((t) => screen.getByText(t));
    postos.slice(1).forEach((el, i) => expect(postos[i].compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Mês' }));
    await waitFor(() => expect(vi.mocked(api.get).mock.calls.some(([, c]) => (c as { params?: { periodo?: string } })?.params?.periodo === 'mes')).toBe(true));
  });

  it('histórico: uma bolinha por evento, criticidade em texto, etapas sem bolinha e seção que recolhe', async () => {
    abrir(parado);
    const titulo = await screen.findByText('Encoder não responde');
    const linha = titulo.closest('li')!;
    expect(linha.querySelectorAll('.nx-tom-ponto')).toHaveLength(1);
    expect(linha.textContent).toContain('Ativo · há 12 min');
    expect(linha.textContent).toContain('· Alta · Sistema');
    fireEvent.click(screen.getByRole('button', { name: 'Ver detalhes do evento' }));
    expect(await screen.findByText('Encoder parou de responder')).toBeTruthy();
    expect(linha.querySelectorAll('.nx-tom-ponto')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Recolher o histórico' }));
    expect(screen.queryByText('Encoder não responde')).toBeNull();
  });
});
