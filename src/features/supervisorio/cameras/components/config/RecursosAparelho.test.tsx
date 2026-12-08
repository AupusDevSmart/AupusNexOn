import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { SistemaAgente } from '../../types';
import { barrasDoSistema, formatarGb, formatarMb, RecursosAparelho } from './RecursosAparelho';

const SISTEMA: SistemaAgente = {
  memoria: { total_mb: 8063, usada_mb: 1874, disponivel_mb: 6189 },
  armazenamento: { total_gb: 31.3, usado_gb: 29, livre_gb: 2.3 },
  hd: null,
  em: '2026-12-08T15:00:00.000Z',
};

describe('RecursosAparelho (NEXON-179)', () => {
  it('formata no padrão brasileiro', () => {
    expect(formatarGb(31.3)).toBe('31,3 GB');
    expect(formatarGb(1000.2)).toBe('1.000 GB');
    expect(formatarMb(8063)).toBe('7,9 GB');
    expect(formatarMb(512)).toBe('512 MB');
  });

  it('mostra memória e armazenamento com usado, total e disponível', () => {
    render(<RecursosAparelho sistema={SISTEMA} />);
    expect(screen.getByText('Memória')).toBeInTheDocument();
    expect(screen.getByText('1,8 GB de 7,9 GB')).toBeInTheDocument();
    expect(screen.getByText('6 GB disponíveis')).toBeInTheDocument();
    expect(screen.getByText('29 GB de 31,3 GB')).toBeInTheDocument();
    expect(screen.getByText('2,3 GB disponíveis')).toBeInTheDocument();
    expect(screen.getByRole('meter', { name: 'Armazenamento: 93% usado' })).toBeInTheDocument();
    expect(screen.queryByText('HD da gravação')).not.toBeInTheDocument();
  });

  it('sem dado não mostra nada', () => {
    const { container } = render(<RecursosAparelho sistema={null} />);
    expect(container).toBeEmptyDOMElement();
    expect(barrasDoSistema({ memoria: null, armazenamento: null, hd: null, em: null })).toEqual([]);
  });

  it('HD da gravação aparece quando o aparelho manda', () => {
    const b = barrasDoSistema({ ...SISTEMA, hd: { total_gb: 1000, usado_gb: 250, livre_gb: 750 } });
    expect(b.map((x) => x.rotulo)).toEqual(['Memória', 'Armazenamento', 'HD da gravação']);
    expect(b[2].pct).toBe(25);
  });
});
