# Mutation testing

Coverage says which lines the tests run, mutation testing says whether they would notice
if a line were wrong. The tool changes the code in small ways (a `<` becomes `<=`, a `+`
becomes `-`, a `return x` becomes `return None` …), runs the tests against each change
("mutant") and reports the mutants no test failed on ("survived"). Same idea as
gremlins/go-mutesting in Go.

Both runs are local only, they are too slow for CI (about 35–45 min each for a full run
on 4 cores). Both are incremental: a second run only retests what changed.

## Backend: mutmut

```bash
backend/venv/bin/pip install mutmut          # not in requirements.txt, it's a dev tool
PYTHONPATH=. backend/venv/bin/mutmut run     # all of backend/app/
PYTHONPATH=. backend/venv/bin/mutmut run "backend.app.match_rules*"   # one module
backend/venv/bin/mutmut results              # list of surviving mutants
backend/venv/bin/mutmut show <mutant-name>   # the diff of one mutant
backend/venv/bin/mutmut browse               # TUI over all results
```

- Config: `[tool.mutmut]` in `pyproject.toml`. mutmut copies the code to `mutants/`
  (gitignored) and runs pytest there; it only runs the tests that cover the mutated
  function.
- `process_isolation = "spawn"`: every mutant gets a fresh worker process, and
  `backend/tests/conftest.py` gives each worker its own SQLite file (it sees
  `MUTANT_UNDER_TEST`), so parallel mutants don't share `tt_turnier.db`.
- mutmut runs the suite twice in its main process (stats, clean run), so the
  `mcp_http` fixture resets the MCP session manager before it starts the lifespan.

## Frontend: Stryker

```bash
cd frontend
npm run test:mutation                         # stryker run
npx stryker run --mutate src/lib/tournamentFormat.js   # one file
```

- Config: `frontend/stryker.config.mjs` (Vitest runner, same file scope as the coverage
  report, `perTest` coverage analysis).
- Report: `frontend/reports/mutation/mutation.html` (and `.json`), gitignored. The
  incremental state is `frontend/reports/stryker-incremental.json`.

## Reading the score

Mutation score = killed / (killed + survived + timeout + no coverage). Not every
survivor is a missing test: equivalent mutants (the change makes no observable
difference, e.g. in log text, `>=` vs `>` where both bounds can't occur) can't be
killed. Look at survivors in the domain modules first (`match_rules`, `swiss_system`,
`progression`, `match_flow`); a survivor in UI text or CSS classes is rarely worth a test.

## When to run

Not in CI, so it only happens when someone runs it:

- **Monthly** (there is a reminder on the 1st), and
- **before a release** and after larger changes to the domain modules or `mcp_auth`.

Run both, rerun mutmut's "suspicious" mutants on their own (`mutmut run <names>`; they
are mostly timeouts while the machine was busy, e.g. with Stryker in parallel), then add
a row to the history below. Backend score = killed / all mutants (`mutmut results --all true`),
frontend = Stryker's "% Mutation score total".

## Score history

| Date       | Commit    | Backend (mutmut)                       | Frontend (Stryker)   | Notes |
|------------|-----------|----------------------------------------|----------------------|-------|
| 2026-12-01 | `01b2fe0` | 96.9 % (2721/2808, 52 survived, 14 ?) | 67.6 % (680 survived)| First run. Gaps: `mcp_auth._load` token kind, `_issue` cleanup, `add_deciding_doubles`, `StandingsTable` |
| 2026-12-10 | `#49` | `mcp_auth` only: `_load`/`_issue` gaps closed | `StandingsTable` 47 % → 84 % | Partial runs; other modules unchanged |
| 2027-01-02 | `d1ab3d2` | 94.2 % (3375/3583, 166 survived, 16 ?) | 69.1 % (804 survived) | Release 1.9.0. New modules pull the backend down: `archive_pdf` 35, `participant_import` 28, `mcp_server` 14, `standings_csv_header` 14, `version` 11, `player_classes` 11 survivors. Frontend: `Certificates` 67 %; `AdminDashboard`, `HallenMonitor`, `TableScorer` 62–64 % |
| 2027-01-02 | (this PR) | `participant_import` + `player_classes`: 39 → 5 survived (435/442) | – | Remaining 5 are equivalent (e.g. a default never reached). Dropped the unreachable "vor- und nach" header check |
