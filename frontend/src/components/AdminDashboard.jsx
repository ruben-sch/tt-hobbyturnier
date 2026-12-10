import React, { useState, useEffect, useCallback } from 'react';
import { 
  updateTournament, 
  fetchTeams, 
  createTeam, 
  deleteTeam, 
  uploadTeamsCsv, 
  fetchRounds, 
  generateNextSwissRound, 
  startKoRound, 
  completeRound,
  deleteRound,
  swapPairings,
  getAdminPin,
  setAdminPin,
  resetTournament,
  deleteTournament
} from '../services/api';
import { useLiveEvent, MATCH_EVENTS, TEAM_EVENTS } from '../hooks/useLiveEvents';
import { isSingles, participants, pairNames, formatLabel } from '../lib/tournamentFormat';
import { Trash2, Upload, Lock, ArrowLeftRight, Check } from 'lucide-react';
import { useLatestLoad } from '../hooks/useLatestLoad';

const GENDER_LABELS = { w: 'weiblich', m: 'männlich', d: 'divers' };

// "2016-03-24" → "24.03.2016"
const germanDate = (iso) => (iso ? iso.split('-').reverse().join('.') : '');

export default function AdminDashboard({ tournament, onTournamentChange }) {
  const [activeTab, setActiveTab] = useState('rounds'); // 'rounds', 'teams', 'settings'
  const [teams, setTeams] = useState([]);
  const [rounds, setRounds] = useState([]);
  const [loading, setLoading] = useState(false);
  // Einzelturnier: each entry of `teams` is one player, named after them
  const singles = isSingles(tournament);
  const unit = participants(tournament);

  // New Team form
  const [newTeam, setNewTeam] = useState({ name: '', player1_name: '', player2_name: '', birth_date: '', gender: '' });

  // Settings form
  const [settingsForm, setSettingsForm] = useState({
    name: '',
    swiss_rounds_count: 5,
    best_of_sets: 5,
    age_classes: '',
  });

  // Swap pairings state
  const [swapMatch1, setSwapMatch1] = useState('');
  const [swapMatch2, setSwapMatch2] = useState('');

  const beginLoad = useLatestLoad();
  const loadAll = useCallback(async () => {
    const isLatest = beginLoad();
    try {
      const [tList, rList] = await Promise.all([
        fetchTeams(tournament.id),
        fetchRounds(tournament.id),
      ]);
      if (!isLatest()) return;
      setTeams(tList);
      setRounds(rList);
    } catch (e) {
      console.error(e);
    }
  }, [tournament, beginLoad]);

  useEffect(() => {
    if (tournament?.id) {
      setSettingsForm({
        name: tournament.name,
        swiss_rounds_count: tournament.swiss_rounds_count,
        best_of_sets: tournament.best_of_sets,
        age_classes: tournament.age_classes || '',
      });
      loadAll();
    }
  }, [tournament, loadAll]);

  useLiveEvent([...MATCH_EVENTS, ...TEAM_EVENTS], loadAll);

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    try {
      setLoading(true);
      // Altersklassen only exist in an Einzelturnier
      const { age_classes, ...rest } = settingsForm;
      await updateTournament(tournament.id, singles ? { ...rest, age_classes } : rest);
      onTournamentChange && onTournamentChange();
      alert("Einstellungen gespeichert!");
    } catch (e) {
      alert("Fehler: " + e.message);
    } finally {
      setLoading(false);
    }
  };

  // Abgeschlossen: leaves result entry and the monitor rotation, stays viewable and editable.
  const handleSetRunning = async (running) => {
    try {
      setLoading(true);
      await updateTournament(tournament.id, { is_active: running });
      onTournamentChange && onTournamentChange();
    } catch (e) {
      alert("Fehler: " + e.message);
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteTournament = async () => {
    const answer = prompt(
      `Turnier „${tournament.name}“ endgültig löschen, mit allen Teams, Runden und Ergebnissen?\n\n` +
      "Zum Bestätigen LÖSCHEN eingeben:"
    );
    if (answer?.trim().toUpperCase() !== 'LÖSCHEN') return;
    try {
      setLoading(true);
      await deleteTournament(tournament.id);
      onTournamentChange && onTournamentChange();
    } catch (e) {
      alert("Fehler: " + e.message);
    } finally {
      setLoading(false);
    }
  };

  const handleReset = async () => {
    const answer = prompt(
      "Turnier zurücksetzen: Alle Teams, Runden und Ergebnisse werden endgültig gelöscht. " +
      "Die Einstellungen bleiben erhalten.\n\nZum Bestätigen RESET eingeben:"
    );
    if (answer?.trim().toUpperCase() !== 'RESET') return;
    try {
      setLoading(true);
      await resetTournament(tournament.id);
      onTournamentChange && onTournamentChange();
      alert("Turnier zurückgesetzt.");
    } catch (e) {
      alert("Fehler: " + e.message);
    } finally {
      setLoading(false);
    }
  };

  const handleAddTeam = async (e) => {
    e.preventDefault();
    if (!newTeam.name || (!singles && (!newTeam.player1_name || !newTeam.player2_name))) {
      alert("Bitte alle Felder ausfüllen.");
      return;
    }
    try {
      // Geburtsdatum and Geschlecht are optional and only exist in an Einzelturnier
      const { birth_date, gender, ...rest } = newTeam;
      await createTeam(tournament.id, singles ? { ...rest, birth_date: birth_date || null, gender: gender || null } : rest);
      setNewTeam({ name: '', player1_name: '', player2_name: '', birth_date: '', gender: '' });
      loadAll();
    } catch (e) {
      alert("Fehler: " + e.message);
    }
  };

  const handleDeleteTeam = async (teamId) => {
    if (!confirm("Team wirklich entfernen?")) return;
    try {
      await deleteTeam(tournament.id, teamId);
      loadAll();
    } catch (e) {
      alert("Fehler: " + e.message);
    }
  };

  const handleCsvUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      setLoading(true);
      const res = await uploadTeamsCsv(tournament.id, file);
      const warnings = res.warnings?.length ? `\n\nOhne Geburtsdatum/Geschlecht übernommen:\n${res.warnings.join('\n')}` : '';
      alert(res.message + warnings);
      loadAll();
    } catch (e) {
      alert("Fehler beim Upload: " + e.message);
    } finally {
      setLoading(false);
      e.target.value = '';
    }
  };

  const handleLoadSampleTeams = async () => {
    const sampleTeams = [
      { name: "Topspin Titans", player1_name: "Lukas Weber", player2_name: "Maximilian Koch" },
      { name: "Netzroller 05", player1_name: "Stefan Bauer", player2_name: "Florian Richter" },
      { name: "Noppen-Könige", player1_name: "Tim Schneider", player2_name: "Jan Hoffmann" },
      { name: "Kantenball e.V.", player1_name: "Markus Wolf", player2_name: "Felix Wagner" },
      { name: "Tischtennis Freunde", player1_name: "Christian Becker", player2_name: "David Schulz" },
      { name: "Spin Doctors", player1_name: "Alexander Meyer", player2_name: "Tobias Schmidt" },
      { name: "Schmetterbälle", player1_name: "Marcel Braun", player2_name: "Simon Fischer" },
      { name: "Angriffslustig", player1_name: "Jonas Zimmermann", player2_name: "Patrick Klein" }
    ];

    // Einzelturnier: the first player of each demo team plays alone
    const samples = singles ? sampleTeams.map((t) => ({ name: t.player1_name })) : sampleTeams;
    try {
      setLoading(true);
      for (const t of samples) {
        await createTeam(tournament.id, t);
      }
      loadAll();
      alert(`8 Demo-${unit} wurden erfolgreich hinzugefügt!`);
    } catch (e) {
      alert("Fehler: " + e.message);
    } finally {
      setLoading(false);
    }
  };

  const handleGenerateNextRound = async () => {
    try {
      setLoading(true);
      await generateNextSwissRound(tournament.id);
      await loadAll();
      onTournamentChange && onTournamentChange();
    } catch (e) {
      alert("Fehler: " + e.message);
    } finally {
      setLoading(false);
    }
  };

  const handleStartKO = async (teamCount) => {
    if (!confirm(`KO-Runde mit den besten ${teamCount} ${unit} starten?`)) return;
    try {
      setLoading(true);
      await startKoRound(tournament.id, teamCount);
      await loadAll();
      onTournamentChange && onTournamentChange();
    } catch (e) {
      alert("Fehler: " + e.message);
    } finally {
      setLoading(false);
    }
  };

  const handleCompleteRound = async (roundId) => {
    if (!confirm("Runde wirklich abschließen?")) return;
    try {
      setLoading(true);
      await completeRound(roundId);
      await loadAll();
      onTournamentChange && onTournamentChange();
    } catch (e) {
      alert("Fehler: " + e.message);
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteRound = async (round) => {
    if (!confirm(
      `Runde ${round.round_number} löschen?\n\n` +
      "Achtung: Alle Paarungen und Ergebnisse dieser Runde werden endgültig gelöscht. " +
      "Tabelle und Platzierungen werden ohne diese Runde neu berechnet."
    )) return;
    try {
      setLoading(true);
      await deleteRound(round.id);
      await loadAll();
      onTournamentChange && onTournamentChange();
    } catch (e) {
      alert("Fehler: " + e.message);
    } finally {
      setLoading(false);
    }
  };

  const handleSwap = async (roundId) => {
    if (!swapMatch1 || !swapMatch2 || swapMatch1 === swapMatch2) {
      alert("Bitte zwei unterschiedliche Begegnungen auswählen.");
      return;
    }
    try {
      setLoading(true);
      await swapPairings(roundId, parseInt(swapMatch1), parseInt(swapMatch2));
      alert("Paarungen getauscht!");
      setSwapMatch1('');
      setSwapMatch2('');
      loadAll();
    } catch (e) {
      alert("Fehler beim Tauschen: " + e.message);
    } finally {
      setLoading(false);
    }
  };

  const activeRound = rounds.find(r => r.is_active);
  // Only the latest round can be deleted, so later pairings never rest on a deleted one
  const lastRound = rounds.reduce((last, r) => (!last || r.round_number > last.round_number ? r : last), null);

  const tabButton = (id, label) => (
    <button onClick={() => setActiveTab(id)} aria-pressed={activeTab === id} className="seg-item">
      {label}
    </button>
  );
  const matchOption = (m, idx) => (
    <option key={m.id} value={m.id}>
      Paarung {idx + 1}: {m.team_a?.name} vs {m.team_b?.name || 'BYE'}
    </option>
  );
  const stageName = (r) => (r.round_type === 'ko' ? r.ko_stage : 'Schweizer System');

  return (
    <div className="page">

      {/* Title; on a phone the lock button sits beside it and the tabs span the width */}
      <div className="grid grid-cols-[1fr_auto] items-start gap-x-3 gap-y-5 mb-6 lg:flex lg:items-end lg:justify-between">
        <div className="min-w-0">
          <h2 className="page-title">Turnierleitung</h2>
          <p className="page-lead">
            <span className="font-semibold text-ink">{tournament?.name}</span>
            {tournament && !tournament.is_active && <span> (abgeschlossen)</span>}
            {tournament && <span> · {formatLabel(tournament)}</span>}
            {' · '}Runden, Paarungen, {unit} und Einstellungen dieses Turniers.
          </p>
        </div>

        {/* Tab switch */}
        <div className="contents lg:flex lg:items-center lg:gap-2">
          <div className="seg col-span-2 row-start-2 sm:justify-self-start [&>*]:flex-1 [&>*]:px-2 sm:[&>*]:px-3.5">
            {tabButton('rounds', 'Runden & Spiele')}
            {tabButton('teams', `${unit} (${teams.length})`)}
            {tabButton('settings', 'Einstellungen')}
          </div>
          <button
            onClick={() => setAdminPin(null)}
            title="Turnierleitung sperren"
            className="col-start-2 row-start-1 btn btn-secondary px-3.5"
          >
            <Lock className="w-4 h-4" aria-hidden="true" />
            <span className="hidden sm:inline">Sperren</span>
          </button>
        </div>
      </div>

      {getAdminPin() === 'admin123' && (
        <div role="note" className="mb-6 px-4 py-3 rounded-lg border border-draw/40 bg-draw/5 text-sm text-ink">
          Die Admin-PIN ist noch der Standardwert <span className="font-semibold">admin123</span>. Auf einem
          öffentlichen Server bitte <span className="font-semibold">TT_ADMIN_PIN</span> setzen – sonst kann jeder die
          Turnierleitung öffnen.
        </div>
      )}

      {/* ROUNDS TAB */}
      {activeTab === 'rounds' && (
        <div className="space-y-8">

          {/* Action Bar */}
          <div className="card p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="min-w-0">
              <div className={`flex items-center gap-2 text-label font-medium ${activeRound ? 'text-win' : 'text-muted'}`}>
                <span className={`w-2 h-2 rounded-full ${activeRound ? 'bg-win' : 'bg-faint'}`} aria-hidden="true" />
                {activeRound ? 'Ergebnisse werden erfasst' : 'Pause zwischen den Runden'}
              </div>
              <h3 className="mt-1 font-display text-3xl font-bold tracking-tight text-ink">
                {activeRound ? `Runde ${activeRound.round_number} (${stageName(activeRound)}) läuft` : 'Keine aktive Runde'}
              </h3>
              {!activeRound && (
                <p className="text-sm text-muted mt-0.5">Lose die nächste Runde aus, um Spiele zu generieren.</p>
              )}
            </div>

            <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2">
              {!activeRound && (
                <button
                  onClick={handleGenerateNextRound}
                  disabled={loading || teams.length < 2}
                  className="btn btn-primary"
                >
                  Nächste Runde auslosen (Schweizer System)
                </button>
              )}

              {activeRound && (
                <button
                  onClick={() => handleCompleteRound(activeRound.id)}
                  disabled={loading}
                  className="btn btn-primary"
                >
                  <Check className="w-4 h-4" aria-hidden="true" />
                  <span>Runde {activeRound.round_number} abschließen</span>
                </button>
              )}

              {/* Transition to KO buttons */}
              {!activeRound && rounds.length > 0 && !tournament.ko_enabled && (
                <>
                  <button
                    onClick={() => handleStartKO(4)}
                    disabled={loading || teams.length < 4}
                    className="btn btn-secondary"
                  >
                    Top 4 KO starten
                  </button>
                  {teams.length >= 8 && (
                    <button
                      onClick={() => handleStartKO(8)}
                      disabled={loading}
                      className="btn btn-secondary"
                    >
                      Top 8 KO starten
                    </button>
                  )}
                </>
              )}

              {lastRound && (
                <button
                  onClick={() => handleDeleteRound(lastRound)}
                  disabled={loading}
                  className="btn btn-danger"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                  <span>Runde {lastRound.round_number} löschen</span>
                </button>
              )}
            </div>
          </div>

          {/* ACTIVE ROUND PAIRINGS & MANUAL SWAP */}
          {activeRound && (
            <div data-testid="active-round">
              <h4 className="section-title">
                Paarungen von Runde {activeRound.round_number}
              </h4>

              {/* Swap tool */}
              <div className="mt-3 mb-4 card p-4">
                <p className="text-sm text-muted mb-3">
                  Falls vor Spielbeginn Paarungen manuell getauscht werden müssen:
                </p>
                <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr_auto] items-center gap-2">
                  <select
                    aria-label="Erste Paarung"
                    value={swapMatch1}
                    onChange={(e) => setSwapMatch1(e.target.value)}
                    className="field"
                  >
                    <option value="">Spiel 1 wählen...</option>
                    {activeRound.team_matches.map(matchOption)}
                  </select>
                  <ArrowLeftRight className="hidden md:block w-4 h-4 text-muted" aria-hidden="true" />
                  <select
                    aria-label="Zweite Paarung"
                    value={swapMatch2}
                    onChange={(e) => setSwapMatch2(e.target.value)}
                    className="field"
                  >
                    <option value="">Spiel 2 wählen...</option>
                    {activeRound.team_matches.map(matchOption)}
                  </select>
                  <button
                    onClick={() => handleSwap(activeRound.id)}
                    className="btn btn-secondary"
                  >
                    Tauschen
                  </button>
                </div>
              </div>

              {/* Match List */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {activeRound.team_matches.map((m, idx) => {
                  const played = m.individual_games.filter(g => g.is_completed).length;
                  return (
                    <div key={m.id} className="card p-4">
                      <div className="text-label font-medium text-muted">
                        {m.is_bye ? 'Freilos' : `Paarung ${idx + 1}`}
                      </div>

                      <div className="mt-2 grid grid-cols-[1fr_auto_1fr] items-center gap-3">
                        <div className="min-w-0">
                          <div className="font-semibold text-ink truncate">{m.team_a?.name}</div>
                          <div className="text-sm text-muted truncate">{pairNames(m.team_a_p1_name, m.team_a_p2_name)}</div>
                        </div>

                        <div className="score text-3xl leading-none text-ink whitespace-nowrap">
                          {m.score_a} : {m.score_b}
                        </div>

                        <div className="min-w-0 text-right">
                          <div className="font-semibold text-ink truncate">{m.team_b?.name || '–'}</div>
                          <div className="text-sm text-muted truncate">{pairNames(m.team_b_p1_name, m.team_b_p2_name)}</div>
                        </div>
                      </div>

                      <div className="mt-3 pt-3 border-t border-line flex items-center justify-between gap-3 text-sm">
                        <span className={m.is_completed ? 'text-win font-medium flex items-center gap-1' : 'text-muted'}>
                          {m.is_completed && <Check className="w-4 h-4" aria-hidden="true" />}
                          {m.is_completed ? 'Match beendet' : (played > 0 ? 'Spiel läuft …' : 'Noch nicht begonnen')}
                        </span>
                        {!singles && (
                          <span className="flex items-center gap-2 text-muted tabular-nums">
                            <span className="flex gap-0.5" aria-hidden="true">
                              {m.individual_games.map((g) => (
                                <span key={g.id} className={`w-1.5 h-3 rounded-sm ${g.is_completed ? 'bg-ink' : 'bg-line'}`} />
                              ))}
                            </span>
                            {played} / {m.individual_games.length} Einzel gespielt
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* HISTORICAL ROUNDS */}
          <div>
            <h4 className="section-title mb-3">Alle bisherigen Runden</h4>
            <div className="card divide-y divide-line">
              {rounds.map((r) => (
                <details key={r.id} className="group">
                  <summary className="cursor-pointer list-none flex items-center justify-between gap-3 px-4 min-h-[3.25rem] py-3 hover:bg-raised transition-colors">
                    <span className="font-medium text-ink">Runde {r.round_number} ({stageName(r)})</span>
                    <span className={r.is_completed ? 'badge' : 'badge badge-win'}>
                      {r.is_completed ? 'Abgeschlossen' : 'Aktiv'}
                    </span>
                  </summary>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 px-4 pb-4">
                    {r.team_matches.map(m => (
                      <div key={m.id} className="bg-raised px-3 py-2 rounded-lg text-sm grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                        <span className="font-medium text-ink truncate">{m.team_a?.name}</span>
                        <span className="score text-lg text-ink">{m.score_a} : {m.score_b}</span>
                        <span className="font-medium text-ink truncate text-right">{m.team_b?.name || 'BYE'}</span>
                      </div>
                    ))}
                  </div>
                </details>
              ))}
              {rounds.length === 0 && (
                <p className="px-4 py-6 text-center text-muted">Noch keine Runde ausgelost.</p>
              )}
            </div>
          </div>

        </div>
      )}

      {/* TEAMS TAB */}
      {activeTab === 'teams' && (
        <div className="space-y-6">

          {/* Add Team & CSV Import Card */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">

            {/* Manual Form */}
            <div className="lg:col-span-2 card p-5 sm:p-6">
              <h3 className="section-title mb-4">
                {singles ? 'Neuen Spieler anlegen' : 'Neues 2er-Team anlegen'}
              </h3>

              <form onSubmit={handleAddTeam} className="space-y-4">
                <label className="label block">
                  {singles ? 'Name des Spielers' : 'Mannschaftsname'}
                  <input
                    type="text"
                    required
                    placeholder={singles ? 'Vor- und Nachname' : 'z. B. Die Schmetterbälle'}
                    value={newTeam.name}
                    onChange={(e) => setNewTeam({ ...newTeam, name: e.target.value })}
                    className="field mt-1.5"
                  />
                </label>
                {singles && <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <label className="label block">
                    Geburtsdatum (optional)
                    <input
                      type="date"
                      value={newTeam.birth_date}
                      onChange={(e) => setNewTeam({ ...newTeam, birth_date: e.target.value })}
                      className="field mt-1.5"
                    />
                  </label>
                  <label className="label block">
                    Geschlecht (optional)
                    <select
                      value={newTeam.gender}
                      onChange={(e) => setNewTeam({ ...newTeam, gender: e.target.value })}
                      className="field mt-1.5"
                    >
                      <option value="">–</option>
                      <option value="w">weiblich</option>
                      <option value="m">männlich</option>
                      <option value="d">divers</option>
                    </select>
                  </label>
                </div>}
                {!singles && <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <label className="label block">
                    Spieler 1 Name
                    <input
                      type="text"
                      required
                      placeholder="Vor- und Nachname"
                      value={newTeam.player1_name}
                      onChange={(e) => setNewTeam({ ...newTeam, player1_name: e.target.value })}
                      className="field mt-1.5"
                    />
                  </label>
                  <label className="label block">
                    Spieler 2 Name
                    <input
                      type="text"
                      required
                      placeholder="Vor- und Nachname"
                      value={newTeam.player2_name}
                      onChange={(e) => setNewTeam({ ...newTeam, player2_name: e.target.value })}
                      className="field mt-1.5"
                    />
                  </label>
                </div>}

                <div className="flex justify-end pt-1">
                  <button type="submit" className="btn btn-primary w-full sm:w-auto">
                    {singles ? 'Spieler hinzufügen' : 'Team hinzufügen'}
                  </button>
                </div>
              </form>
            </div>

            {/* CSV Import & Demo Helper */}
            <div className="card p-5 sm:p-6 flex flex-col justify-between gap-4">
              <div>
                <h3 className="section-title mb-1">CSV-Import</h3>
                <p className="text-sm text-muted mb-4">
                  {singles
                    ? <>Importiere Spieler via CSV: ein Name pro Zeile, oder das Google Sheet der Anmeldung (Datei › Herunterladen › CSV) mit Spalten wie <span className="font-medium text-ink">Vorname, Nachname, Geburtsdatum, Geschlecht</span>. Bereits angemeldete Namen werden übersprungen.</>
                    : <>Importiere mehrere Teams gleichzeitig via CSV (Format: <span className="font-medium text-ink">Teamname;Spieler1;Spieler2</span>).</>}
                </p>

                <label className="border border-dashed border-line hover:border-ink/40 rounded-lg p-4 flex items-center justify-center gap-2 cursor-pointer transition text-sm font-medium text-ink">
                  <Upload className="w-4 h-4" aria-hidden="true" />
                  <span>CSV-Datei auswählen</span>
                  <input type="file" accept=".csv,.txt" onChange={handleCsvUpload} className="hidden" />
                </label>
              </div>

              {teams.length === 0 && (
                <button
                  onClick={handleLoadSampleTeams}
                  disabled={loading}
                  className="btn btn-secondary w-full"
                >
                  8 Demo-{unit} automatisch laden
                </button>
              )}
            </div>

          </div>

          {/* Teams Table */}
          <div className="card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[0.9375rem]">
                <thead className="text-label text-muted border-b border-line">
                  <tr>
                    <th className="px-4 py-3 font-medium w-12">#</th>
                    <th className="px-4 py-3 font-medium">{singles ? 'Spieler' : 'Mannschaftsname'}</th>
                    {singles && <th className="px-4 py-3 font-medium">Geburtsdatum</th>}
                    {singles && <th className="px-4 py-3 font-medium">Geschlecht</th>}
                    {!singles && <th className="px-4 py-3 font-medium">Spieler 1</th>}
                    {!singles && <th className="px-4 py-3 font-medium">Spieler 2</th>}
                    <th className="px-4 py-3 font-medium text-right">Aktionen</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {teams.map((t, idx) => (
                    <tr key={t.id} className="hover:bg-raised transition-colors">
                      <td className="px-4 py-2 text-muted tabular-nums">{idx + 1}</td>
                      <td className="px-4 py-2 font-semibold text-ink">{t.name}</td>
                      {singles && <td className="px-4 py-2 text-muted tabular-nums">{germanDate(t.birth_date)}</td>}
                      {singles && <td className="px-4 py-2 text-muted">{GENDER_LABELS[t.gender] || ''}</td>}
                      {!singles && <td className="px-4 py-2 text-muted">{t.player1_name}</td>}
                      {!singles && <td className="px-4 py-2 text-muted">{t.player2_name}</td>}
                      <td className="px-4 py-1 text-right">
                        <button
                          onClick={() => handleDeleteTeam(t.id)}
                          aria-label={`${t.name} entfernen`}
                          title="Entfernen"
                          className="inline-flex items-center justify-center w-10 h-10 rounded-lg text-muted hover:text-danger hover:bg-danger/5 transition"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                  {teams.length === 0 && (
                    <tr>
                      <td colSpan={5} className="p-8 text-center text-muted">
                        {singles ? 'Noch keine Spieler angelegt.' : 'Noch keine Mannschaften angelegt.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

        </div>
      )}

      {/* SETTINGS TAB */}
      {activeTab === 'settings' && (
        <div className="max-w-2xl space-y-3">
          <div className="card p-5 sm:p-6">
            <h3 className="section-title mb-4">
              Turnier-Konfiguration
            </h3>

            <form onSubmit={handleSaveSettings} className="space-y-4">
              <label className="label block">
                Turniername
                <input
                  type="text"
                  value={settingsForm.name}
                  onChange={(e) => setSettingsForm({ ...settingsForm, name: e.target.value })}
                  className="field mt-1.5"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="label block">
                  Runden im Schweizer System (variabel)
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={settingsForm.swiss_rounds_count}
                    onChange={(e) => setSettingsForm({ ...settingsForm, swiss_rounds_count: parseInt(e.target.value) })}
                    className="field mt-1.5"
                  />
                </label>
                <label className="label block">
                  Satzmodus pro {singles ? 'Spiel' : 'Einzel'}
                  <select
                    value={settingsForm.best_of_sets}
                    onChange={(e) => setSettingsForm({ ...settingsForm, best_of_sets: parseInt(e.target.value) })}
                    className="field mt-1.5"
                  >
                    <option value={5}>Best of 5 (3 Gewinnsätze)</option>
                    <option value={3}>Best of 3 (2 Gewinnsätze)</option>
                  </select>
                </label>
              </div>

              {singles && (
                <label className="label block">
                  Altersklassen für den Export „Top 4 je Klasse“ (optional)
                  <textarea
                    rows={3}
                    placeholder={'Eine Klasse pro Zeile: Name: Jahrgang von-bis\nz. B. AK I: 2014-2015\nAK II: 2016-2017\nAK III: 2018-'}
                    value={settingsForm.age_classes}
                    onChange={(e) => setSettingsForm({ ...settingsForm, age_classes: e.target.value })}
                    className="field mt-1.5 font-mono text-sm"
                  />
                  <span className="block mt-1 text-sm text-muted font-normal">
                    Alle spielen gemeinsam; die Klassen (je weiblich/männlich) gelten nur für den Export. Leer: nur nach Geschlecht.
                  </span>
                </label>
              )}

              <p className="text-sm text-muted">
                Spielform: <span className="font-medium text-ink">
                  {singles ? 'Einzelturnier (1 Spiel pro Begegnung)' : '2er-Teams (4 Einzel pro Begegnung)'}
                </span>, beim Anlegen festgelegt.
              </p>

              <div className="pt-2 flex justify-end">
                <button type="submit" disabled={loading} className="btn btn-primary w-full sm:w-auto">
                  Änderungen speichern
                </button>
              </div>
            </form>
          </div>

          <div className="card p-5 sm:p-6">
            {tournament.is_active ? (
              <>
                <h4 className="section-title">Turnier abschließen</h4>
                <p className="mt-1 text-sm text-muted mb-4">
                  Nimmt das Turnier aus der Ergebniseingabe und vom Hallen-Monitor. Es bleibt unter „Turniere“
                  ansehbar, bearbeitbar und lässt sich wieder öffnen.
                </p>
                <button
                  type="button"
                  onClick={() => handleSetRunning(false)}
                  disabled={loading}
                  className="btn btn-secondary"
                >
                  Turnier abschließen
                </button>
              </>
            ) : (
              <>
                <h4 className="section-title">Turnier ist abgeschlossen</h4>
                <p className="mt-1 text-sm text-muted mb-4">
                  Wieder geöffnet erscheint es erneut in der Ergebniseingabe und auf dem Hallen-Monitor.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleSetRunning(true)}
                    disabled={loading}
                    className="btn btn-secondary"
                  >
                    Wieder öffnen
                  </button>
                  <button
                    type="button"
                    onClick={handleDeleteTournament}
                    disabled={loading}
                    className="btn btn-danger"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                    <span>Turnier löschen</span>
                  </button>
                </div>
              </>
            )}
          </div>

          <div className="card p-5 sm:p-6 border-danger/30">
            <h4 className="section-title text-danger">Turnier zurücksetzen</h4>
            <p className="mt-1 text-sm text-muted mb-4">
              Löscht alle Teams, Runden und Ergebnisse dieses Turniers endgültig; die anderen Turniere bleiben.
              Vorher am besten das PDF-Archiv unter „Tabelle“ herunterladen.
            </p>
            <button
              type="button"
              onClick={handleReset}
              disabled={loading}
              className="btn btn-danger"
            >
              Turnier zurücksetzen
            </button>
          </div>
        </div>
      )}

    </div>
  );
}
