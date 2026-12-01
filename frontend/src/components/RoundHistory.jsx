import React, { useState, useEffect, useCallback } from 'react';
import { fetchRounds } from '../services/api';
import { useLiveEvent, MATCH_EVENTS } from '../hooks/useLiveEvents';
import { Check, Coffee } from 'lucide-react';
import { isSingles, pairNames } from '../lib/tournamentFormat';
import { useLatestLoad } from '../hooks/useLatestLoad';

const gameLabel = (g) => (g.is_doubles ? 'D' : `E${g.game_order}`);

// One side of a finished or running match: name, players and its score, the winner in the accent.
export function TeamRow({ team, p1, p2, score, won, draw }) {
  return (
    <div className="px-4 py-3 flex items-center justify-between gap-3">
      <div className="min-w-0">
        <div className={`truncate ${won ? 'text-win font-semibold' : 'text-ink font-medium'}`}>
          {team?.name || 'TBD'}
        </div>
        <div className="text-sm text-muted truncate">{pairNames(p1, p2)}</div>
      </div>
      <span className={`score text-3xl leading-none ${won ? 'text-win' : draw ? 'text-draw' : 'text-ink'}`}>
        {score}
      </span>
    </div>
  );
}

function MatchCard({ match, index, singles }) {
  if (match.is_bye) {
    return (
      <div className="card self-start px-4 py-3 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="font-medium text-ink truncate">{match.team_a?.name}</div>
          <div className="text-sm text-muted truncate">
            {pairNames(match.team_a_p1_name, match.team_a_p2_name)}
          </div>
        </div>
        <span className="badge">
          <Coffee className="w-3.5 h-3.5" aria-hidden="true" />
          Freilos
        </span>
      </div>
    );
  }

  const winnerA = match.is_completed && match.score_a > match.score_b;
  const winnerB = match.is_completed && match.score_b > match.score_a;
  const draw = match.is_completed && match.score_a === match.score_b;
  // An Einzelturnier match is its one game: the score above already is its set count.
  const games = singles ? [] : [...match.individual_games].sort((a, b) => a.game_order - b.game_order);

  return (
    <div data-testid="history-match" className="card overflow-hidden">
      <div className="px-4 pt-3 flex items-center justify-between text-label font-medium">
        <span className="text-muted">
          {`Spiel ${index + 1}`}
        </span>
        {draw ? (
          <span className="text-draw">Unentschieden</span>
        ) : match.is_completed && (
          <span className="text-win flex items-center gap-1">
            <Check className="w-3.5 h-3.5" aria-hidden="true" />
            Beendet
          </span>
        )}
      </div>

      <TeamRow team={match.team_a} p1={match.team_a_p1_name} p2={match.team_a_p2_name}
        score={match.score_a} won={winnerA} draw={draw} />
      <div className="mx-4 h-px bg-line" />
      <TeamRow team={match.team_b} p1={match.team_b_p1_name} p2={match.team_b_p2_name}
        score={match.score_b} won={winnerB} draw={draw} />

      {games.length > 0 && (
        <div className="border-t border-line bg-raised px-3 py-2 flex flex-col gap-1">
          {games.map((g) => {
            const winA = g.is_completed && g.sets_won_a > g.sets_won_b;
            const winB = g.is_completed && g.sets_won_b > g.sets_won_a;
            return (
              <div key={g.id} data-testid="history-game"
                className="grid grid-cols-[1.75rem_1fr_auto_1fr] items-center gap-2 text-sm">
                <span className="text-faint tabular-nums">{gameLabel(g)}</span>
                <span className={`truncate text-right ${winA ? 'text-win font-semibold' : 'text-muted'}`}>
                  {g.player_a_name}
                </span>
                <span className="min-w-[2.5rem] text-center score text-base text-ink">
                  {g.is_completed ? `${g.sets_won_a}:${g.sets_won_b}` : <span className="text-faint">–</span>}
                </span>
                <span className={`truncate ${winB ? 'text-win font-semibold' : 'text-muted'}`}>
                  {g.player_b_name}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// Completed Swiss rounds with their pairings and results, newest selected first.
export default function RoundHistory({ tournament }) {
  const [rounds, setRounds] = useState([]);
  const [selectedId, setSelectedId] = useState(null);

  const beginLoad = useLatestLoad();
  const loadRounds = useCallback(async () => {
    const isLatest = beginLoad();
    try {
      const all = await fetchRounds(tournament.id);
      if (!isLatest()) return;
      setRounds(all.filter((r) => r.round_type === 'swiss' && r.is_completed));
    } catch (e) {
      console.error(e);
    }
  }, [tournament, beginLoad]);

  useEffect(() => {
    if (tournament?.id) loadRounds();
  }, [tournament, loadRounds]);

  useLiveEvent(MATCH_EVENTS, loadRounds);

  // Keep the chosen round if it still exists, otherwise show the latest one.
  const selected = rounds.find((r) => r.id === selectedId) || rounds[rounds.length - 1];

  return (
    <div className="page">
      <h2 className="page-title">Vergangene Runden</h2>
      <p className="page-lead">
        Paarungen und Ergebnisse der abgeschlossenen Runden im Schweizer System.
      </p>

      {!selected ? (
        <div className="mt-8 border border-dashed border-line rounded-xl p-10 text-center">
          <h3 className="section-title">Noch keine abgeschlossene Runde</h3>
          <p className="mt-1 text-muted">
            Sobald eine Runde beendet ist, erscheinen hier ihre Paarungen und Ergebnisse.
          </p>
        </div>
      ) : (
        <>
          <div className="mt-8 mb-5 flex flex-wrap items-center justify-between gap-3">
            <div role="tablist" aria-label="Runde wählen" className="seg max-w-full overflow-x-auto [scrollbar-width:none]">
              {rounds.map((r) => {
                const active = r.id === selected.id;
                return (
                  <button
                    key={r.id}
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSelectedId(r.id)}
                    className="seg-item"
                  >
                    Runde {r.round_number}
                  </button>
                );
              })}
            </div>
            <span className="text-sm text-muted">
              {selected.team_matches.filter((m) => !m.is_bye).length} Begegnungen
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {selected.team_matches.map((m, idx) => (
              <MatchCard key={m.id} match={m} index={idx} singles={isSingles(tournament)} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
