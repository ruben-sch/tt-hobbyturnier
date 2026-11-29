import React, { useState } from 'react';
import { createTournament } from '../services/api';
import { Plus, RefreshCw, ChevronRight } from 'lucide-react';
import { formatLabel } from '../lib/tournamentFormat';

// Start page, also where the monitor QR code leads: players pick their class
// (running tournament) and open its live scores or standings. Abgeschlossene
// tournaments stay below as history. The Turnierleitung creates new ones here.
export default function TournamentOverview({ tournaments, isAdmin, onOpen }) {
  const [newName, setNewName] = useState('');
  const [newSingles, setNewSingles] = useState(false); // Einzelturnier instead of 2er-Teams; fixed once created
  const [newBestOf, setNewBestOf] = useState(5);
  const [creating, setCreating] = useState(false);

  if (!tournaments) {
    return (
      <div className="flex items-center justify-center min-h-[40vh] gap-3 text-muted">
        <RefreshCw className="w-5 h-5 animate-spin" />
        <span>Lade Turniere …</span>
      </div>
    );
  }

  const running = tournaments.filter((t) => t.is_active);
  const closed = tournaments.filter((t) => !t.is_active);

  const handleCreate = async (e) => {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;
    try {
      setCreating(true);
      const created = await createTournament({ name, is_singles: newSingles, best_of_sets: newBestOf });
      setNewName('');
      setNewSingles(false);
      setNewBestOf(5);
      onOpen(created.id, 'admin');
    } catch (err) {
      alert("Fehler: " + err.message);
    } finally {
      setCreating(false);
    }
  };

  const roundInfo = (t) => (t.current_round_number > 0 ? `Runde ${t.current_round_number}` : 'Noch keine Runde');

  return (
    <div className="page max-w-4xl">
      <h2 className="page-title">Turniere</h2>
      <p className="page-lead">Wähle deine Klasse, um die Live-Spielstände oder die Tabelle zu sehen.</p>

      <h3 className="section-title mt-8 mb-3">Laufende Turniere</h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {running.map((t) => (
          <div
            key={t.id}
            data-testid="tournament-card"
            className="card p-5"
          >
            <div className="flex items-center gap-2 text-label font-medium text-win">
              <span className="w-2 h-2 rounded-full bg-win" aria-hidden="true" />
              <span>{roundInfo(t)}</span>
            </div>
            <div className="mt-2 font-display text-3xl font-bold tracking-tight leading-tight text-ink truncate">{t.name}</div>
            <div className="mt-0.5 text-sm text-muted">{formatLabel(t)}</div>
            <div className="mt-5 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onOpen(t.id, 'monitor')}
                className="btn btn-primary px-3"
              >
                Live-Spielstände
              </button>
              <button
                type="button"
                onClick={() => onOpen(t.id, 'standings')}
                className="btn btn-secondary px-3"
              >
                Tabelle
              </button>
            </div>
          </div>
        ))}
        {running.length === 0 && (
          <div className="col-span-full border border-dashed border-line rounded-xl p-8 text-center text-muted">
            Aktuell läuft kein Turnier.
          </div>
        )}
      </div>

      {isAdmin && (
        <form onSubmit={handleCreate} className="card p-5 sm:p-6 mt-8">
          <label htmlFor="new-tournament" className="section-title block">
            Neues Turnier (z. B. eine weitere Klasse)
          </label>
          <p className="mt-1 text-sm text-muted">
            Läuft neben den anderen; Teams bzw. Spieler danach unter „Turnierleitung“. Die Spielform lässt sich
            später nicht mehr ändern, die Gewinnsätze schon.
          </p>
          <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="label block">
              Spielform
              <select
                value={newSingles ? 'singles' : 'teams'}
                onChange={(e) => setNewSingles(e.target.value === 'singles')}
                className="field mt-1.5"
              >
                <option value="teams">2er-Teams (4 Einzel pro Begegnung)</option>
                <option value="singles">Einzelturnier (1 Spiel pro Begegnung)</option>
              </select>
            </label>
            <label className="label block">
              Gewinnsätze
              <select
                value={newBestOf}
                onChange={(e) => setNewBestOf(parseInt(e.target.value))}
                className="field mt-1.5"
              >
                <option value={5}>3 Gewinnsätze (Best of 5)</option>
                <option value={3}>2 Gewinnsätze (Best of 3)</option>
              </select>
            </label>
          </div>
          <div className="mt-4 flex flex-col sm:flex-row gap-2">
            <input
              id="new-tournament"
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Turniername"
              className="field flex-1 min-w-0"
            />
            <button
              type="submit"
              disabled={creating || !newName.trim()}
              className="btn btn-primary"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Anlegen</span>
            </button>
          </div>
        </form>
      )}

      {closed.length > 0 && (
        <>
          <h3 className="section-title mt-10 mb-3">Abgeschlossene Turniere</h3>
          <ul className="card divide-y divide-line">
            {closed.map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  onClick={() => onOpen(t.id, 'standings')}
                  className="group w-full flex items-center justify-between gap-3 px-4 min-h-[3.5rem] py-3 text-left hover:bg-raised transition-colors first:rounded-t-xl last:rounded-b-xl"
                >
                  <span className="min-w-0">
                    <span className="block font-medium text-ink truncate">{t.name}</span>
                    <span className="block text-sm text-muted">
                      {t.created_at ? new Date(t.created_at).toLocaleDateString('de-DE') : ''} · {roundInfo(t)}
                    </span>
                  </span>
                  <span className="shrink-0 flex items-center gap-1 text-sm font-medium text-muted group-hover:text-ink">
                    Ansehen
                    <ChevronRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
