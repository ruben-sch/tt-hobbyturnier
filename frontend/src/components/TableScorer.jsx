import React, { useState, useEffect, useCallback, useRef } from 'react';
import { 
  fetchLiveMatches, 
  fetchMatch, 
  submitGameResult
} from '../services/api';
import { useLiveEvent, MATCH_EVENTS } from '../hooks/useLiveEvents';
import { pairNames } from '../lib/tournamentFormat';
import { Check, ChevronLeft } from 'lucide-react';

// Result entry for the Turnierleitung; App only shows it once the admin PIN is set.
// Shows the open rounds of every running tournament mixed, each match labelled
// with its tournament, so match sheets of all classes can be typed in without switching.
export default function TableScorer({ tournaments }) {
  const [matches, setMatches] = useState([]);
  const [selected, setSelected] = useState(null); // tile of the open match (tournament, best of)
  const [matchData, setMatchData] = useState(null);
  const [activeGameId, setActiveGameId] = useState(null);
  const showTournament = new Set(matches.map((m) => m.tournament_id)).size > 1 || (tournaments?.length ?? 0) > 1;

  // Depends on `tournaments` so it refetches whenever App reloads them (new round, reconnect).
  // Live events can start several loads at once; only the latest one may set the list, or a
  // slow answer from before a new round would empty it again.
  const loadSeq = useRef(0);
  const loadMatches = useCallback(async () => {
    const seq = ++loadSeq.current;
    try {
      const data = await fetchLiveMatches();
      if (seq === loadSeq.current) setMatches(data);
    } catch (e) {
      console.error(e);
    }
  }, [tournaments]); // eslint-disable-line react-hooks/exhaustive-deps

  // Refreshes the open match after changes from other devices. Only matchData
  // is replaced: selected game and typed-in sets stay as they are.
  const openMatchIdRef = useRef(null);
  useEffect(() => {
    openMatchIdRef.current = matchData?.id ?? null;
  }, [matchData]);

  const refreshOpenMatch = useCallback(async () => {
    const matchId = openMatchIdRef.current;
    if (!matchId) return;
    try {
      const data = await fetchMatch(matchId);
      if (openMatchIdRef.current === matchId) setMatchData(data);
    } catch (e) {
      console.error(e);
    }
  }, []);

  useEffect(() => {
    loadMatches();
    refreshOpenMatch();
  }, [loadMatches, refreshOpenMatch]);

  useLiveEvent(MATCH_EVENTS, (msg) => {
    loadMatches();
    // ROUND_UPDATED (swapped pairings) carries no match_id but can change the open match
    if (msg.type === 'ROUND_UPDATED' || msg.match_id === openMatchIdRef.current) {
      refreshOpenMatch();
    }
  });

  const loadMatch = async (matchId, targetGameId = null) => {
    try {
      const data = await fetchMatch(matchId);
      setMatchData(data);
      if (data) {
        if (targetGameId) {
          const target = data.individual_games.find(g => g.id === targetGameId);
          if (target) {
            setActiveGameId(target.id);
            return data;
          }
        }

        // Set default active game (first uncompleted)
        const uncompleted = data.individual_games.find(g => !g.is_completed);
        const target = uncompleted || data.individual_games[0];
        if (target) {
          setActiveGameId(target.id);
        }
      }
      return data;
    } catch (e) {
      console.error(e);
    }
  };

  const handleSelectMatch = (tile) => {
    setSelected(tile);
    loadMatch(tile.match_id);
  };

  const handleSelectGame = (game) => {
    setActiveGameId(game.id);
  };

  const activeGame = matchData?.individual_games?.find(g => g.id === activeGameId);

  // Valid final set counts, e.g. best of 5: A wins 3:0 3:1 3:2, B wins 0:3 1:3 2:3 (the backend's rule)
  const setsToWin = selected?.sets_to_win ?? 3;
  const resultOptions = (side) => Array.from({ length: setsToWin }, (_, loserSets) => (
    side === 'A' ? [setsToWin, loserSets] : [loserSets, setsToWin]
  ));

  const handleResult = async (setsA, setsB) => {
    if (!activeGame || !matchData) return;
    const isReset = setsA === 0 && setsB === 0;
    try {
      await submitGameResult(matchData.id, activeGame.id, setsA, setsB);
      const updatedMatch = await fetchMatch(matchData.id);
      setMatchData(updatedMatch);
      loadMatches();
      if (isReset) return;

      // Find the next game in order (e.g. Einzel 2 after Einzel 1) or next uncompleted
      const currentIndex = updatedMatch.individual_games.findIndex(g => g.id === activeGame.id);
      let nextGame = null;
      if (currentIndex >= 0 && currentIndex + 1 < updatedMatch.individual_games.length) {
        nextGame = updatedMatch.individual_games[currentIndex + 1];
      } else {
        nextGame = updatedMatch.individual_games.find(g => !g.is_completed) || updatedMatch.individual_games[0];
      }

      if (nextGame) {
        setActiveGameId(nextGame.id);
      }
    } catch (err) {
      alert("Fehler: " + err.message);
    }
  };

  // Paarung n counts within the tournament's round, as on the monitor and the match sheets.
  const numberInRound = (m) => matches.filter((x) => x.tournament_id === m.tournament_id && x.match_id <= m.match_id).length;
  const openCount = matches.filter((m) => !m.is_completed).length;

  // If no match is selected yet
  if (!matchData) {
    return (
      <div className="page max-w-5xl">
        <h2 className="page-title">Ergebniseingabe</h2>
        <p className="page-lead">
          Wähle die Begegnung aus, deren Ergebnis du eintragen willst.
        </p>

        {/* Match Selector Grid */}
        <div className="mt-8 mb-3 flex items-center justify-between gap-3">
          <h3 className="section-title">Begegnungen der laufenden Runden</h3>
          <span className="badge shrink-0">{openCount} offen</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {matches.map((m) => {
            const isOpen = !m.is_completed;
            return (
              <button
                type="button"
                key={m.match_id}
                data-testid="match-tile"
                data-active={isOpen ? 'true' : 'false'}
                data-tournament={m.tournament_name}
                onClick={() => handleSelectMatch(m)}
                className={`card-link p-4 ${isOpen ? '' : 'bg-raised'}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-ink whitespace-nowrap">
                    Paarung {numberInRound(m)}
                  </span>
                  {showTournament && (
                    <span className="badge min-w-0 truncate">{m.tournament_name}</span>
                  )}
                </div>
                <div className="mt-3 grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1">
                  <span className="text-base font-semibold text-ink truncate">{m.team_a_name}</span>
                  <span className="score text-2xl leading-none text-ink">{m.score_a ?? 0}</span>
                  <span className="text-base font-semibold text-ink truncate">{m.team_b_name}</span>
                  <span className="score text-2xl leading-none text-ink">{m.score_b ?? 0}</span>
                </div>
                <div className={`mt-3 pt-3 border-t border-line text-sm truncate flex items-center gap-1.5 ${isOpen ? 'text-muted' : 'text-win'}`}>
                  {!isOpen && <Check className="w-4 h-4 shrink-0" aria-hidden="true" />}
                  <span className="truncate">
                    {isOpen ? (m.active_game_desc || 'Spiel läuft …') : 'Beendet – antippen zum Korrigieren'}
                  </span>
                </div>
              </button>
            );
          })}
          {matches.length === 0 && (
            <div className="col-span-full border border-dashed border-line rounded-xl p-8 text-center text-muted">
              Aktuell läuft keine Runde.
            </div>
          )}
        </div>
      </div>
    );
  }

  const winnerName = activeGame?.winner_team_side === "A" ? activeGame?.player_a_name : activeGame?.player_b_name;

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-4 sm:py-8">
      {/* Top Bar Navigation */}
      <div className="flex items-center justify-between gap-3 mb-3">
        <button
          onClick={() => { setMatchData(null); setSelected(null); }}
          className="btn btn-sm btn-ghost -ml-3 px-3"
        >
          <ChevronLeft className="w-4 h-4" aria-hidden="true" />
          Begegnungsauswahl
        </button>
        {selected?.tournament_name && (
          <span className="badge min-w-0 truncate">{selected.tournament_name}</span>
        )}
      </div>

      {/* Match Overview Header */}
      <div className="card p-4 sm:p-6 mb-4">
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
          <div className="min-w-0">
            <h3 className="font-semibold text-base sm:text-xl text-ink leading-tight break-words">
              {matchData.team_a?.name}
            </h3>
            <p className="mt-0.5 text-sm text-muted break-words">
              {pairNames(matchData.team_a_p1_name, matchData.team_a_p2_name)}
            </p>
          </div>

          <div className="text-center">
            <div className="score text-5xl sm:text-6xl leading-none text-ink whitespace-nowrap">
              {matchData.score_a} : {matchData.score_b}
            </div>
            <span className={`mt-1 inline-block text-label font-medium ${matchData.is_completed ? 'text-win' : 'text-muted'}`}>
              {matchData.is_completed ? "Beendet" : "Gesamtstand"}
            </span>
          </div>

          <div className="min-w-0 text-right">
            <h3 className="font-semibold text-base sm:text-xl text-ink leading-tight break-words">
              {matchData.team_b?.name || "BYE"}
            </h3>
            <p className="mt-0.5 text-sm text-muted break-words">
              {pairNames(matchData.team_b_p1_name, matchData.team_b_p2_name)}
            </p>
          </div>
        </div>
      </div>

      {/* Individual Games Tabs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
        {matchData.individual_games.map((g) => {
          const isSelected = g.id === activeGameId;
          const orderLabel = g.is_doubles ? "5. Doppel" : selected?.is_singles ? "Spiel" : `${g.game_order}. Einzel`;
          return (
            <button
              key={g.id}
              onClick={() => handleSelectGame(g)}
              aria-pressed={isSelected}
              className={`p-3 rounded-xl border text-left transition duration-150 active:translate-y-px ${
                isSelected
                  ? 'bg-surface border-ink ring-1 ring-ink'
                  : g.is_completed
                  ? 'bg-raised border-line'
                  : 'bg-surface border-line hover:border-ink/40'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-ink">{orderLabel}</span>
                <span className="score text-lg leading-none text-ink">
                  {g.sets_won_a} : {g.sets_won_b}
                </span>
              </div>
              <div className="mt-1.5 text-sm truncate text-ink">
                {g.player_a_name || 'A'}
              </div>
              <div className="text-sm truncate text-muted">
                vs. {g.player_b_name || 'B'}
              </div>
              {g.is_completed && (
                <div className="mt-1.5 flex items-center gap-1 text-label font-medium text-win">
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  Abgeschlossen
                </div>
              )}
            </button>
          );
        })}
      </div>

      {/* ACTIVE GAME SCORER */}
      {activeGame && (
        <div className="card p-4 sm:p-6">
          <h4 className="font-semibold text-base text-ink">
            Ergebnis eintragen ({activeGame.player_a_name} vs. {activeGame.player_b_name})
          </h4>
          <p className="mt-0.5 text-sm text-muted">
            Tippe auf den Endstand in Sätzen – das Ergebnis wird sofort gespeichert.
          </p>

          {activeGame.is_completed && (
            <div className="mt-4 rounded-lg bg-win/10 border border-win/25 px-4 py-3 text-sm font-medium text-win flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Spiel beendet! Sieger: {winnerName}</span>
            </div>
          )}

          <div className="mt-5 space-y-5">
            {['A', 'B'].map((side) => (
              <div key={side}>
                <div className="label mb-2 truncate">
                  Sieg {side === 'A' ? activeGame.player_a_name || 'A' : activeGame.player_b_name || 'B'}
                </div>
                <div className={`grid gap-2 ${setsToWin === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}>
                  {resultOptions(side).map(([a, b]) => {
                    const isCurrent = activeGame.is_completed && activeGame.sets_won_a === a && activeGame.sets_won_b === b;
                    return (
                      <button
                        key={`${a}:${b}`}
                        type="button"
                        onClick={() => handleResult(a, b)}
                        aria-pressed={isCurrent}
                        className={`h-14 rounded-xl score text-3xl transition duration-150 active:translate-y-px ${
                          isCurrent
                            ? 'bg-win text-white'
                            : 'bg-surface border border-line text-ink hover:border-ink hover:bg-raised'
                        }`}
                      >
                        {a}:{b}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}

            {activeGame.is_completed && (
              <button
                type="button"
                onClick={() => handleResult(0, 0)}
                className="btn btn-sm btn-ghost w-full hover:text-danger"
              >
                Ergebnis zurücksetzen
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
