import React, { useState, useEffect, useCallback } from 'react';
import { fetchRounds, advanceKoRound } from '../services/api';
import { useLiveEvent, MATCH_EVENTS } from '../hooks/useLiveEvents';
import { ArrowRight, Check } from 'lucide-react';
import { TeamRow } from './RoundHistory';
import { useLatestLoad } from '../hooks/useLatestLoad';
import { isSingles } from '../lib/tournamentFormat';

export default function KOBracket({ tournament, isAdmin, onRoundChange }) {
  const [koRounds, setKoRounds] = useState([]);
  const [loading, setLoading] = useState(false);

  const beginLoad = useLatestLoad();
  const loadKORounds = useCallback(async () => {
    const isLatest = beginLoad();
    try {
      const allRounds = await fetchRounds(tournament.id);
      if (!isLatest()) return;
      const kos = allRounds.filter(r => r.round_type === 'ko');
      setKoRounds(kos);
    } catch (e) {
      console.error(e);
    }
  }, [tournament, beginLoad]);

  useEffect(() => {
    if (tournament?.id) {
      loadKORounds();
    }
  }, [tournament, loadKORounds]);

  useLiveEvent(MATCH_EVENTS, loadKORounds);

  const handleAdvance = async () => {
    if (!confirm("Nächste KO-Runde mit den Siegern der aktuellen Runde generieren?")) return;
    try {
      setLoading(true);
      await advanceKoRound(tournament.id);
      await loadKORounds();
      onRoundChange && onRoundChange();
    } catch (e) {
      alert("Fehler: " + e.message);
    } finally {
      setLoading(false);
    }
  };

  const lastKoRound = koRounds[koRounds.length - 1];
  // The Finale round (final + Spiel um Platz 3) is the last one
  const canAdvance = isAdmin && lastKoRound &&
    lastKoRound.ko_stage !== 'Finale' &&
    lastKoRound.team_matches.length > 1 &&
    lastKoRound.team_matches.every(m => m.is_completed);

  return (
    <div className="page">

      {/* Title & Advance Action */}
      <div className="flex flex-col sm:flex-row items-start sm:items-end justify-between gap-4 mb-8">
        <div>
          <h2 className="page-title">KO-Endrunde</h2>
          <p className="page-lead">
            {isSingles(tournament)
              ? 'Ein Spiel pro Begegnung, der Sieger kommt weiter. Die Halbfinal-Verlierer spielen um Platz 3.'
              : 'Best of 5 Matches (vorzeitiges Ende bei 3 Siegen). Bei 2:2 Gleichstand: Entscheidungsdoppel. Die Halbfinal-Verlierer spielen um Platz 3.'}
          </p>
        </div>

        {canAdvance && (
          <button
            onClick={handleAdvance}
            disabled={loading}
            className="btn btn-primary"
          >
            <span>Folgerunde starten ({lastKoRound.ko_stage === 'Viertelfinale' ? 'Halbfinale' : 'Finale'})</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>

      {koRounds.length === 0 ? (
        <div className="border border-dashed border-line rounded-xl p-10 text-center">
          <h3 className="section-title">
            Die KO-Runde wurde noch nicht gestartet
          </h3>
          <p className="mt-1 text-muted">
            Schließe die Vorrunden im Schweizer System ab und starte die KO-Phase über die Turnierleitung.
          </p>
        </div>
      ) : (
        /* BRACKET TREE COLUMNS */
        <div className="flex flex-col lg:flex-row gap-6 items-stretch justify-start overflow-x-auto pb-6">
          {koRounds.map((round) => (
            <div key={round.id} className="min-w-[280px] sm:min-w-[320px] flex-1 flex flex-col gap-3">

              {/* Stage Header */}
              <div className="flex items-baseline justify-between gap-2 border-b border-line pb-2">
                <span className="font-display text-2xl font-bold tracking-tight text-ink">
                  {round.ko_stage || `KO-Runde ${round.round_number}`}
                </span>
                <span className="text-sm text-muted">
                  {round.team_matches.length} {round.team_matches.length === 1 ? 'Begegnung' : 'Begegnungen'}
                </span>
              </div>

              {/* Match Cards: centred in their column, so later stages sit between their feeders */}
              <div className="flex-1 flex flex-col justify-around gap-3">
                {round.team_matches.map((match) => {
                  const winnerA = match.is_completed && match.score_a > match.score_b;
                  const winnerB = match.is_completed && match.score_b > match.score_a;
                  const hasDoubles = match.individual_games.some(g => g.is_doubles);

                  return (
                    <div
                      key={match.id}
                      className={`card overflow-hidden ${match.is_completed ? '' : 'border-ink/30'}`}
                    >
                      <div className="px-4 pt-3 flex items-center justify-between gap-2 text-label font-medium">
                        <span className="text-muted">
                          {match.ko_label || `Match ${match.ko_slot || match.id}`}
                        </span>
                        {hasDoubles && (
                          <span className="text-draw">
                            Entscheidungsdoppel
                          </span>
                        )}
                        {match.is_completed && (
                          <span className="text-win flex items-center gap-1">
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            Beendet
                          </span>
                        )}
                      </div>

                      <TeamRow team={match.team_a} p1={match.team_a_p1_name} p2={match.team_a_p2_name}
                        score={match.score_a} won={winnerA} />
                      <div className="mx-4 h-px bg-line" />
                      <TeamRow team={match.team_b} p1={match.team_b_p1_name} p2={match.team_b_p2_name}
                        score={match.score_b} won={winnerB} />
                    </div>
                  );
                })}
              </div>

            </div>
          ))}
        </div>
      )}

    </div>
  );
}
