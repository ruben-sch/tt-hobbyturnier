import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import StandingsTable from './StandingsTable';
import * as api from '../services/api';
import { standingsRow } from '../test/fixtures';

vi.mock('../services/api', () => ({
  fetchStandings: vi.fn(),
  fetchPlacement: vi.fn(),
}));

const tournament = { id: 7 };

describe('StandingsTable', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('renders the standings with signed differences', async () => {
    api.fetchStandings.mockResolvedValue([
      standingsRow(1, 'Asse'),
      standingsRow(2, 'Blocker', { set_diff: -3 }),
      standingsRow(3, 'Chopper', { set_diff: 0 }),
    ]);
    render(<StandingsTable tournament={tournament} />);

    expect(await screen.findByText('Asse')).toBeInTheDocument();
    expect(api.fetchStandings).toHaveBeenCalledWith(7);
    expect(screen.getByText('(+5)')).toBeInTheDocument();
    expect(screen.getByText('(-3)')).toBeInTheDocument();
    expect(screen.getByText('(0)')).toBeInTheDocument();
    expect(screen.queryByText('Bälle')).not.toBeInTheDocument();
  });

  it('shows the Endplatzierung once the KO phase began', async () => {
    api.fetchStandings.mockResolvedValue([standingsRow(1, 'Asse'), standingsRow(2, 'Blocker')]);
    api.fetchPlacement.mockResolvedValue([
      { ...standingsRow(2, 'Blocker'), place: 1, swiss_rank: 2 },
      { ...standingsRow(1, 'Asse'), place: 2, swiss_rank: 1 },
    ]);
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    render(<StandingsTable tournament={{ id: 7, ko_enabled: true }} />);

    const section = await screen.findByRole('region', { name: 'Endplatzierung' });
    expect(api.fetchPlacement).toHaveBeenCalledWith(7);
    expect(section).toHaveTextContent('1.Blocker');
    expect(section).toHaveTextContent('2.Asse');

    await userEvent.click(screen.getByRole('button', { name: /Endplatzierung \(CSV\)/ }));
    expect(open).toHaveBeenCalledWith('/api/tournaments/7/export/placement-csv', '_blank');
    open.mockRestore();
  });

  it('exports the top 4 per class in an Einzelturnier', async () => {
    api.fetchStandings.mockResolvedValue([standingsRow(1, 'Lena')]);
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    render(<StandingsTable tournament={{ id: 7, is_singles: true }} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Top 4 je Klasse' }));
    expect(open).toHaveBeenCalledWith('/api/tournaments/7/export/class-placement-csv', '_blank');
    open.mockRestore();
  });

  it('skips the Endplatzierung before the KO phase', async () => {
    api.fetchStandings.mockResolvedValue([standingsRow(1, 'Asse')]);
    render(<StandingsTable tournament={tournament} />);
    await screen.findByText('Asse');
    expect(api.fetchPlacement).not.toHaveBeenCalled();
    expect(screen.queryByRole('region', { name: 'Endplatzierung' })).not.toBeInTheDocument();
  });

  it('ignores a late answer for the previously selected tournament', async () => {
    let resolveOld;
    api.fetchStandings
      .mockReturnValueOnce(new Promise((resolve) => { resolveOld = resolve; }))
      .mockResolvedValueOnce([standingsRow(1, 'Neu')]);
    const { rerender } = render(<StandingsTable tournament={{ id: 1 }} />);
    rerender(<StandingsTable tournament={{ id: 2 }} />);
    expect(await screen.findByText('Neu')).toBeInTheDocument();

    resolveOld([standingsRow(1, 'Alt')]);
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByText('Alt')).not.toBeInTheDocument();
    expect(screen.getByText('Neu')).toBeInTheDocument();
  });

  it('filters by team and player name', async () => {
    api.fetchStandings.mockResolvedValue([standingsRow(1, 'Asse'), standingsRow(2, 'Blocker')]);
    const user = userEvent.setup();
    render(<StandingsTable tournament={tournament} />);
    await screen.findByText('Asse');

    const search = screen.getByPlaceholderText('Team oder Spieler suchen...');
    await user.type(search, 'xyz');
    expect(screen.getByText('Keine Einträge gefunden.')).toBeInTheDocument();

    await user.clear(search);
    await user.type(search, 'BLOCK');
    expect(screen.getByText('Blocker')).toBeInTheDocument();
    expect(screen.queryByText('Asse')).not.toBeInTheDocument();
  });

  it('opens the CSV export', async () => {
    api.fetchStandings.mockResolvedValue([]);
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    const user = userEvent.setup();
    render(<StandingsTable tournament={tournament} />);

    await user.click(screen.getByRole('button', { name: /CSV Export/ }));
    expect(open).toHaveBeenCalledWith('/api/tournaments/7/export/csv', '_blank');
  });

  it('opens the PDF archive', async () => {
    api.fetchStandings.mockResolvedValue([]);
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    const user = userEvent.setup();
    render(<StandingsTable tournament={tournament} />);

    await user.click(screen.getByRole('button', { name: /PDF-Archiv/ }));
    expect(open).toHaveBeenCalledWith('/api/tournaments/7/export/pdf', '_blank');
  });

  it('shows an empty table when loading fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    api.fetchStandings.mockRejectedValue(new Error('offline'));
    render(<StandingsTable tournament={tournament} />);

    expect(await screen.findByText('Keine Einträge gefunden.')).toBeInTheDocument();
  });

  it('shows players without player column or draws in an Einzelturnier', async () => {
    api.fetchStandings.mockResolvedValue([standingsRow(1, 'Anna', { player1: 'Anna', player2: '', game_points: 1 })]);
    render(<StandingsTable tournament={{ id: 7, is_singles: true }} />);
    expect(await screen.findByText('Anna')).toBeInTheDocument();
    expect(screen.getAllByText('Siege').length).toBeGreaterThan(0);
    expect(screen.queryByText('S - U - N')).not.toBeInTheDocument();
    expect(screen.getByText('1 - 1')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Spieler suchen...')).toBeInTheDocument();
    expect(screen.getByText(/Summe der Siege/)).toBeInTheDocument();
  });
});
