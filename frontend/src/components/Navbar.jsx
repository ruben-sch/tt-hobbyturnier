import React, { useEffect, useRef } from 'react';
import logo from '../assets/logo-sfg.png';

const ALL_RUNNING = 'alle';

// Picks the tournament every tab works on. On the Hallen-Monitor "all running"
// (selectedId null) shows every running tournament in turn.
function TournamentSwitcher({ tournaments, tournament, selectedId, onSelect, allowAll }) {
  const value = selectedId ?? (allowAll ? ALL_RUNNING : tournament?.id ?? '');
  const running = tournaments.filter((t) => t.is_active);
  const closed = tournaments.filter((t) => !t.is_active);
  return (
    <select
      aria-label="Turnier wählen"
      data-testid="tournament-switcher"
      value={value}
      onChange={(e) => onSelect(e.target.value === ALL_RUNNING ? null : Number(e.target.value))}
      className="max-w-[12rem] sm:max-w-[15rem] h-9 -ml-1 pl-1 pr-7 bg-transparent border-0 rounded-md text-base sm:text-lg font-semibold text-ink truncate cursor-pointer hover:bg-ink/5 focus:ring-0"
    >
      {allowAll && <option value={ALL_RUNNING}>Alle laufenden Turniere</option>}
      <optgroup label="Laufend">
        {running.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
      </optgroup>
      {closed.length > 0 && (
        <optgroup label="Abgeschlossen">
          {closed.map((t) => <option key={t.id} value={t.id}>{t.name} (abgeschlossen)</option>)}
        </optgroup>
      )}
    </select>
  );
}

export default function Navbar({
  currentTab,
  setCurrentTab,
  tournament,
  tournaments = [],
  selectedId = null,
  onSelectTournament = () => {},
  isConnected
}) {
  const navItems = [
    { id: 'start', label: 'Turniere' },
    { id: 'monitor', label: 'Hallen-Monitor' },
    { id: 'scorer', label: 'Ergebniseingabe' },
    { id: 'standings', label: 'Tabelle' },
    { id: 'history', label: 'Runden' },
    ...(tournament?.ko_enabled ? [{ id: 'bracket', label: 'KO-Baum' }] : []),
    { id: 'admin', label: 'Turnierleitung' },
    { id: 'print', label: 'Spielzettel' },
    { id: 'urkunden', label: 'Urkunden' },
  ];

  // On a phone the tab row scrolls sideways: keep the current tab in view.
  const navRef = useRef(null);
  useEffect(() => {
    const active = navRef.current?.querySelector('[aria-current="page"]');
    active?.scrollIntoView?.({ block: 'nearest', inline: 'center' });
  }, [currentTab]);

  return (
    <header className="bg-surface border-b border-line sticky top-0 z-40 print:hidden">
      <div className={`${currentTab === 'monitor' ? 'max-w-none lg:px-5' : 'max-w-7xl'} mx-auto px-4 sm:px-6 flex flex-wrap xl:flex-nowrap items-center gap-x-6`}>

        {/* Club mark and the tournament this view shows */}
        <div className="flex items-center gap-3 h-16 min-w-0">
          <img src={logo} alt="Sportfreunde Gechingen" className="invert-on-dark h-10 w-auto shrink-0" />
          <div className="min-w-0">
            <div className="text-label text-muted leading-none">SF Gechingen · Tischtennis</div>
            <div className="flex items-center gap-2 mt-0.5">
              {tournaments.length > 1 ? (
                <TournamentSwitcher
                  tournaments={tournaments}
                  tournament={tournament}
                  selectedId={selectedId}
                  onSelect={onSelectTournament}
                  allowAll={currentTab === 'monitor'}
                />
              ) : (
                <span className="text-base sm:text-lg font-semibold text-ink truncate">
                  {tournament?.name || 'Tischtennis Turnier'}
                </span>
              )}
              {currentTab !== 'monitor' && tournament?.current_round_number > 0 && (
                <span className="hidden sm:inline-flex badge">
                  Runde {tournament.current_round_number}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Connection state: the views only update while the WebSocket is up */}
        <div
          title={isConnected ? 'Live-Verbindung steht' : 'Verbindung getrennt, verbinde neu …'}
          className="ml-auto xl:order-last flex items-center gap-2 text-label font-medium text-muted"
        >
          <span className={`w-2 h-2 rounded-full ${isConnected ? 'bg-win' : 'bg-danger'}`} />
          <span className={isConnected ? '' : 'text-danger'}>{isConnected ? 'Live' : 'Offline'}</span>
        </div>

        {/* Tabs: own row under xl (scrolls sideways on a phone), inline from xl */}
        <nav
          ref={navRef}
          aria-label="Ansicht"
          className="order-last xl:order-none w-full xl:w-auto xl:flex-1 -mx-4 px-4 sm:mx-0 sm:px-0 flex items-stretch overflow-x-auto [scrollbar-width:none] border-t border-line xl:border-0"
        >
          {navItems.map((item) => {
            const isActive = currentTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setCurrentTab(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative h-12 xl:h-16 px-2.5 text-sm font-medium whitespace-nowrap transition-colors ${
                  isActive ? 'text-ink' : 'text-muted hover:text-ink'
                }`}
              >
                {item.label}
                <span
                  aria-hidden="true"
                  className={`absolute left-2.5 right-2.5 bottom-0 h-0.5 rounded-full transition-colors ${isActive ? 'bg-ink' : 'bg-transparent'}`}
                />
              </button>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
