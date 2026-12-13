import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import StandingsTable from './StandingsTable';
import * as api from '../services/api';
import { standingsRow } from '../test/fixtures';

vi.mock('../services/api', () => ({
  fetchStandings: vi.fn(),
  fetchPlacement: vi.fn(),
  fetchCertificates: vi.fn(),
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

  it('offers the Urkunden once the Endplatzierung is decided', async () => {
    api.fetchStandings.mockResolvedValue([standingsRow(1, 'Asse')]);
    api.fetchPlacement.mockResolvedValue([{ ...standingsRow(1, 'Asse'), place: 1, swiss_rank: 1 }]);
    api.fetchCertificates.mockResolvedValue({ final: true, split: false, certificates: [] });
    const onPrint = vi.fn();
    render(<StandingsTable tournament={{ id: 7, ko_enabled: true, is_active: true }} onPrintCertificates={onPrint} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Urkunden drucken' }));
    expect(api.fetchCertificates).toHaveBeenCalledWith(7);
    expect(onPrint).toHaveBeenCalled();
  });

  it('offers no Urkunden while the placement is open or the tournament still runs without KO', async () => {
    api.fetchStandings.mockResolvedValue([standingsRow(1, 'Asse')]);
    api.fetchCertificates.mockResolvedValue({ final: false, split: false, certificates: [] });
    const { unmount } = render(<StandingsTable tournament={{ id: 7, is_active: false }} onPrintCertificates={vi.fn()} />);
    await screen.findByText('Asse');
    expect(api.fetchCertificates).toHaveBeenCalledWith(7);
    expect(screen.queryByRole('button', { name: 'Urkunden drucken' })).not.toBeInTheDocument();
    unmount();

    api.fetchCertificates.mockClear();
    render(<StandingsTable tournament={{ id: 8, is_active: true }} onPrintCertificates={vi.fn()} />);
    await screen.findByText('Asse');
    expect(api.fetchCertificates).not.toHaveBeenCalled();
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

  it('finds a team by either player, ignoring case', async () => {
    api.fetchStandings.mockResolvedValue([
      standingsRow(1, 'Asse', { player1: 'Xaver', player2: 'Yvonne' }), standingsRow(2, 'Blocker'),
    ]);
    const user = userEvent.setup();
    render(<StandingsTable tournament={tournament} />);
    await screen.findByText('Asse');
    const search = screen.getByRole('textbox', { name: 'Team oder Spieler suchen' });

    await user.type(search, 'xaver');
    expect(screen.getByText('Asse')).toBeInTheDocument();
    expect(screen.queryByText('Blocker')).not.toBeInTheDocument();

    await user.clear(search);
    await user.type(search, 'BLOCKER ZWEI');
    expect(screen.getByText('Blocker')).toBeInTheDocument();
    expect(screen.queryByText('Asse')).not.toBeInTheDocument();

    await user.clear(search);
    await user.type(search, 'ASS');
    expect(screen.getByText('Asse')).toBeInTheDocument();
  });

  it('shows the pair column for teams only', async () => {
    api.fetchStandings.mockResolvedValue([standingsRow(1, 'Asse')]);
    const { unmount } = render(<StandingsTable tournament={tournament} />);
    expect(await screen.findByText('Asse Eins & Asse Zwei')).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader')).toHaveLength(9); // incl. Feinwertung
    unmount();

    render(<StandingsTable tournament={{ id: 7, is_singles: true }} />);
    await screen.findByText('Asse');
    expect(screen.queryByText('Asse Eins & Asse Zwei')).not.toBeInTheDocument();
    expect(screen.getAllByRole('columnheader')).toHaveLength(8);
  });

  it('highlights the podium, places 1 to 3', async () => {
    api.fetchStandings.mockResolvedValue([1, 2, 3, 4].map((rank) => standingsRow(rank, `Team ${rank}`)));
    render(<StandingsTable tournament={tournament} />);
    await screen.findByText('Team 4');

    const rankBadge = (rank) => within(screen.getByText(`Team ${rank}`).closest('tr')).getAllByRole('cell')[0].firstChild;
    expect(rankBadge(1)).toHaveClass('bg-ink');
    expect(rankBadge(3)).toHaveClass('bg-ink');
    expect(rankBadge(4)).not.toHaveClass('bg-ink');
    expect(screen.queryByText('Keine Einträge gefunden.')).not.toBeInTheDocument();
  });

  it('says it is loading until the first answer arrives', async () => {
    let resolve;
    api.fetchStandings.mockReturnValue(new Promise((r) => { resolve = r; }));
    render(<StandingsTable tournament={tournament} />);
    expect(screen.getByText('Lade Tabelle...')).toBeInTheDocument();

    resolve([]);
    expect(await screen.findByText('Keine Einträge gefunden.')).toBeInTheDocument();
  });

  it('logs a failed load', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    api.fetchStandings.mockRejectedValue(new Error('offline'));
    render(<StandingsTable tournament={tournament} />);

    await screen.findByText('Keine Einträge gefunden.');
    expect(error).toHaveBeenCalledWith(new Error('offline'));
  });

  it('loads the newly picked tournament', async () => {
    api.fetchStandings.mockResolvedValue([]);
    const { rerender } = render(<StandingsTable tournament={{ id: 1 }} />);
    await screen.findByText('Keine Einträge gefunden.');
    rerender(<StandingsTable tournament={{ id: 2 }} />);

    await vi.waitFor(() => expect(api.fetchStandings).toHaveBeenLastCalledWith(2));
  });
});
