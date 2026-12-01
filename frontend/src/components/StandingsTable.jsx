import React, { useState, useEffect, useCallback } from 'react';
import { fetchStandings } from '../services/api';
import { useLiveEvent, MATCH_EVENTS, TEAM_EVENTS } from '../hooks/useLiveEvents';
import { Download, FileText, Search } from 'lucide-react';
import { isSingles, pairNames } from '../lib/tournamentFormat';
import { useLatestLoad } from '../hooks/useLatestLoad';

export default function StandingsTable({ tournament }) {
  const [standings, setStandings] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const beginLoad = useLatestLoad();
  const loadStandings = useCallback(async () => {
    const isLatest = beginLoad();
    try {
      // No loading state on refetches, so live updates don't flicker
      const data = await fetchStandings(tournament.id);
      if (isLatest()) setStandings(data);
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
            Schweizer System · sortiert nach {singles ? 'Siegen' : 'Spielpunkten'}, Buchholz-Wertung und Satzdifferenz
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full lg:w-auto">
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

          <div className="grid grid-cols-2 gap-2">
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
                  <td colSpan={singles ? 7 : 8} className="p-8 text-center text-muted">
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
          ? 'Die Summe der Siege aller bisherigen Gegner eines Spielers. Je höher die Buchholz-Zahl, desto stärkere Gegner hatte der Spieler (Feinwertung bei gleich vielen Siegen).'
          : 'Die Summe der gewonnenen Spielpunkte aller bisherigen Gegner eines Teams. Je höher die Buchholz-Zahl, desto stärkere Gegner hatte die Mannschaft (Feinwertung bei gleicher Punktzahl).'}
      </p>

    </div>
  );
}
