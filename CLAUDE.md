# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Architecture decisions, requirements (laptop + own router on tournament day, one club) and what was deliberately left unchanged are in `docs/architecture.md` — read it before proposing stack, hosting or security changes.

## Running

- `./dev.sh` is for development: Vite dev with HMR on :5173 (proxies `/api` and `/ws` to :8000) and `uvicorn --reload` on :8000, which serves the prebuilt `frontend/dist`. Port 8000 only shows frontend changes after `npm run build` in `frontend/`.
- `./run.sh` is tournament mode: builds the frontend once and runs a single uvicorn on :8000 without `--reload` and without Vite. Don't add `--reload` back — a file save on tournament day would drop every WebSocket connection.
- Both scripts source `scripts/common.sh`, which installs deps only if `backend/venv` / `frontend/node_modules` are missing — after changing `backend/requirements.txt`, run `backend/venv/bin/pip install -r backend/requirements.txt` yourself.
- Server deployment (same pattern as teamtafel): push on `main` → staging, release-please release → production. `.github/workflows/deploy.yml` builds the image to GHCR and deploys `deploy/compose.yaml` over SSH behind the shared Traefik (network `proxy`). Details in `deploy/README.md`. `TT_ADMIN_PIN` is the one admin PIN for every tournament (default `admin123`).
- Backend imports are absolute (`backend.app...`): always run from the repo root with `PYTHONPATH=.`.
- Tests: `PYTHONPATH=. backend/venv/bin/pytest backend/tests/ -v`. The integration tests drop/recreate the real app DB (`tt_turnier.db` at repo root unless `DATABASE_URL` is set) — that's accepted, local data is disposable.
- Lint: `backend/venv/bin/ruff check .` (config in `ruff.toml`) and `npm run lint` in `frontend/` (ESLint 9 flat config). No formatter is configured.
- Frontend tests: `npm test` in `frontend/` (Vitest + jsdom + Testing Library; component tests mock `services/api.js` with `vi.mock`).
- E2E: `npm run test:e2e` in `frontend/` (Playwright, `e2e/`). Builds the frontend and starts its own uvicorn on :8001 with `e2e_turnier.db`, then plays two full 17-team tournaments through the UI (~3 min), a short QR-code scenario (monitor QR → start page → live scores in a phone viewport, result entry locked without the admin PIN), two tournaments in parallel (mixed result entry, monitor rotation, closing one), an Einzelturnier (created on the start page, one game per match, KO without doubles) and two Einzelturniere in parallel up to both finals (8+9 and 20+15 players, mixed result entry, ledger-checked tables, byes). `createTournament` in `e2e/support/tournament.js` closes the other running tournaments unless `parallel`. `E2E_SEED` replays a run (it also seeds the backend's `random` via `TT_RANDOM_SEED`). Selectors use roles/text plus a few `data-testid`s (`match-tile` with `data-tournament`, `active-round`, `tournament-card`, `monitor-rotation`, `monitor-qr` — the QR code carries the encoded link in `data-url`) — keep those when restyling. Output in `frontend/e2e-results/`.
- Coverage: add `--cov=backend/app --cov-report=term-missing` to the pytest command, `npm run test:coverage` in `frontend/`. CI fails below 95 % (backend) and the thresholds in `frontend/vite.config.js` — raise them when coverage goes up.
- CI (`.github/workflows/ci.yml`) runs backend lint+tests and frontend lint+tests+build on every PR; `main` requires both jobs to pass — work on a branch and open a PR.

## Constraints

- Python 3.15 everywhere (Dockerfile, CI, `backend/venv`; `scripts/common.sh` rebuilds an older venv). Existing code still uses `typing.Optional`/`List`; new code may use modern syntax.
- No migrations: the schema comes from `Base.metadata.create_all()` at startup, plus `add_missing_columns()` (`database.py`), which ALTERs a new column into an existing table — so a new column needs to be nullable or have a `server_default` (like `Tournament.is_singles`). Other changes (types, constraints) mean deleting `tt_turnier.db`. Older databases keep the unused `table_count`, `tables_per_match`, `admin_pin`, `current_round_number`, `ko_enabled`, `rounds.is_completed` and `table_number*` columns on purpose (`test_database_from_before_parallel_tournaments`).
- Several tournaments run at once (one per class, same hall; see `docs/architecture.md`). `Tournament.is_active` means "läuft", `False` is abgeschlossen (history). App holds the list (`GET /api/tournaments`) and the one picked in the navigation (`?turnier=<id>`, else the newest running). The Hallen-Monitor gets every running tournament and rotates; result entry (`GET /api/matches/live`) mixes the open rounds of all running tournaments. There are no tables: table numbers are written on the match sheet by hand, a match's running game is its first open one (`live_status.py`).
- Live updates (`frontend/src/hooks/useLiveEvents.js`): App reloads the tournaments on structural events (`TOURNAMENT_EVENTS`) and on every WebSocket (re)connect, and every view refetches because its loader is `useCallback(..., [tournament])` (or `[tournaments]`) — keep it that way, not `[tournament.id]`. Frequent events (`MATCH_EVENTS`, `TEAM_EVENTS`) reach views through `useLiveEvent(types, handler)`. No polling, no remounting views via `key`. Loaders guard against late answers for a previously picked tournament with `useLatestLoad` (`hooks/useLatestLoad.js`).
- Admin endpoints (anything the Turnierleitung does: settings, teams, rounds, KO) take `dependencies=[Depends(require_admin)]` from `backend/app/auth.py`, which checks the `X-Admin-Pin` header against `TT_ADMIN_PIN` (one PIN for every tournament, not stored in the DB); on the frontend they go through `adminFetch` in `api.js`. Result entry takes the admin PIN too (since 2026-10-26); there are no match or table PINs anymore. Wrong PINs (REST, PIN as MCP bearer, OAuth login form) count per client address (IPv6 per /64): 10 within 10 minutes → 429 until the oldest ages out, without checking the PIN; tests start unlocked via the autouse fixture in `conftest.py`.
- Routers must `await ws_manager.broadcast({"type": ..., "tournament_id": ...})` after mutations — frontend views (HallenMonitor, TableScorer, …) only refetch on these WebSocket events. A new event type must be added to one of the lists in `useLiveEvents.js`, or no view reacts to it.
- MCP server (`backend/app/mcp_server.py`, Streamable HTTP at `/mcp`, stateless JSON, started in the FastAPI lifespan): every request is authenticated by `mcp_auth.py`: an OAuth access token (the app is its own authorization server, login = admin PIN form at `/oauth/login`, tokens hashed in SQLite and bound to the admin PIN) or the PIN itself as bearer / `X-Admin-Pin`. Read tools take an optional `tournament_id` and otherwise answer for every running tournament. `enter_game_result` calls `match_flow.enter_game_result`, the same step as the REST route, so the WebSocket broadcast stays in one place. `TT_PUBLIC_URL` is the OAuth issuer. Tests: `backend/tests/test_mcp.py`, `test_mcp_auth.py`; they share the session-scoped `mcp_http` client because the lifespan may only start once.
- Spielform (`Tournament.is_singles`, set only at creation) lives behind `match_format.format_of(tournament)`: `TeamFormat` (2er-Teams) or `SinglesFormat` (Einzelturnier: a team is one player, `player2_name` is `""`, a match is one game whose `score_a/score_b` is its set count, standings count 1 point per win). It owns team validation, the game layout and labels, match scoring, bye and standings points and the CSV columns — branch on the format, not on `is_singles` (only the archive PDF layout still does). Frontend wording/columns via `src/lib/tournamentFormat.js` (`pairNames` hides the empty player 2).
- Match rules: Swiss rounds are 4 singles and may end 2:2 (draw). KO matches end at 3 wins; at 2:2 a deciding doubles (5th game) is added automatically. Only the final set count of each game is recorded (`POST .../games/{id}/result`, 0:0 resets) — no set or ball scores; `match_flow.recompute` recomputes the match from its games so corrections work both ways. The rules themselves live in `backend/app/match_rules.py` (pure, no DB), the game layout (positions from registration, no lineup step) in `match_sheet.py`, one match's life (open incl. bye, swap opponents, enter results) in `match_flow.py`, and the round lifecycle (Swiss, then KO start/advance, one open round at a time, no Swiss round or second KO start once KO began) in `progression.py`; routers only translate their `ValueError`s to 400 (`LookupError` to 404), commit and broadcast.
- KO: after the Halbfinale, `advance_ko` opens the Finale round with the final (`ko_slot` 1) and the Spiel um Platz 3 of the semifinal losers (`ko_slot` 2, `TeamMatch.ko_label`); nothing follows it. `placement.final_placement` gives the Endplatzierung (KO places first, then Swiss rank; `GET .../placement`, `.../export/placement-csv`).
- Round state has one source each: `Round.is_active` means open (`is_completed` is its negation), `Tournament.open_round`, `current_round_number` and `ko_enabled` are derived from the rounds. Standings: `swiss_system.compute_standings` is pure and ranks by points, Buchholz, Feinwertung (`fine_buchholz`, the opponents' Buchholz), set difference; matches against a withdrawn (deleted) team no longer count for anyone (Ruben, 2026-11-29).

## Conventions

- User-facing text (UI, API error messages) is German; identifiers and comments are English. Existing German domain names (`HallenMonitor`, KO stages "Viertelfinale"/"Halbfinale"/"Finale") stay as they are.
- Frontend is plain JSX + Tailwind, no router: navigation is the `currentTab` state in `App.jsx`. All HTTP calls go through `frontend/src/services/api.js`.
- Commits use conventional-commit prefixes (`feat:`, `fix:`, `chore:` …).

## Agent skills

### Issue tracker

Issues live in GitHub Issues on `ruben-sch/tt-hobbyturnier` (via `gh`). See `docs/agents/issue-tracker.md`.

### Triage labels

Default vocabulary: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` + `docs/adr/` at the repo root, plus `docs/architecture.md` for existing decisions. See `docs/agents/domain.md`.
