import React, { useState, useEffect, useCallback } from 'react';
import { fetchStandings, fetchPlacement, fetchCertificates } from '../services/api';
import { useLiveEvent, MATCH_EVENTS, TEAM_EVENTS } from '../hooks/useLiveEvents';
import { Award, Download, FileText, Search, Trophy } from 'lucide-react';
import { isSingles, pairNames } from '../lib/tournamentFormat';
import { useLatestLoad } from '../hooks/useLatestLoad';

export default function StandingsTable({ tournament, onPrintCertificates }) {
  const [standings, setStandings] = useState([]);
  const [placement, setPlacement] = useState([]);
  // Urkunden can be printed once the Endplatzierung is decided (after the Finale round)
  const [placementFinal, setPlacementFinal] = useState(false);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const beginLoad = useLatestLoad();
  const loadStandings = useCallback(async () => {
    const isLatest = beginLoad();
    try {
      // No loading state on refetches, so live updates don't flicker
      const mayBeFinal = tournament.ko_enabled || tournament.is_active === false;
      const [data, places, certificates] = await Promise.all([
        fetchStandings(tournament.id),
        // The Endplatzierung differs from the Swiss table only once the KO phase began
        tournament.ko_enabled ? fetchPlacement(tournament.id) : Promise.resolve([]),
        mayBeFinal ? fetchCertificates(tournament.id) : Promise.resolve({ final: false }),
      ]);
      if (isLatest()) {
        setStandings(data);
        setPlacement(places);
        setPlacementFinal(Boolean(certificates?.final));
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, [tournament, beginLoad]);

  useEffect(() => {
    if (tournament?.id) {
      loadStandings();
    }
  }, [tournament, loadStandings]);

  useLiveEvent([...MATCH_EVENTS, ...TEAM_EVENTS], loadStandings);

  const singles = isSingles(tournament);
  const filtered = standings.filter(s => 
    s.team_name.toLowerCase().includes(search.toLowerCase()) ||
    s.player1.toLowerCase().includes(search.toLowerCase()) ||
    s.player2.toLowerCase().includes(search.toLowerCase())
  );

  const handleExportCsv = () => {
    window.open(`/api/tournaments/${tournament.id}/export/csv`, '_blank');
  };

  const handleExportPlacement = () => {
    window.open(`/api/tournaments/${tournament.id}/export/placement-csv`, '_blank');
  };

  const handleExportClasses = () => {
    window.open(`/api/tournaments/${tournament.id}/export/class-placement-csv`, '_blank');
  };

  const handleExportPdf = () => {
    window.open(`/api/tournaments/${tournament.id}/export/pdf`, '_blank');
  };

  const diff = (n) => (n > 0 ? `+${n}` : n);

  return (
    <div className="page">

      {/* Title & Actions */}
      <div className="flex flex-col lg:flex-row items-start lg:items-end justify-between gap-4 mb-6">
        <div>
          <h2 className="page-title">Tabelle</h2>
          <p className="page-lead">
            Schweizer System · sortiert nach {singles ? 'Siegen' : 'Spielpunkten'}, Buchholz, Feinwertung und Satzdifferenz
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full lg:w-auto">
          {placementFinal && onPrintCertificates && (
            <button onClick={onPrintCertificates} className="btn btn-primary px-4">
              <Award className="w-4 h-4" aria-hidden="true" />
              <span>Urkunden drucken</span>
            </button>
          )}
          {/* Search box */}
          <div className="relative flex-1 sm:w-64">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-faint" aria-hidden="true" />
            <input
              type="text"
              aria-label={singles ? 'Spieler suchen' : 'Team oder Spieler suchen'}
              placeholder={singles ? 'Spieler suchen...' : 'Team oder Spieler suchen...'}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="field pl-9"
            />
          </div>

          <div className={`grid gap-2 ${singles ? 'grid-cols-3' : 'grid-cols-2'}`}>
            {singles && (
              <button
                onClick={handleExportClasses}
                title="Endplatzierung: die besten 4 je Altersklasse und Geschlecht, für die Meldung an den Kreis"
                className="btn btn-secondary px-4"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                <span>Top 4 je Klasse</span>
              </button>
            )}
            <button onClick={handleExportCsv} className="btn btn-secondary px-4">
              <Download className="w-4 h-4" aria-hidden="true" />
              <span>CSV Export</span>
            </button>

            <button
              onClick={handleExportPdf}
              title="Tabelle, KO-Baum und alle Runden mit Einzelergebnissen zur Archivierung"
              className="btn btn-secondary px-4"
            >
              <FileText className="w-4 h-4" aria-hidden="true" />
              <span>PDF-Archiv</span>
            </button>
          </div>
        </div>
      </div>

      {/* Endplatzierung: KO result first, then the Swiss rank */}
      {placement.length > 0 && (
        <section className="card p-4 sm:p-5 mb-6" aria-label="Endplatzierung">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <h3 className="section-title flex items-center gap-2">
              <Trophy className="w-5 h-5" aria-hidden="true" />
              Endplatzierung
            </h3>
            <button onClick={handleExportPlacement} className="btn btn-secondary px-4">
              <Download className="w-4 h-4" aria-hidden="true" />
              <span>Endplatzierung (CSV)</span>
            </button>
          </div>
          <ol className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2">
            {placement.slice(0, 4).map((row) => (
              <li key={row.team_id} className="flex items-baseline gap-3 rounded-lg bg-raised px-3 py-2">
                <span className="score text-xl text-ink w-6 text-right">{row.place}.</span>
                <span className="font-semibold text-ink truncate">{row.team_name}</span>
              </li>
            ))}
          </ol>
          <p className="mt-3 text-sm text-muted">
            Platz 1–4 aus Finale und Spiel um Platz 3, danach die Platzierung der Vorrunde. Die vollständige Liste enthält der CSV-Export.
          </p>
        </section>
      )}

      {/* Standings Table */}
      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[0.9375rem]">
            <thead className="text-label text-muted border-b border-line">
              <tr>
                <th className="px-3 sm:px-4 py-3 text-center font-medium w-14">Platz</th>
                <th className="px-3 sm:px-4 py-3 font-medium">{singles ? 'Spieler' : 'Mannschaft'}</th>
                {!singles && <th className="hidden md:table-cell px-4 py-3 font-medium">Spieler</th>}
                <th className="hidden sm:table-cell px-4 py-3 text-center font-medium">Spiele</th>
                <th className="hidden sm:table-cell px-4 py-3 text-center font-medium whitespace-nowrap">{singles ? 'S - N' : 'S - U - N'}</th>
                <th className="px-3 sm:px-4 py-3 text-center font-medium text-ink">{singles ? 'Siege' : <><span className="sm:hidden">Punkte</span><span className="hidden sm:inline">Spielpunkte</span></>}</th>
                <th className="px-3 sm:px-4 py-3 text-center font-medium"><span className="sm:hidden">BHZ</span><span className="hidden sm:inline">Buchholz</span></th>
                <th className="hidden sm:table-cell px-4 py-3 text-center font-medium">Feinwertung</th>
                <th className="px-3 sm:px-4 py-3 text-center font-medium">Sätze</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {filtered.map((row) => (
                <tr key={row.team_id} className="hover:bg-raised transition-colors">
                  <td className="px-3 sm:px-4 py-3 text-center">
                    <span className={`inline-flex items-center justify-center w-7 h-7 rounded-full text-sm tabular-nums ${
                      row.rank <= 3 ? 'bg-ink text-ground font-semibold' : 'text-muted'
                    }`}>
                      {row.rank}
                    </span>
                  </td>
                  <td className="px-3 sm:px-4 py-3">
                    <div className="font-semibold text-ink">{row.team_name}</div>
                  </td>
                  {!singles && (
                    <td className="hidden md:table-cell px-4 py-3 text-muted">
                      {pairNames(row.player1, row.player2)}
                    </td>
                  )}
                  <td className="hidden sm:table-cell px-4 py-3 text-center tabular-nums text-muted">
                    {row.matches_played}
                  </td>
                  <td className="hidden sm:table-cell px-4 py-3 text-center tabular-nums text-muted whitespace-nowrap">
                    {singles ? `${row.won_matches} - ${row.lost_matches}` : `${row.won_matches} - ${row.drawn_matches} - ${row.lost_matches}`}
                  </td>
                  <td className="px-3 sm:px-4 py-3 text-center score text-xl text-ink whitespace-nowrap">
                    {singles ? row.game_points : `${row.game_points} : ${row.game_points_lost}`}
                  </td>
                  <td className="px-3 sm:px-4 py-3 text-center tabular-nums text-ink">
                    {row.buchholz}
                  </td>
                  <td className="hidden sm:table-cell px-4 py-3 text-center tabular-nums text-muted">
                    {row.fine_buchholz}
                  </td>
                  <td className="px-3 sm:px-4 py-3 text-center tabular-nums text-muted whitespace-nowrap">
                    {row.sets_won} : {row.sets_lost}
                    <span className="text-faint ml-1">
                      ({diff(row.set_diff)})
                    </span>
                  </td>
                </tr>
              ))}

              {filtered.length === 0 && (
                <tr>
                  <td colSpan={singles ? 8 : 9} className="p-8 text-center text-muted">
                    {loading ? "Lade Tabelle..." : "Keine Einträge gefunden."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* What Buchholz means */}
      <p className="mt-4 text-sm text-muted max-w-3xl">
        <span className="font-semibold text-ink">Buchholz-Zahl:</span> {singles
          ? 'Die Summe der Siege aller bisherigen Gegner eines Spielers. Je höher die Buchholz-Zahl, desto stärkere Gegner hatte der Spieler (entscheidet bei gleich vielen Siegen).'
          : 'Die Summe der gewonnenen Spielpunkte aller bisherigen Gegner eines Teams. Je höher die Buchholz-Zahl, desto stärkere Gegner hatte die Mannschaft (entscheidet bei gleicher Punktzahl).'}
        {' '}<span className="font-semibold text-ink">Feinwertung:</span> die Summe der Buchholz-Zahlen aller bisherigen Gegner, entscheidet bei gleicher Buchholz-Zahl.
      </p>

    </div>
  );
}
