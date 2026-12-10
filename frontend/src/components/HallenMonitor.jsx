import React, { useState, useEffect, useCallback } from 'react';
import { fetchMonitorDashboard } from '../services/api';
import { useLiveEvent, MATCH_EVENTS, TEAM_EVENTS } from '../hooks/useLiveEvents';
import { useAppBaseUrl, startPageUrl } from '../hooks/useAppBaseUrl';
import { QRCodeSVG } from 'qrcode.react';
import { pairNames } from '../lib/tournamentFormat';
import { Maximize2, RefreshCw, Check } from 'lucide-react';
import { useLatestLoad } from '../hooks/useLatestLoad';

// Class on <html> while the monitor is shown. index.css scales rem with the
// screen from lg up (where the split view kicks in): bounded by width and by
// height, so the split view with 8 matches fits Full HD, 1440p, 4K and a
// non-fullscreen browser window without scrolling. Phones keep the normal 16px.
export const MONITOR_ROOT_CLASS = 'hallen-monitor';

const formatClock = (date) => date.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

// Local time (hours:minutes) for the hall. Checks every second but only
// re-renders when the minute changes.
export function MonitorClock() {
  const [time, setTime] = useState(() => formatClock(new Date()));
  useEffect(() => {
    const timer = setInterval(() => setTime(formatClock(new Date())), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div
      data-testid="monitor-clock"
      className="score text-4xl sm:text-5xl leading-none text-ink"
    >
      {time}
    </div>
  );
}

const gameLabel = (g) => (g.is_doubles ? 'D' : `E${g.game_order}`);

// Matches are numbered within the round, like on the match sheets; tables are written on the sheet by hand.
const matchLabel = (idx) => ({ caption: 'Spiel', value: `${idx + 1}` });

// One game of a match: who plays whom and its set count, the running one highlighted.
function GameRow({ game }) {
  const winA = game.is_completed && game.sets_a > game.sets_b;
  const winB = game.is_completed && game.sets_b > game.sets_a;
  const name = (won) => (won
    ? 'text-win font-semibold'
    : game.is_completed || game.is_running ? 'text-ink' : 'text-faint');
  return (
    <div
      data-testid="monitor-game"
      data-running={game.is_running}
      className={`grid grid-cols-[1.5rem_1fr_auto_1fr] sm:grid-cols-[2.25rem_1fr_auto_1fr] items-center gap-1.5 sm:gap-2 rounded-md px-1 sm:px-2 py-0.5 text-sm sm:text-lg ${
        game.is_running ? 'bg-win/10 ring-1 ring-inset ring-win/40' : ''
      }`}
    >
      <span className={`text-xs sm:text-base font-medium tabular-nums ${game.is_running ? 'text-win' : 'text-faint'}`}>
        {gameLabel(game)}
      </span>
      <span className={`truncate text-right ${name(winA)}`}>{game.player_a_name}</span>
      <span className="min-w-[3.5rem] sm:min-w-[4.5rem] text-center">
        {game.is_completed ? (
          <span className="score text-xl sm:text-2xl text-ink">{game.sets_a}:{game.sets_b}</span>
        ) : game.is_running ? (
          <span className="inline-flex items-center gap-1.5 text-win text-sm sm:text-base font-semibold">
            <span className="w-2 h-2 rounded-full bg-win" />
            läuft
          </span>
        ) : (
          <span className="text-faint">–</span>
        )}
      </span>
      <span className={`truncate ${name(winB)}`}>{game.player_b_name}</span>
    </div>
  );
}

// A match of the round: its number, teams, live match score and its singles.
function MatchCard({ match: m, idx, singles }) {
  // An Einzelturnier match is its one game: the score is its set count, a game row would only repeat the names.
  const games = singles ? [] : m.games || [];
  const table = matchLabel(idx);
  return (
    <div
      data-testid="monitor-match"
      data-completed={m.is_completed}
      className={`bg-surface border rounded-xl p-3 ${
        m.is_completed ? 'border-win/40 opacity-60' : 'border-line'
      }`}
    >
      <div className="flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-1">
        <span
          title={m.is_completed ? 'Fertig' : undefined}
          className={`w-full sm:w-auto sm:min-w-[2.75rem] flex sm:flex-col items-center gap-1 sm:gap-0 whitespace-nowrap ${
            m.is_completed ? 'text-win' : 'text-muted'
          }`}
        >
          <span className="flex items-center gap-1 text-xs font-medium">
            {m.is_completed && <Check className="w-3.5 h-3.5" aria-hidden="true" />}
            {table.caption}
          </span>
          <span className="score text-base sm:text-3xl leading-none text-ink">{table.value}</span>
          {m.is_completed && <span className="sm:hidden text-xs ml-1">Fertig</span>}
        </span>
        <span className="flex-1 min-w-0 font-semibold text-lg sm:text-2xl text-ink truncate text-right">
          {m.team_a_name}
        </span>
        <span className="score min-w-[5.5rem] text-center rounded-lg bg-raised px-2.5 py-0.5 text-4xl sm:text-[2.75rem] leading-none text-ink whitespace-nowrap">
          {m.score_a}:{m.score_b}
        </span>
        <span className="flex-1 min-w-0 font-semibold text-lg sm:text-2xl text-ink truncate">
          {m.team_b_name}
        </span>
      </div>

      {games.length > 0 ? (
        <div className="mt-2 space-y-0.5">
          {games.map((g) => <GameRow key={g.game_order} game={g} />)}
        </div>
      ) : !m.is_completed && !singles && (
        <div className="mt-2 text-base text-muted truncate">{m.active_game_desc || 'Spiel läuft'}</div>
      )}
    </div>
  );
}

// Views of the auto mode: 0 matches, 1 standings.
const AUTO_VIEWS = [0, 1];

// tournaments: the running tournaments to show; with several, the monitor
// shows them in turn (each for intervalSec), keeping the chosen view.
export default function HallenMonitor({ tournaments = [] }) {
  const [dashboards, setDashboards] = useState({});
  const [viewMode, setViewMode] = useState('split'); // 'split', 'auto', 'tables', 'standings'
  const [slide, setSlide] = useState(0); // rotation step: which tournament (and in auto mode which view)
  const [intervalSec] = useState(15);
  const baseUrl = useAppBaseUrl();

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add(MONITOR_ROOT_CLASS);
    return () => { root.classList.remove(MONITOR_ROOT_CLASS); };
  }, []);

  // Depends on `tournaments`, which App replaces on every reload, so the monitor refetches then too.
  const beginLoad = useLatestLoad();
  const loadData = useCallback(async () => {
    const isLatest = beginLoad();
    try {
      const loaded = await Promise.all(tournaments.map((t) => fetchMonitorDashboard(t.id)));
      if (!isLatest()) return;
      setDashboards(Object.fromEntries(tournaments.map((t, i) => [t.id, loaded[i]])));
    } catch (e) {
      console.error(e);
    }
  }, [tournaments, beginLoad]);

  useEffect(() => {
    if (tournaments.length) {
      loadData();
    }
  }, [tournaments, loadData]);

  useLiveEvent([...MATCH_EVENTS, ...TEAM_EVENTS], loadData);

  // Rotation steps: one per tournament, or in auto mode one per view of each tournament.
  const steps = tournaments.flatMap((t) => (
    viewMode === 'auto' ? AUTO_VIEWS.map((view) => ({ id: t.id, view })) : [{ id: t.id, view: 0 }]
  ));
  const stepCount = steps.length;

  useEffect(() => {
    if (stepCount > 1) {
      const carouselTimer = setInterval(() => setSlide((prev) => prev + 1), intervalSec * 1000);
      return () => clearInterval(carouselTimer);
    }
  }, [stepCount, intervalSec]);

  const step = stepCount ? steps[slide % stepCount] : null;
  const data = step ? dashboards[step.id] : null;
  const autoIndex = step?.view ?? 0;
  const shownIndex = step ? tournaments.findIndex((t) => t.id === step.id) : 0;

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(console.error);
    } else {
      document.exitFullscreen().catch(console.error);
    }
  };

  if (!data) {
    return (
      <div className="flex items-center justify-center min-h-[60vh] bg-ground">
        <div className="flex items-center gap-3 text-muted">
          <RefreshCw className="w-5 h-5 animate-spin" />
          <span>Lade Hallen-Monitor …</span>
        </div>
      </div>
    );
  }

  // Finished matches of the round stay on screen, marked as done
  const matches = data.matches || [];
  const openCount = matches.filter(m => !m.is_completed).length;

  const viewButton = (mode, label) => (
    <button
      onClick={() => setViewMode(mode)}
      aria-pressed={viewMode === mode}
      className="seg-item"
    >
      {label}
    </button>
  );

  const noMatches = (
    <div className="col-span-full border border-dashed border-line rounded-xl p-8 text-center text-lg text-muted">
      Aktuell keine laufenden Begegnungen.
    </div>
  );

  const sectionTitle = 'text-lg font-semibold text-muted';
  const diff = (n) => (n > 0 ? `+${n}` : n);

  return (
    <div className="min-h-[calc(100vh-4rem-1px)] bg-ground text-ink flex flex-col p-3 sm:p-4 lg:p-5 select-none">

      {/* Top Header / Status bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-line">
        <div className="min-w-0">
          <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight leading-none text-ink truncate">
            {data.tournament_name}
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 text-base sm:text-xl text-muted">
            <span className="font-semibold text-ink">
              {data.round_type === 'ko' ? `KO-Runde: ${data.ko_stage || 'Endphase'}` : `Schweizer System · Runde ${data.current_round}`}
            </span>
            <span aria-hidden="true">·</span>
            <span>{openCount} aktive Paarungen</span>
          </div>
          {tournaments.length > 1 && (
            <div data-testid="monitor-rotation" className="flex items-center gap-1.5 mt-2" title="Turniere wechseln automatisch">
              {tournaments.map((t, i) => (
                <span
                  key={t.id}
                  className={`h-1.5 rounded-full transition-all duration-500 ${i === shownIndex ? 'w-6 bg-ink' : 'w-1.5 bg-faint'}`}
                />
              ))}
              <span className="text-sm text-muted ml-1">Turnier {shownIndex + 1}/{tournaments.length}</span>
            </div>
          )}
        </div>

        {/* View Mode Controls */}
        <div className="seg flex-wrap">
          {viewButton('split', 'Split-Screen')}
          {viewButton('auto', `Auto (${intervalSec}s)`)}
          {viewButton('tables', 'Aktuelle Paarungen')}
          {viewButton('standings', 'Nur Tabelle')}
          <button
            onClick={toggleFullscreen}
            title="Vollbild"
            aria-label="Vollbild"
            className="seg-item px-2.5"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>

        {/* Clock beside the QR code; the QR code opens the live scores on players' phones */}
        <div className="flex items-center gap-5">
          <MonitorClock />
          {baseUrl && (
            <div className="flex items-center gap-3 bg-surface border border-line rounded-xl p-2 pr-4">
              <div className="bg-white p-1.5 rounded-md">
                <QRCodeSVG
                  value={startPageUrl(baseUrl)}
                  size={160}
                  style={{ width: '5.5rem', height: '5.5rem' }}
                  title="QR-Code zur Spielstandsanzeige"
                  data-testid="monitor-qr"
                  data-url={startPageUrl(baseUrl)}
                />
              </div>
              <div className="text-sm">
                <div className="text-base font-semibold text-ink">Live-Spielstände</div>
                <div className="text-muted">Mit dem Handy scannen</div>
                <div className="text-muted mt-1 tabular-nums">{baseUrl.replace(/^https?:\/\//, '')}</div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 py-3">
        {/* SPLIT SCREEN MODE */}
        {viewMode === 'split' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 h-full">
            {/* Left 8 Cols: matches of the round with their singles */}
            <div className="lg:col-span-8 flex flex-col gap-2">
              <h2 className={sectionTitle}>Aktuelle Paarungen</h2>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {matches.map((m, idx) => <MatchCard key={m.match_id} match={m} idx={idx} singles={data.is_singles} />)}
                {matches.length === 0 && noMatches}
              </div>
            </div>

            {/* Right 4 Cols: Swiss Standings or KO Tree */}
            <div className="lg:col-span-4 flex flex-col gap-2">
              <h2 className={sectionTitle}>
                {data.round_type === 'ko' ? "KO-Turnierbaum" : "Aktuelle Tabelle"}
              </h2>

              {data.round_type === 'ko' ? (
                /* Compact KO Tree */
                <div className="bg-surface border border-line rounded-xl p-4 space-y-4">
                  {data.ko_tree?.map((stage, idx) => (
                    <div key={idx} className="space-y-2">
                      <div className="text-base font-semibold text-muted">
                        {stage.stage}
                      </div>
                      {stage.matches.map((m, mIdx) => (
                        <React.Fragment key={mIdx}>
                        {m.label && stage.matches.length > 1 && (
                          <div className="text-sm text-muted">{m.label}</div>
                        )}
                        <div className="bg-raised px-3 py-2 rounded-lg grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-lg">
                          <span className={`truncate ${m.winner_team_id && m.score_a > m.score_b ? "font-semibold text-win" : "text-muted"}`}>
                            {m.team_a}
                          </span>
                          <span className="score px-2 text-2xl text-ink">
                            {m.score_a} : {m.score_b}
                          </span>
                          <span className={`truncate text-right ${m.winner_team_id && m.score_b > m.score_a ? "font-semibold text-win" : "text-muted"}`}>
                            {m.team_b}
                          </span>
                        </div>
                        </React.Fragment>
                      ))}
                    </div>
                  ))}
                </div>
              ) : (
                /* Compact Standings Table: every team, so the whole field fits next to the matches */
                <div className="bg-surface border border-line rounded-xl overflow-hidden">
                  <table className="w-full text-left text-lg table-fixed">
                    <thead className="text-muted text-sm font-medium border-b border-line">
                      <tr>
                        <th className="w-12 px-2 py-2 text-center font-medium">#</th>
                        <th className="px-2 py-2 font-medium">{data.is_singles ? 'Spieler' : 'Team'}</th>
                        <th className="w-16 px-2 py-2 text-center font-medium">Pkt.</th>
                        <th className="hidden sm:table-cell w-20 px-2 py-2 text-center font-medium">Buchh.</th>
                        <th className="hidden sm:table-cell w-16 px-2 py-2 text-center font-medium">Satz</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {data.standings?.map((row) => (
                        <tr key={row.team_id}>
                          <td className="px-2 py-1 text-center text-muted tabular-nums">
                            {row.rank}
                          </td>
                          <td className="px-2 py-1 font-semibold text-ink text-xl truncate">
                            {row.team_name}
                          </td>
                          <td className="px-2 py-1 text-center score text-2xl text-ink">
                            {row.game_points}
                          </td>
                          <td className="hidden sm:table-cell px-2 py-1 text-center tabular-nums text-muted">
                            {row.buchholz}
                          </td>
                          <td className="hidden sm:table-cell px-2 py-1 text-center tabular-nums text-muted">
                            {diff(row.set_diff)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* FULLSCREEN AUTO CAROUSEL OR SINGLE VIEWS */}
        {(viewMode === 'tables' || (viewMode === 'auto' && autoIndex === 0)) && (
          <div>
            <h2 className="text-2xl font-semibold text-muted mb-3">
              Laufende Begegnungen & Spielstände
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {matches.map((m, idx) => <MatchCard key={m.match_id} match={m} idx={idx} singles={data.is_singles} />)}
              {matches.length === 0 && noMatches}
            </div>
          </div>
        )}

        {(viewMode === 'standings' || (viewMode === 'auto' && autoIndex === 1)) && (
          <div>
            <h2 className="text-2xl font-semibold text-muted mb-3">
              Gesamttabelle Schweizer System
            </h2>

            <div className="bg-surface border border-line rounded-xl overflow-x-auto">
              <table className="w-full text-left text-xl">
                <thead className="text-muted text-base border-b border-line">
                  <tr>
                    <th className="px-4 py-2 text-center font-medium">Platz</th>
                    <th className="px-4 py-2 font-medium">{data.is_singles ? 'Spieler' : 'Mannschaft'}</th>
                    {!data.is_singles && <th className="px-4 py-2 font-medium">Spieler</th>}
                    <th className="px-4 py-2 text-center font-medium">{data.is_singles ? 'Siege' : 'Spielpunkte'}</th>
                    <th className="px-4 py-2 text-center font-medium">Buchholz</th>
                    <th className="px-4 py-2 text-center font-medium">Feinw.</th>
                    <th className="px-4 py-2 text-center font-medium">Sätze</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.standings?.map((row) => (
                    <tr key={row.team_id}>
                      <td className="px-4 py-1.5 text-center text-muted text-2xl tabular-nums">
                        {row.rank}
                      </td>
                      <td className="px-4 py-1.5 font-semibold text-ink text-2xl">
                        {row.team_name}
                      </td>
                      {!data.is_singles && (
                        <td className="px-4 py-1.5 text-muted text-lg">
                          {pairNames(row.player1, row.player2)}
                        </td>
                      )}
                      <td className="px-4 py-1.5 text-center score text-3xl text-ink">
                        {row.game_points} : {row.game_points_lost}
                      </td>
                      <td className="px-4 py-1.5 text-center score text-3xl text-muted">
                        {row.buchholz}
                      </td>
                      <td className="px-4 py-1.5 text-center tabular-nums text-muted">
                        {row.fine_buchholz}
                      </td>
                      <td className="px-4 py-1.5 text-center tabular-nums text-muted">
                        {row.sets_won}:{row.sets_lost} ({diff(row.set_diff)})
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Result Ticker (Durchlaufende vorherige Ergebnisse) */}
      <div className="bg-surface border border-line rounded-xl py-2.5 flex items-center overflow-hidden">
        <div className="relative z-10 self-stretch flex items-center bg-surface px-4 text-sm sm:text-base font-semibold text-ink whitespace-nowrap border-r border-line">
          Letzte Ergebnisse
        </div>

        <div className="flex items-center gap-6 px-4 overflow-x-auto text-sm sm:text-lg whitespace-nowrap text-muted [scrollbar-width:none] animate-marquee">
          {data.ticker?.length > 0 ? (
            data.ticker.map((item, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <span className="text-faint tabular-nums">R{item.round_number}:</span>
                <span className="font-medium text-ink">{item.team_a}</span>
                <span className="score text-xl sm:text-2xl text-ink px-1">{item.score}</span>
                <span className="font-medium text-ink">{item.team_b}</span>
                <span className="text-faint mx-2" aria-hidden="true">·</span>
              </div>
            ))
          ) : (
            <span className="text-muted">Noch keine Spiele abgeschlossen.</span>
          )}
        </div>
      </div>

    </div>
  );
}
