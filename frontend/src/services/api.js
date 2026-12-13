const API_BASE = '/api';

// Admin PIN for this browser tab. Kept in sessionStorage so a reload doesn't
// lock the admin out, but closing the tab does.
const ADMIN_PIN_KEY = 'adminPin';
let adminPin = null;
try {
  adminPin = sessionStorage.getItem(ADMIN_PIN_KEY);
} catch {
  // Storage unavailable (private mode etc.): PIN lives in memory only.
}
const adminPinListeners = new Set();

export function getAdminPin() {
  return adminPin;
}

export function setAdminPin(pin) {
  adminPin = pin || null;
  try {
    if (adminPin) sessionStorage.setItem(ADMIN_PIN_KEY, adminPin);
    else sessionStorage.removeItem(ADMIN_PIN_KEY);
  } catch {
    // ignore, see above
  }
  adminPinListeners.forEach((cb) => cb(adminPin));
}

// Notifies cb(pin) whenever the PIN is set or cleared (e.g. rejected by the server).
export function subscribeAdminPin(cb) {
  adminPinListeners.add(cb);
  return () => adminPinListeners.delete(cb);
}

// fetch for admin endpoints: sends the PIN and forgets it if the server rejects it.
async function adminFetch(url, options, fallbackMessage) {
  const res = await fetch(url, {
    ...options,
    headers: { ...(options?.headers || {}), 'X-Admin-Pin': adminPin || '' },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    if (res.status === 401 || res.status === 403) setAdminPin(null);
    throw new Error(err.detail || fallbackMessage);
  }
  return res.json();
}

// One PIN (TT_ADMIN_PIN on the server) covers every tournament.
export async function verifyAdminPin(pin) {
  const res = await fetch(`${API_BASE}/tournaments/admin-check`, {
    headers: { 'X-Admin-Pin': pin },
  });
  if (res.status === 401 || res.status === 403) return false;
  if (!res.ok) {
    // 429 after too many wrong PINs carries the German lockout message
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Fehler bei der PIN-Prüfung");
  }
  return true;
}

// Every tournament, newest first; is_active means "läuft", otherwise abgeschlossen.
export async function fetchTournaments() {
  const res = await fetch(`${API_BASE}/tournaments`);
  if (!res.ok) throw new Error("Fehler beim Laden der Turniere");
  return res.json();
}

export async function createTournament(data) {
  return adminFetch(`${API_BASE}/tournaments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  }, "Fehler beim Anlegen des Turniers");
}

export async function deleteTournament(tournamentId) {
  return adminFetch(`${API_BASE}/tournaments/${tournamentId}`, {
    method: 'DELETE',
  }, "Fehler beim Löschen des Turniers");
}

export async function updateTournament(tournamentId, data) {
  return adminFetch(`${API_BASE}/tournaments/${tournamentId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  }, "Fehler beim Aktualisieren");
}

export async function resetTournament(tournamentId) {
  return adminFetch(`${API_BASE}/tournaments/${tournamentId}/reset`, {
    method: 'POST',
  }, "Fehler beim Zurücksetzen des Turniers");
}

export async function fetchTeams(tournamentId) {
  const res = await fetch(`${API_BASE}/tournaments/${tournamentId}/teams`);
  if (!res.ok) throw new Error("Fehler beim Laden der Teams");
  return res.json();
}

export async function createTeam(tournamentId, teamData) {
  return adminFetch(`${API_BASE}/tournaments/${tournamentId}/teams`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(teamData),
  }, "Fehler beim Anlegen des Teams");
}

export async function deleteTeam(tournamentId, teamId) {
  return adminFetch(`${API_BASE}/tournaments/${tournamentId}/teams/${teamId}`, {
    method: 'DELETE',
  }, "Fehler beim Löschen des Teams");
}

export async function uploadTeamsCsv(tournamentId, file) {
  const formData = new FormData();
  formData.append('file', file);
  return adminFetch(`${API_BASE}/tournaments/${tournamentId}/teams/csv`, {
    method: 'POST',
    body: formData,
  }, "Fehler beim CSV-Import");
}

export async function fetchRounds(tournamentId) {
  const res = await fetch(`${API_BASE}/tournaments/${tournamentId}/rounds`);
  if (!res.ok) throw new Error("Fehler beim Laden der Runden");
  return res.json();
}

export async function generateNextSwissRound(tournamentId) {
  return adminFetch(`${API_BASE}/tournaments/${tournamentId}/rounds/next-swiss`, {
    method: 'POST',
  }, "Fehler beim Erzeugen der nächsten Runde");
}

export async function startKoRound(tournamentId, teamCount = 4) {
  return adminFetch(`${API_BASE}/tournaments/${tournamentId}/rounds/start-ko?team_count=${teamCount}`, {
    method: 'POST',
  }, "Fehler beim Starten der KO-Runde");
}

export async function advanceKoRound(tournamentId) {
  return adminFetch(`${API_BASE}/tournaments/${tournamentId}/rounds/advance-ko`, {
    method: 'POST',
  }, "Fehler beim Weiterführen der KO-Runde");
}

export async function completeRound(roundId) {
  return adminFetch(`${API_BASE}/rounds/${roundId}/complete`, {
    method: 'POST',
  }, "Fehler beim Abschließen der Runde");
}

export async function deleteRound(roundId) {
  return adminFetch(`${API_BASE}/rounds/${roundId}`, {
    method: 'DELETE',
  }, "Fehler beim Löschen der Runde");
}

export async function swapPairings(roundId, matchId1, matchId2) {
  return adminFetch(`${API_BASE}/rounds/${roundId}/swap-pairings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ match_id_1: matchId1, match_id_2: matchId2 }),
  }, "Fehler beim Tauschen der Paarungen");
}

export async function fetchStandings(tournamentId) {
  const res = await fetch(`${API_BASE}/tournaments/${tournamentId}/standings`);
  if (!res.ok) throw new Error("Fehler beim Laden der Tabelle");
  return res.json();
}

export async function fetchPlacement(tournamentId) {
  const res = await fetch(`${API_BASE}/tournaments/${tournamentId}/placement`);
  if (!res.ok) throw new Error("Fehler beim Laden der Endplatzierung");
  return res.json();
}

// Who gets a certificate (Urkunde) for which place: { final, split, certificates }.
export async function fetchCertificates(tournamentId) {
  const res = await fetch(`${API_BASE}/tournaments/${tournamentId}/certificates`);
  if (!res.ok) throw new Error("Fehler beim Laden der Urkunden");
  return res.json();
}

export async function fetchMatch(matchId) {
  const res = await fetch(`${API_BASE}/matches/${matchId}`);
  if (!res.ok) throw new Error("Fehler beim Laden des Spiels");
  return res.json();
}


export async function submitGameResult(matchId, gameId, setsA, setsB) {
  return adminFetch(`${API_BASE}/matches/${matchId}/games/${gameId}/result`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sets_a: setsA, sets_b: setsB }),
  }, "Fehler beim Speichern des Ergebnisses");
}

// Matches of the open round of every running tournament, mixed, each with its tournament.
export async function fetchLiveMatches() {
  const res = await fetch(`${API_BASE}/matches/live`);
  if (!res.ok) throw new Error("Fehler beim Laden der Begegnungen");
  return res.json();
}

export async function fetchMonitorDashboard(tournamentId) {
  const res = await fetch(`${API_BASE}/monitors/${tournamentId}/dashboard`);
  if (!res.ok) throw new Error("Fehler beim Laden der Monitor-Daten");
  return res.json();
}

export async function fetchServerInfo() {
  const res = await fetch(`${API_BASE}/server/info`);
  if (!res.ok) throw new Error("Fehler beim Laden der Server-Adresse");
  return res.json();
}

// Running build: { version, sha, built_at } (see backend/app/version.py)
export async function fetchVersion() {
  const res = await fetch(`${API_BASE}/server/version`);
  if (!res.ok) throw new Error("Fehler beim Laden der Version");
  return res.json();
}
