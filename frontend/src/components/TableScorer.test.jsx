import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TableScorer from './TableScorer';
import * as api from '../services/api';
import { LiveEventsContext, createLiveEvents } from '../hooks/useLiveEvents';

vi.mock('../services/api', () => ({
  fetchLiveMatches: vi.fn(),
  fetchMatch: vi.fn(),
  submitGameResult: vi.fn(),
}));

const tournaments = [{ id: 1, name: 'Testturnier', best_of_sets: 5, is_active: true }];

const game = (id, order, extra = {}) => ({
  id,
  game_order: order,
  player_a_name: `A${order}`,
  player_b_name: `B${order}`,
  is_completed: false,
  sets_won_a: 0,
  sets_won_b: 0,
  ...extra,
});

const liveMatch = {
  match_id: 42, tournament_id: 1, tournament_name: 'Testturnier', best_of_sets: 5, sets_to_win: 3, round_number: 1,
  team_a_name: 'Team Alpha', team_b_name: 'Team Beta', active_game_desc: 'Einzel 1: A1 vs B2',
  score_a: 0, score_b: 0, is_completed: false,
};

// Opens match 42 from the list of running matches.
async function openMatch(user) {
  await user.click(await screen.findByRole('button', { name: /Team Alpha/ }));
  await screen.findByText(/Ergebnis eintragen/);
}

const match = {
  id: 42,
  team_a: { name: 'Team Alpha', player1_name: 'A1', player2_name: 'A2' },
  team_b: { name: 'Team Beta', player1_name: 'B1', player2_name: 'B2' },
  score_a: 0,
  score_b: 0,
  individual_games: [game(101, 1), game(102, 2)],
};

describe('TableScorer', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    api.fetchLiveMatches.mockResolvedValue([liveMatch]);
    api.fetchMatch.mockResolvedValue(match);
    api.submitGameResult.mockResolvedValue({});
  });

  it('opens a running match and saves the tapped set count', async () => {
    const user = userEvent.setup();
    render(<TableScorer tournaments={tournaments} />);

    await openMatch(user);

    expect(screen.getByText('Ergebnis eintragen (A1 vs. B1)')).toBeInTheDocument();
    expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '3:1' }));
    expect(api.submitGameResult).toHaveBeenCalledWith(42, 101, 3, 1);
  });

  it('offers exactly the possible results for best of 5 and best of 3', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<TableScorer tournaments={tournaments} />);
    await openMatch(user);

    const labels = () => screen.getAllByRole('button', { name: /^\d:\d$/ }).map(b => b.textContent);
    expect(within(screen.getByText('Sieg A1').parentElement).getAllByRole('button').map(b => b.textContent))
      .toEqual(['3:0', '3:1', '3:2']);
    expect(within(screen.getByText('Sieg B1').parentElement).getAllByRole('button').map(b => b.textContent))
      .toEqual(['0:3', '1:3', '2:3']);
    unmount();

    // Best of comes with each match: its tournament may differ from the others
    api.fetchLiveMatches.mockResolvedValue([{ ...liveMatch, best_of_sets: 3, sets_to_win: 2 }]);
    render(<TableScorer tournaments={tournaments} />);
    await openMatch(user);
    expect(labels()).toEqual(['2:0', '2:1', '0:2', '1:2']);
  });

  it('refreshes the open match on updates from other devices', async () => {
    const events = createLiveEvents();
    const user = userEvent.setup();
    render(
      <LiveEventsContext.Provider value={events}>
        <TableScorer tournaments={tournaments} />
      </LiveEventsContext.Provider>
    );

    await openMatch(user);

    // Another device enters a result for game 2 of the same match
    api.fetchMatch.mockResolvedValue({
      ...match,
      score_b: 1,
      individual_games: [game(101, 1), game(102, 2, { is_completed: true, sets_won_b: 3, winner_team_side: 'B' })],
    });
    const fetchesBefore = api.fetchMatch.mock.calls.length;
    await act(async () => {
      events.emit({ type: 'SCORE_UPDATE', match_id: 42 });
    });

    expect(api.fetchMatch.mock.calls.length).toBe(fetchesBefore + 1);
    expect(await screen.findByText('0 : 1')).toBeInTheDocument();
    // The selected game stays where the user was
    expect(screen.getByText('Ergebnis eintragen (A1 vs. B1)')).toBeInTheDocument();

    // Events for other matches don't refetch this one
    await act(async () => {
      events.emit({ type: 'SCORE_UPDATE', match_id: 99 });
    });
    expect(api.fetchMatch.mock.calls.length).toBe(fetchesBefore + 1);
  });

  it('lists the matches of every running tournament, labelled, and opens one by click', async () => {
    api.fetchLiveMatches.mockResolvedValue([
      { ...liveMatch, score_a: 2, score_b: 1, tournament_name: 'Hobby' },
      { ...liveMatch, match_id: 43, team_a_name: 'Gamma', team_b_name: 'Delta', is_completed: true,
        score_a: 4, score_b: 0, active_game_desc: '', tournament_name: 'Hobby' },
      { ...liveMatch, match_id: 50, tournament_id: 2, tournament_name: 'Jugend',
        team_a_name: 'Epsilon', team_b_name: 'Zeta', active_game_desc: 'Einzel 3: E1 vs Z1' },
    ]);
    const user = userEvent.setup();
    render(<TableScorer tournaments={[...tournaments, { id: 2, name: 'Jugend', is_active: true }]} />);

    expect(await screen.findByText('2 offen')).toBeInTheDocument();
    expect(screen.getByText('Einzel 1: A1 vs B2')).toBeInTheDocument();
    const tiles = screen.getAllByTestId('match-tile');
    expect(tiles[0]).toHaveTextContent('Team Alpha2Team Beta1');
    expect(tiles.map((t) => [t.dataset.tournament, t.dataset.active])).toEqual([
      ['Hobby', 'true'], ['Hobby', 'false'], ['Jugend', 'true'],
    ]);
    // Paarung n counts within each tournament's round
    expect(within(tiles[1]).getByText('Paarung 2')).toBeInTheDocument();
    expect(within(tiles[2]).getByText('Paarung 1')).toBeInTheDocument();
    expect(within(tiles[2]).getByText('Jugend')).toBeInTheDocument();
    expect(within(tiles[1]).getByText(/zum Korrigieren/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Epsilon/ }));
    expect(await screen.findByText(/Ergebnis eintragen/)).toBeInTheDocument();
    expect(api.fetchMatch).toHaveBeenCalledWith(50);
    expect(screen.getByText('Jugend')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Begegnungsauswahl/ }));
    expect(screen.getByText('2 offen')).toBeInTheDocument();
  });

  it('keeps the newest list when an older load answers late', async () => {
    const events = createLiveEvents();
    let answerOld;
    api.fetchLiveMatches
      .mockResolvedValueOnce([liveMatch])
      .mockImplementationOnce(() => new Promise((resolve) => { answerOld = resolve; }))
      .mockResolvedValueOnce([liveMatch]);
    render(
      <LiveEventsContext.Provider value={events}>
        <TableScorer tournaments={tournaments} />
      </LiveEventsContext.Provider>
    );
    expect(await screen.findByRole('button', { name: /Team Alpha/ })).toBeInTheDocument();

    // Two updates in a row: the first load answers last, with what was true before
    await act(async () => {
      events.emit({ type: 'SCORE_UPDATE', match_id: 7 });
      events.emit({ type: 'SCORE_UPDATE', match_id: 8 });
    });
    await act(async () => answerOld([]));
    expect(screen.getByRole('button', { name: /Team Alpha/ })).toBeInTheDocument();
  });

  it('says when no round is running', async () => {
    api.fetchLiveMatches.mockResolvedValue([]);
    render(<TableScorer tournaments={[]} />);
    expect(await screen.findByText('Aktuell läuft keine Runde.')).toBeInTheDocument();
  });

  it('logs load errors', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    api.fetchLiveMatches.mockRejectedValue(new Error('down'));
    render(<TableScorer tournaments={tournaments} />);
    await vi.waitFor(() => expect(spy).toHaveBeenCalled());
    spy.mockRestore();
  });

  it('opens a match straight into result entry with the registered order and goes back', async () => {
    const user = userEvent.setup();
    render(<TableScorer tournaments={tournaments} />);

    await openMatch(user);
    expect(screen.queryByText('Aufstellung festlegen')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Begegnungsauswahl/ }));
    expect(screen.getByText('Ergebniseingabe')).toBeInTheDocument();
  });

  describe('result entry', () => {
    const played = {
      ...match,
      score_a: 1,
      individual_games: [
        game(101, 1, { is_completed: true, winner_team_side: 'A', sets_won_a: 3, sets_won_b: 1 }),
        game(102, 2),
        game(105, 5, { is_doubles: true }),
      ],
    };

    async function openScorer(user, data = played) {
      api.fetchMatch.mockResolvedValue(data);
      render(<TableScorer tournaments={tournaments} />);
      await openMatch(user);
    }

    it('starts at the first open game and marks the result of finished games', async () => {
      const user = userEvent.setup();
      await openScorer(user);

      expect(screen.getByText('Ergebnis eintragen (A2 vs. B2)')).toBeInTheDocument();
      expect(screen.getByText('5. Doppel')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Ergebnis zurücksetzen' })).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: /1\. Einzel/ }));
      expect(screen.getByText('Spiel beendet! Sieger: A1')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '3:1' })).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByRole('button', { name: '3:0' })).toHaveAttribute('aria-pressed', 'false');
    });

    it('moves on to the next game after saving', async () => {
      const user = userEvent.setup();
      await openScorer(user);

      await user.click(screen.getByRole('button', { name: '0:3' }));

      expect(api.submitGameResult).toHaveBeenCalledWith(42, 102, 0, 3);
      expect(await screen.findByText('Ergebnis eintragen (A5 vs. B5)')).toBeInTheDocument();
    });

    it('jumps to the first open game after the last one', async () => {
      const user = userEvent.setup();
      await openScorer(user);
      await user.click(screen.getByRole('button', { name: /5\. Doppel/ }));

      await user.click(screen.getByRole('button', { name: '2:3' }));

      expect(api.submitGameResult).toHaveBeenCalledWith(42, 105, 2, 3);
      expect(await screen.findByText('Ergebnis eintragen (A2 vs. B2)')).toBeInTheDocument();
    });

    it('resets a finished game and stays on it', async () => {
      const user = userEvent.setup();
      await openScorer(user);
      await user.click(screen.getByRole('button', { name: /1\. Einzel/ }));

      await user.click(screen.getByRole('button', { name: 'Ergebnis zurücksetzen' }));

      expect(api.submitGameResult).toHaveBeenCalledWith(42, 101, 0, 0);
      expect(await screen.findByText('Ergebnis eintragen (A1 vs. B1)')).toBeInTheDocument();
    });

    it('alerts when saving fails', async () => {
      api.submitGameResult.mockRejectedValue(new Error('Ungültiges Ergebnis 3:3.'));
      const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
      const user = userEvent.setup();
      await openScorer(user);

      await user.click(screen.getByRole('button', { name: '3:0' }));
      expect(alert).toHaveBeenCalledWith('Fehler: Ungültiges Ergebnis 3:3.');
    });
  });
});
