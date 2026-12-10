import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AdminDashboard from './AdminDashboard';
import * as api from '../services/api';

vi.mock('../services/api', () => ({
  updateTournament: vi.fn(),
  fetchTeams: vi.fn(),
  createTeam: vi.fn(),
  deleteTeam: vi.fn(),
  uploadTeamsCsv: vi.fn(),
  fetchRounds: vi.fn(),
  generateNextSwissRound: vi.fn(),
  startKoRound: vi.fn(),
  completeRound: vi.fn(),
  deleteRound: vi.fn(),
  swapPairings: vi.fn(),
  getAdminPin: vi.fn(),
  setAdminPin: vi.fn(),
  resetTournament: vi.fn(),
  deleteTournament: vi.fn(),
}));

const tournament = {
  id: 1, name: 'Sommerturnier', swiss_rounds_count: 5, best_of_sets: 5, ko_enabled: false, is_active: true,
};

const teams = (count) => Array.from({ length: count }, (_, i) => ({
  id: i + 1, name: `Team ${i + 1}`, player1_name: `S${i + 1}A`, player2_name: `S${i + 1}B`,
}));

const match = (id, a, b, extra = {}) => ({
  id, team_a: { name: a }, team_b: b ? { name: b } : null, team_b_id: b ? id + 100 : null, is_bye: !b,
  team_a_p1_name: `${a}1`, team_a_p2_name: `${a}2`, team_b_p1_name: null, team_b_p2_name: null,
  score_a: 0, score_b: 0, is_completed: false,
  individual_games: [{ is_completed: true }, { is_completed: false }],
  ...extra,
});

const activeRound = {
  id: 10, round_number: 2, round_type: 'swiss', is_active: true, is_completed: false,
  team_matches: [
    match(1, 'Asse', 'Blocker'),
    match(2, 'Topspin', 'Konter', { individual_games: [{ is_completed: false }, { is_completed: false }] }),
    match(3, 'Freilos-Team', null, { is_completed: true, score_a: 4 }),
  ],
};

const finishedRound = {
  id: 9, round_number: 1, round_type: 'swiss', is_active: false, is_completed: true,
  team_matches: [match(4, 'Asse', 'Konter', { score_a: 3, score_b: 1, is_completed: true })],
};

function setup({ teamList = teams(4), rounds = [], pin = '4711', props = {} } = {}) {
  api.fetchTeams.mockResolvedValue(teamList);
  api.fetchRounds.mockResolvedValue(rounds);
  api.getAdminPin.mockReturnValue(pin);
  const onTournamentChange = vi.fn();
  const user = userEvent.setup();
  render(<AdminDashboard tournament={tournament} onTournamentChange={onTournamentChange} {...props} />);
  return { user, onTournamentChange };
}

describe('AdminDashboard', () => {
  let confirm;
  let alert;

  beforeEach(() => {
    vi.resetAllMocks();
    confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
    for (const fn of ['updateTournament', 'createTeam', 'deleteTeam', 'generateNextSwissRound',
      'startKoRound', 'completeRound', 'deleteRound', 'swapPairings', 'resetTournament', 'deleteTournament']) {
      api[fn].mockResolvedValue({});
    }
  });

  describe('rounds', () => {
    it('draws the next Swiss round when none is active', async () => {
      const { user, onTournamentChange } = setup();

      expect(await screen.findByText('Keine aktive Runde')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /Nächste Runde auslosen/ }));

      expect(api.generateNextSwissRound).toHaveBeenCalledWith(1);
      expect(onTournamentChange).toHaveBeenCalled();
    });

    it('needs at least two teams to draw a round', async () => {
      setup({ teamList: teams(1) });
      expect(await screen.findByRole('button', { name: /Nächste Runde auslosen/ })).toBeDisabled();
    });

    it('alerts when drawing fails', async () => {
      api.generateNextSwissRound.mockRejectedValue(new Error('Runde 1 ist noch aktiv'));
      const { user } = setup();

      await user.click(await screen.findByRole('button', { name: /Nächste Runde auslosen/ }));
      expect(alert).toHaveBeenCalledWith('Fehler: Runde 1 ist noch aktiv');
    });

    it('shows the active round with its pairings and completes it', async () => {
      const { user, onTournamentChange } = setup({ rounds: [finishedRound, activeRound] });

      expect(await screen.findByText('Runde 2 (Schweizer System) läuft')).toBeInTheDocument();
      expect(screen.getByText('Freilos')).toBeInTheDocument();
      expect(screen.queryByText(/Tisch/)).not.toBeInTheDocument();
      expect(screen.getByText('Spiel läuft …')).toBeInTheDocument();
      expect(screen.getByText('Noch nicht begonnen')).toBeInTheDocument();
      expect(screen.getByText('Match beendet')).toBeInTheDocument();
      expect(screen.getAllByText('1 / 2 Einzel gespielt')).toHaveLength(2);
      expect(screen.getByText('0 / 2 Einzel gespielt')).toBeInTheDocument();

      // History lists every round with its status
      expect(screen.getByText('Abgeschlossen')).toBeInTheDocument();
      expect(screen.getByText('Aktiv')).toBeInTheDocument();
      expect(screen.getByText('3 : 1')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: /Runde 2 abschließen/ }));
      expect(confirm).toHaveBeenCalledWith('Runde wirklich abschließen?');
      expect(api.completeRound).toHaveBeenCalledWith(10);
      expect(onTournamentChange).toHaveBeenCalled();
    });

    it('does not complete the round when the admin cancels', async () => {
      confirm.mockReturnValue(false);
      const { user } = setup({ rounds: [activeRound] });

      await user.click(await screen.findByRole('button', { name: /Runde 2 abschließen/ }));
      expect(api.completeRound).not.toHaveBeenCalled();
    });

    it('reports a failing round completion', async () => {
      api.completeRound.mockRejectedValue(new Error('Es sind noch 2 Spiele nicht abgeschlossen.'));
      const { user } = setup({ rounds: [activeRound] });

      await user.click(await screen.findByRole('button', { name: /Runde 2 abschließen/ }));
      expect(alert).toHaveBeenCalledWith('Fehler: Es sind noch 2 Spiele nicht abgeschlossen.');
    });

    it('deletes only the latest round after a warning', async () => {
      const { user, onTournamentChange } = setup({ rounds: [finishedRound, activeRound] });

      await user.click(await screen.findByRole('button', { name: 'Runde 2 löschen' }));
      expect(screen.queryByRole('button', { name: 'Runde 1 löschen' })).not.toBeInTheDocument();
      expect(confirm).toHaveBeenCalledWith(expect.stringContaining('Alle Paarungen und Ergebnisse dieser Runde'));
      expect(api.deleteRound).toHaveBeenCalledWith(10);
      expect(onTournamentChange).toHaveBeenCalled();
    });

    it('keeps the round when the admin cancels the deletion', async () => {
      confirm.mockReturnValue(false);
      const { user } = setup({ rounds: [finishedRound] });

      await user.click(await screen.findByRole('button', { name: 'Runde 1 löschen' }));
      expect(api.deleteRound).not.toHaveBeenCalled();
    });

    it('reports a failing deletion', async () => {
      api.deleteRound.mockRejectedValue(new Error('Nur die letzte Runde (Runde 2) kann gelöscht werden.'));
      const { user } = setup({ rounds: [finishedRound] });

      await user.click(await screen.findByRole('button', { name: 'Runde 1 löschen' }));
      expect(alert).toHaveBeenCalledWith('Fehler: Nur die letzte Runde (Runde 2) kann gelöscht werden.');
    });

    it('swaps two pairings', async () => {
      const { user } = setup({ rounds: [activeRound] });
      const [first, second] = await screen.findAllByRole('combobox');

      await user.click(screen.getByRole('button', { name: 'Tauschen' }));
      expect(alert).toHaveBeenCalledWith('Bitte zwei unterschiedliche Begegnungen auswählen.');

      await user.selectOptions(first, '1');
      await user.selectOptions(second, '1');
      await user.click(screen.getByRole('button', { name: 'Tauschen' }));
      expect(api.swapPairings).not.toHaveBeenCalled();

      await user.selectOptions(second, '2');
      await user.click(screen.getByRole('button', { name: 'Tauschen' }));
      expect(api.swapPairings).toHaveBeenCalledWith(10, 1, 2);
      expect(alert).toHaveBeenLastCalledWith('Paarungen getauscht!');
      expect(first).toHaveValue('');
    });

    it('reports a failing swap', async () => {
      api.swapPairings.mockRejectedValue(new Error('Begegnung bereits begonnen'));
      const { user } = setup({ rounds: [activeRound] });
      const [first, second] = await screen.findAllByRole('combobox');

      await user.selectOptions(first, '1');
      await user.selectOptions(second, '2');
      await user.click(screen.getByRole('button', { name: 'Tauschen' }));
      expect(alert).toHaveBeenCalledWith('Fehler beim Tauschen: Begegnung bereits begonnen');
    });

    it('starts the KO phase after the Swiss rounds', async () => {
      const { user, onTournamentChange } = setup({ teamList: teams(8), rounds: [finishedRound] });

      await user.click(await screen.findByRole('button', { name: /Top 8 KO starten/ }));
      expect(confirm).toHaveBeenCalledWith('KO-Runde mit den besten 8 Teams starten?');
      expect(api.startKoRound).toHaveBeenCalledWith(1, 8);
      expect(onTournamentChange).toHaveBeenCalled();

      api.startKoRound.mockRejectedValue(new Error('Nicht genügend Teams'));
      await user.click(screen.getByRole('button', { name: /Top 4 KO starten/ }));
      expect(api.startKoRound).toHaveBeenLastCalledWith(1, 4);
      expect(alert).toHaveBeenCalledWith('Fehler: Nicht genügend Teams');

      confirm.mockReturnValue(false);
      await user.click(screen.getByRole('button', { name: /Top 4 KO starten/ }));
      expect(api.startKoRound).toHaveBeenCalledTimes(2);
    });

    it('offers only Top 4 with fewer than 8 teams', async () => {
      setup({ rounds: [finishedRound] });
      expect(await screen.findByRole('button', { name: /Top 4 KO starten/ })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Top 8 KO starten/ })).not.toBeInTheDocument();
    });

    it('hides the KO start when KO is already enabled', async () => {
      setup({ rounds: [finishedRound], props: { tournament: { ...tournament, ko_enabled: true } } });
      await screen.findByText('Keine aktive Runde');
      expect(screen.queryByRole('button', { name: /KO starten/ })).not.toBeInTheDocument();
    });

    it('names the KO stage of an active KO round', async () => {
      setup({ rounds: [{ ...activeRound, round_type: 'ko', ko_stage: 'Halbfinale' }] });
      expect(await screen.findByText('Runde 2 (Halbfinale) läuft')).toBeInTheDocument();
    });
  });

  describe('teams', () => {
    it('lists, adds and removes teams', async () => {
      const { user } = setup();
      await user.click(await screen.findByRole('button', { name: 'Teams (4)' }));

      expect(screen.getByText('Team 3')).toBeInTheDocument();

      await user.type(screen.getByPlaceholderText('z. B. Die Schmetterbälle'), 'Neu');
      const [p1, p2] = screen.getAllByPlaceholderText('Vor- und Nachname');
      await user.type(p1, 'Anna');
      await user.type(p2, 'Ben');
      await user.click(screen.getByRole('button', { name: 'Team hinzufügen' }));

      expect(api.createTeam).toHaveBeenCalledWith(1, { name: 'Neu', player1_name: 'Anna', player2_name: 'Ben' });
      expect(screen.getByPlaceholderText('z. B. Die Schmetterbälle')).toHaveValue('');

      const row = screen.getByText('Team 2').closest('tr');
      await user.click(within(row).getByRole('button'));
      expect(api.deleteTeam).toHaveBeenCalledWith(1, 2);

      confirm.mockReturnValue(false);
      await user.click(within(row).getByRole('button'));
      expect(api.deleteTeam).toHaveBeenCalledTimes(1);
    });

    it('reports errors when adding or deleting teams fails', async () => {
      api.createTeam.mockRejectedValue(new Error('Doppelt'));
      api.deleteTeam.mockRejectedValue(new Error('Nicht gefunden'));
      const { user } = setup();
      await user.click(await screen.findByRole('button', { name: 'Teams (4)' }));

      await user.type(screen.getByPlaceholderText('z. B. Die Schmetterbälle'), 'Neu');
      const [p1, p2] = screen.getAllByPlaceholderText('Vor- und Nachname');
      await user.type(p1, 'Anna');
      await user.type(p2, 'Ben');
      await user.click(screen.getByRole('button', { name: 'Team hinzufügen' }));
      expect(alert).toHaveBeenCalledWith('Fehler: Doppelt');

      await user.click(within(screen.getByText('Team 1').closest('tr')).getByRole('button'));
      expect(alert).toHaveBeenCalledWith('Fehler: Nicht gefunden');
    });

    it('imports teams from a CSV file', async () => {
      api.uploadTeamsCsv.mockResolvedValue({ message: '2 Teams erfolgreich importiert' });
      const { user } = setup();
      await user.click(await screen.findByRole('button', { name: 'Teams (4)' }));

      const input = document.querySelector('input[type="file"]');
      const file = new File(['A;B;C'], 'teams.csv', { type: 'text/csv' });
      await user.upload(input, file);

      expect(api.uploadTeamsCsv).toHaveBeenCalledWith(1, file);
      expect(alert).toHaveBeenCalledWith('2 Teams erfolgreich importiert');

      api.uploadTeamsCsv.mockResolvedValue({
        message: '1 Spieler erfolgreich importiert', warnings: ['Tim: Geburtsdatum „x“ nicht lesbar'],
      });
      await user.upload(input, file);
      expect(alert).toHaveBeenCalledWith(
        '1 Spieler erfolgreich importiert\n\nOhne Geburtsdatum/Geschlecht übernommen:\nTim: Geburtsdatum „x“ nicht lesbar');

      api.uploadTeamsCsv.mockRejectedValue(new Error('Kaputt'));
      await user.upload(input, file);
      expect(alert).toHaveBeenCalledWith('Fehler beim Upload: Kaputt');
    });

    it('loads demo teams into an empty tournament', async () => {
      const { user } = setup({ teamList: [] });
      await user.click(await screen.findByRole('button', { name: 'Teams (0)' }));
      expect(screen.getByText('Noch keine Mannschaften angelegt.')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: /8 Demo-Teams automatisch laden/ }));
      expect(api.createTeam).toHaveBeenCalledTimes(8);
      expect(alert).toHaveBeenCalledWith('8 Demo-Teams wurden erfolgreich hinzugefügt!');

      api.createTeam.mockRejectedValue(new Error('Server weg'));
      await user.click(screen.getByRole('button', { name: /8 Demo-Teams automatisch laden/ }));
      expect(alert).toHaveBeenCalledWith('Fehler: Server weg');
    });
  });

  describe('PINs and settings', () => {
    it('warns while the default admin PIN is in use', async () => {
      setup({ pin: 'admin123' });
      expect(await screen.findByText(/Standardwert/)).toBeInTheDocument();
    });

    it('saves the settings; the PIN is not one of them', async () => {
      const { user, onTournamentChange } = setup();
      await user.click(await screen.findByRole('button', { name: 'Einstellungen' }));
      expect(screen.queryByText(/Admin-PIN \(Passcode\)/)).not.toBeInTheDocument();

      const name = screen.getByDisplayValue('Sommerturnier');
      await user.clear(name);
      await user.type(name, 'Herbstturnier');
      await user.clear(screen.getByDisplayValue('5'));
      await user.type(screen.getByRole('spinbutton'), '7');
      await user.selectOptions(screen.getByRole('combobox'), '3');
      await user.click(screen.getByRole('button', { name: /Änderungen speichern/ }));

      expect(api.updateTournament).toHaveBeenCalledWith(1, {
        name: 'Herbstturnier', swiss_rounds_count: 7, best_of_sets: 3,
      });
      expect(api.setAdminPin).not.toHaveBeenCalled();
      expect(onTournamentChange).toHaveBeenCalled();
      expect(alert).toHaveBeenCalledWith('Einstellungen gespeichert!');
    });

    it('reports a failed save', async () => {
      api.updateTournament.mockRejectedValue(new Error('Turnier nicht gefunden'));
      const { user } = setup();
      await user.click(await screen.findByRole('button', { name: 'Einstellungen' }));

      await user.click(screen.getByRole('button', { name: /Änderungen speichern/ }));
      expect(alert).toHaveBeenCalledWith('Fehler: Turnier nicht gefunden');
    });

    it('closes a running tournament', async () => {
      const { user, onTournamentChange } = setup();
      await user.click(await screen.findByRole('button', { name: 'Einstellungen' }));
      expect(screen.queryByRole('button', { name: /Turnier löschen/ })).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: /Turnier abschließen/ }));
      expect(api.updateTournament).toHaveBeenCalledWith(1, { is_active: false });
      expect(onTournamentChange).toHaveBeenCalled();

      api.updateTournament.mockRejectedValue(new Error('Falsche Admin-PIN.'));
      await user.click(screen.getByRole('button', { name: /Turnier abschließen/ }));
      expect(alert).toHaveBeenCalledWith('Fehler: Falsche Admin-PIN.');
    });

    it('reopens or deletes an abgeschlossenes tournament', async () => {
      const prompt = vi.spyOn(window, 'prompt').mockReturnValue('nein');
      const { user, onTournamentChange } = setup({ props: { tournament: { ...tournament, is_active: false } } });
      expect(await screen.findByText('(abgeschlossen)')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Einstellungen' }));

      await user.click(screen.getByRole('button', { name: /Wieder öffnen/ }));
      expect(api.updateTournament).toHaveBeenCalledWith(1, { is_active: true });

      await user.click(screen.getByRole('button', { name: /Turnier löschen/ }));
      expect(prompt).toHaveBeenCalledWith(expect.stringContaining('Sommerturnier'));
      expect(api.deleteTournament).not.toHaveBeenCalled();

      prompt.mockReturnValue(' löschen ');
      await user.click(screen.getByRole('button', { name: /Turnier löschen/ }));
      expect(api.deleteTournament).toHaveBeenCalledWith(1);
      expect(onTournamentChange).toHaveBeenCalled();

      api.deleteTournament.mockRejectedValue(new Error('Nur abgeschlossene Turniere können gelöscht werden.'));
      await user.click(screen.getByRole('button', { name: /Turnier löschen/ }));
      expect(alert).toHaveBeenCalledWith('Fehler: Nur abgeschlossene Turniere können gelöscht werden.');
    });

    it('resets the tournament only after typing RESET', async () => {
      const prompt = vi.spyOn(window, 'prompt').mockReturnValue('nein');
      const { user, onTournamentChange } = setup();
      await user.click(await screen.findByRole('button', { name: 'Einstellungen' }));
      const button = screen.getByRole('button', { name: /Turnier zurücksetzen/ });

      await user.click(button);
      expect(prompt).toHaveBeenCalledWith(expect.stringContaining('endgültig gelöscht'));
      expect(api.resetTournament).not.toHaveBeenCalled();

      prompt.mockReturnValue(' reset ');
      await user.click(button);
      expect(api.resetTournament).toHaveBeenCalledWith(1);
      expect(onTournamentChange).toHaveBeenCalled();
      expect(alert).toHaveBeenCalledWith('Turnier zurückgesetzt.');
    });

    it('reports a failed reset', async () => {
      vi.spyOn(window, 'prompt').mockReturnValue('RESET');
      api.resetTournament.mockRejectedValue(new Error('Falsche Admin-PIN.'));
      const { user } = setup();
      await user.click(await screen.findByRole('button', { name: 'Einstellungen' }));

      await user.click(screen.getByRole('button', { name: /Turnier zurücksetzen/ }));
      expect(alert).toHaveBeenCalledWith('Fehler: Falsche Admin-PIN.');
    });

    it('locks the admin area', async () => {
      const { user } = setup();
      await user.click(await screen.findByRole('button', { name: /Sperren/ }));
      expect(api.setAdminPin).toHaveBeenCalledWith(null);
    });
  });

  it('survives failing loads', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    api.fetchTeams.mockRejectedValue(new Error('offline'));
    api.fetchRounds.mockResolvedValue([]);
    api.getAdminPin.mockReturnValue(null);
    render(<AdminDashboard tournament={tournament} />);

    expect(await screen.findByText('Keine aktive Runde')).toBeInTheDocument();
  });

  describe('Einzelturnier', () => {
    const players = [{ id: 1, name: 'Anna', player1_name: 'Anna', player2_name: '' }];
    const singlesSetup = (opts = {}) => setup({
      teamList: players, ...opts, props: { tournament: { ...tournament, is_singles: true, best_of_sets: 3 } },
    });

    it('adds players by name only', async () => {
      const { user } = singlesSetup();
      expect(await screen.findByText(/Einzel · 2 Gewinnsätze/)).toBeInTheDocument();
      await user.click(await screen.findByRole('button', { name: 'Spieler (1)' }));

      expect(screen.getByText('Neuen Spieler anlegen')).toBeInTheDocument();
      expect(screen.queryByText('Spieler 1 Name')).not.toBeInTheDocument();
      expect(screen.getByText(/ein Name pro Zeile/)).toBeInTheDocument();
      expect(screen.getByRole('columnheader', { name: 'Spieler' })).toBeInTheDocument();

      await user.type(screen.getByPlaceholderText('Vor- und Nachname'), 'Ben');
      await user.click(screen.getByRole('button', { name: 'Spieler hinzufügen' }));
      expect(api.createTeam).toHaveBeenCalledWith(1, {
        name: 'Ben', player1_name: '', player2_name: '', birth_date: null, gender: null,
      });
    });

    it('takes Geburtsdatum and Geschlecht for a late registration and shows them', async () => {
      const { user } = singlesSetup({
        teamList: [{ id: 1, name: 'Lena Maier', player1_name: 'Lena Maier', player2_name: '', birth_date: '2016-03-24', gender: 'w' }],
      });
      await user.click(await screen.findByRole('button', { name: 'Spieler (1)' }));
      expect(screen.getByText('24.03.2016')).toBeInTheDocument();
      expect(screen.getByRole('cell', { name: 'weiblich' })).toBeInTheDocument();

      await user.type(screen.getByPlaceholderText('Vor- und Nachname'), 'Tim Roth');
      await user.type(screen.getByLabelText('Geburtsdatum (optional)'), '2015-11-02');
      await user.selectOptions(screen.getByLabelText('Geschlecht (optional)'), 'm');
      await user.click(screen.getByRole('button', { name: 'Spieler hinzufügen' }));
      expect(api.createTeam).toHaveBeenCalledWith(1, {
        name: 'Tim Roth', player1_name: '', player2_name: '', birth_date: '2015-11-02', gender: 'm',
      });
    });

    it('saves the Altersklassen in the settings', async () => {
      const { user } = singlesSetup();
      await user.click(await screen.findByRole('button', { name: 'Einstellungen' }));
      await user.type(screen.getByLabelText(/Altersklassen/), 'AK I: 2014-2015');
      await user.click(screen.getByRole('button', { name: /Änderungen speichern/ }));
      expect(api.updateTournament).toHaveBeenCalledWith(1, expect.objectContaining({ age_classes: 'AK I: 2014-2015' }));
    });

    it('loads demo players and shows the fixed Spielform in the settings', async () => {
      const { user } = singlesSetup({ teamList: [] });
      await user.click(await screen.findByRole('button', { name: 'Spieler (0)' }));
      expect(screen.getByText('Noch keine Spieler angelegt.')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /8 Demo-Spieler automatisch laden/ }));
      expect(api.createTeam).toHaveBeenCalledWith(1, { name: 'Lukas Weber' });
      expect(alert).toHaveBeenCalledWith('8 Demo-Spieler wurden erfolgreich hinzugefügt!');

      await user.click(screen.getByRole('button', { name: 'Einstellungen' }));
      expect(screen.getByText('Satzmodus pro Spiel')).toBeInTheDocument();
      expect(screen.getByText('Einzelturnier (1 Spiel pro Begegnung)')).toBeInTheDocument();
    });

    it('shows pairings without player lines or singles counter', async () => {
      const singlesMatch = match(1, 'Anna', 'Ben', { team_a_p2_name: '', individual_games: [{ is_completed: false }] });
      singlesSetup({ rounds: [{ ...activeRound, team_matches: [singlesMatch] }] });
      expect(await screen.findByTestId('active-round')).toBeInTheDocument();
      expect(screen.queryByText(/Einzel gespielt/)).not.toBeInTheDocument();
      expect(within(screen.getByTestId('active-round')).queryByText(/Anna1 &/)).not.toBeInTheDocument();
    });
  });
});
