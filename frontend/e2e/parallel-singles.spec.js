import { test, expect } from '@playwright/test';
import { createRng, generateTeams, randomGameResult, resolveSeed } from './support/random.js';
import { TournamentDriver, closeRunningTournaments, createTournament } from './support/tournament.js';

// Two Einzelturniere running at once in the same hall, 8 to 20 players each, played
// through the UI up to the final: every Swiss round of both is drawn, the result entry
// mixes their matches (entered in random order across both), and after every round each
// table is checked against a ledger. Odd player counts get one bye per round, never twice
// for the same player; no pairing repeats; the KO brackets follow the final tables.

const SEED = resolveSeed();

const SCENARIOS = [
  {
    title: '8 und 9 Spieler',
    tournaments: [
      { label: 'Damen', players: 8, bestOf: 5, swissRounds: 4, ko: 4 },
      { label: 'Herren', players: 9, bestOf: 3, swissRounds: 4, ko: 4 },
    ],
  },
  {
    title: '20 und 15 Spieler',
    tournaments: [
      { label: 'Jugend', players: 20, bestOf: 3, swissRounds: 5, ko: 8 },
      { label: 'Senioren', players: 15, bestOf: 5, swissRounds: 5, ko: 4 },
    ],
  },
];

const pairKey = (a, b) => [a, b].sort().join(' – ');

// Expected Einzelturnier standings: a win is 1 point, a bye a win without losing a set,
// Buchholz the opponents' wins. Mirrors swiss_system.compute_standings with SinglesFormat.
class SinglesLedger {
  constructor(names, setsToWin) {
    this.setsToWin = setsToWin;
    this.rows = new Map(names.map((name) => [name, {
      played: 0, won: 0, lost: 0, setsWon: 0, setsLost: 0, opponents: [], byes: 0,
    }]));
  }

  row(name) {
    const row = this.rows.get(name);
    if (!row) throw new Error(`Unbekannter Spieler in der UI: ${name}`);
    return row;
  }

  addBye(name) {
    const r = this.row(name);
    r.played += 1; r.won += 1; r.setsWon += this.setsToWin; r.byes += 1;
  }

  addMatch(a, b, [setsA, setsB]) {
    const ra = this.row(a);
    const rb = this.row(b);
    ra.played += 1; rb.played += 1;
    ra.opponents.push(b); rb.opponents.push(a);
    ra.setsWon += setsA; ra.setsLost += setsB;
    rb.setsWon += setsB; rb.setsLost += setsA;
    if (setsA > setsB) { ra.won += 1; rb.lost += 1; } else { rb.won += 1; ra.lost += 1; }
  }

  hasPlayed(a, b) {
    return this.row(a).opponents.includes(b);
  }

  buchholz(name) {
    return this.row(name).opponents.reduce((sum, o) => sum + this.row(o).won, 0);
  }

  expected(name) {
    const r = this.row(name);
    return {
      played: r.played, won: r.won, lost: r.lost, points: r.won,
      buchholz: this.buchholz(name),
      fineBuchholz: r.opponents.reduce((sum, o) => sum + this.buchholz(o), 0),
      setsWon: r.setsWon, setsLost: r.setsLost, setDiff: r.setsWon - r.setsLost,
    };
  }
}

// One Einzelturnier of the scenario: its API record, players, ledger and RNG.
async function setupTournament(request, spec, index) {
  const rng = createRng(SEED + 1000 * (index + 1) + spec.players);
  const tournament = await createTournament(request, {
    name: `${spec.label} Einzel #${SEED}`,
    is_singles: true,
    best_of_sets: spec.bestOf,
    swiss_rounds_count: spec.swissRounds,
  }, { parallel: true });
  const names = generateTeams(rng, spec.players).map((t) => t.player1);
  for (const name of names) {
    const res = await request.post(`/api/tournaments/${tournament.id}/teams`, {
      headers: { 'X-Admin-Pin': 'admin123' },
      data: { name, player1_name: name, player2_name: '' },
    });
    expect(res.ok(), await res.text()).toBeTruthy();
  }
  const setsToWin = spec.bestOf === 3 ? 2 : 3;
  return { spec, tournament, names, setsToWin, ledger: new SinglesLedger(names, setsToWin) };
}

async function selectTournament(page, t) {
  await page.getByRole('combobox', { name: 'Turnier wählen' }).selectOption(String(t.tournament.id));
}

// Enters every open match of both tournaments in "Ergebniseingabe", picking a random
// open tile each time so the two tournaments interleave. Returns per tournament id
// the played matches as { a, b, sets, winner }.
async function playMixed(driver, rng, entries) {
  const page = driver.page;
  await driver.goto('Ergebniseingabe');
  const open = page.locator('[data-testid="match-tile"][data-active="true"]');
  const byName = new Map(entries.map((e) => [e.t.tournament.name, e]));
  const played = new Map(entries.map((e) => [e.t.tournament.id, []]));
  const total = entries.reduce((sum, e) => sum + e.matches, 0);

  for (const e of entries) {
    await expect(page.locator(`[data-testid="match-tile"][data-active="true"][data-tournament="${e.t.tournament.name}"]`))
      .toHaveCount(e.matches);
  }
  for (let remaining = total; remaining > 0; remaining -= 1) {
    await expect(open).toHaveCount(remaining);
    const tile = open.nth(rng.int(0, remaining - 1));
    const { t } = byName.get(await tile.getAttribute('data-tournament'));
    await tile.click();

    await expect(page.getByText('Gesamtstand')).toBeVisible();
    const headings = page.getByRole('heading', { level: 3 });
    const a = (await headings.nth(0).textContent()).trim();
    const b = (await headings.nth(1).textContent()).trim();
    // An Einzelturnier match is one game; its buttons follow the tournament's Gewinnsätze.
    await expect(page.getByRole('button', { name: /^Spiel \d/ })).toHaveCount(1);
    await expect(page.getByRole('button', { name: /Doppel/ })).toHaveCount(0);
    if (t.setsToWin === 2) await expect(page.getByRole('button', { name: '3:1', exact: true })).toHaveCount(0);
    const sets = randomGameResult(rng, t.setsToWin);
    await page.getByRole('button', { name: `${sets[0]}:${sets[1]}`, exact: true }).click();
    await expect(page.getByText('Beendet', { exact: true })).toBeVisible();
    await expect(page.getByText(`${sets[0]} : ${sets[1]}`, { exact: true }).first()).toBeVisible();
    played.get(t.tournament.id).push({ a, b, sets, winner: sets[0] > sets[1] ? a : b });
    await page.getByRole('button', { name: 'Begegnungsauswahl' }).click();
  }
  await expect(open).toHaveCount(0);
  driver.expectNoProblems();
  return played;
}

// The "Tabelle" of an Einzelturnier: Platz, Spieler, Spiele, S - N, Siege, Buchholz, Feinwertung, Sätze.
async function readSinglesStandings(driver, t) {
  const page = driver.page;
  await selectTournament(page, t);
  await driver.goto('Tabelle');
  await expect(page.getByRole('columnheader', { name: 'Siege' })).toBeVisible();
  const rows = page.locator('tbody tr');
  await expect(rows).toHaveCount(t.names.length);
  return (await rows.evaluateAll((trs) => trs.map((tr) => [...tr.cells].map((td) => td.textContent.trim()))))
    .map((cells) => {
      const [won, lost] = cells[3].split('-').map((x) => Number(x.trim()));
      const sets = cells[7].match(/^(\d+)\s*:\s*(\d+)\s*\(([+-]?\d+)\)$/);
      return {
        rank: Number(cells[0]), name: cells[1], played: Number(cells[2]), won, lost,
        points: Number(cells[4]), buchholz: Number(cells[5]), fineBuchholz: Number(cells[6]),
        setsWon: Number(sets[1]), setsLost: Number(sets[2]), setDiff: Number(sets[3]),
      };
    });
}

async function expectStandings(driver, t, label) {
  const standings = await readSinglesStandings(driver, t);
  for (const { rank, name, ...actual } of standings) {
    void rank;
    expect(actual, `${t.tournament.name}: Tabellenzeile ${name} nach ${label}`).toEqual(t.ledger.expected(name));
  }
  standings.forEach((row, i) => {
    expect(row.rank).toBe(i + 1);
    if (i === 0) return;
    const ordered = sortedBefore(standings[i - 1], row);
    expect(ordered, `${t.tournament.name}: Sortierung Platz ${i} vor ${i + 1}`).toBe(true);
  });
  return standings;
}

// KO seeding: Top 4 → 1–4, 2–3; Top 8 → 1–8, 4–5, 2–7, 3–6.
const SEEDING = { 4: [[1, 4], [2, 3]], 8: [[1, 8], [4, 5], [2, 7], [3, 6]] };
const FIRST_STAGE = { 4: 'Halbfinale', 8: 'Viertelfinale' };
const NEXT_STAGE = { Viertelfinale: 'Halbfinale', Halbfinale: 'Finale' };

for (const scenario of SCENARIOS) {
  test(`Zwei Einzelturniere parallel: ${scenario.title}, Schweizer System und KO`, async ({ page, request }, testInfo) => {
    testInfo.annotations.push({ type: 'seed', description: `E2E_SEED=${SEED}` });
    await closeRunningTournaments(request);
    const ts = [];
    for (const [i, spec] of scenario.tournaments.entries()) ts.push(await setupTournament(request, spec, i));
    const rng = createRng(SEED + scenario.title.length * 7919);
    const driver = new TournamentDriver(page, rng, testInfo);
    await driver.open();
    await driver.unlockAdmin();
    const prefix = scenario.tournaments.map((s) => s.players).join('-');

    await test.step('Startseite listet beide Einzelturniere', async () => {
      await driver.goto('Turniere');
      const cards = page.getByTestId('tournament-card');
      await expect(cards).toHaveCount(2);
      for (const t of ts) {
        await expect(cards.filter({ hasText: t.tournament.name })).toContainText(`Einzel · ${t.setsToWin} Gewinnsätze`);
      }
    });

    const rounds = Math.max(...ts.map((t) => t.spec.swissRounds));
    for (let round = 1; round <= rounds; round += 1) {
      await test.step(`Runde ${round} (Schweizer System) in beiden Turnieren`, async () => {
        const playing = ts.filter((t) => round <= t.spec.swissRounds);
        for (const t of playing) {
          await selectTournament(page, t);
          await driver.drawSwissRound(round);
        }
        const played = await playMixed(driver, rng,
          playing.map((t) => ({ t, matches: Math.floor(t.names.length / 2) })));

        for (const t of playing) {
          const seen = new Set();
          for (const { a, b, sets } of played.get(t.tournament.id)) {
            expect(ledgerHas(t, a) && ledgerHas(t, b), `${a} – ${b} gehört nicht zu ${t.tournament.name}`).toBe(true);
            expect(t.ledger.hasPlayed(a, b), `${t.tournament.name}: wiederholte Paarung ${a} – ${b}`).toBe(false);
            for (const name of [a, b]) {
              expect(seen.has(name), `${t.tournament.name}: ${name} spielt zweimal in Runde ${round}`).toBe(false);
              seen.add(name);
            }
            t.ledger.addMatch(a, b, sets);
          }
          const byes = t.names.filter((name) => !seen.has(name));
          expect(byes, `${t.tournament.name}: Freilos in Runde ${round}`).toHaveLength(t.names.length % 2);
          for (const name of byes) {
            expect(t.ledger.row(name).byes, `${t.tournament.name}: ${name} hat zweimal ein Freilos`).toBe(0);
            t.ledger.addBye(name);
          }
        }
        for (const t of playing) {
          await selectTournament(page, t);
          await driver.completeRound(round);
          await expectStandings(driver, t, `Runde ${round}`);
        }
        await driver.screenshot(`einzel-parallel-${prefix}-runde-${round}`);
      });
    }

    await test.step('Hallen-Monitor wechselt zwischen beiden Einzelturnieren', async () => {
      await driver.goto('Hallen-Monitor');
      await page.getByRole('combobox', { name: 'Turnier wählen' }).selectOption('alle');
      await expect(page.getByTestId('monitor-rotation')).toContainText('/2');
      const heading = page.getByRole('heading', { level: 1 });
      const first = await heading.textContent();
      await expect(heading).not.toHaveText(first, { timeout: 20_000 });
    });

    // KO in both, stage by stage in parallel, up to both finals.
    const ko = new Map();
    for (const t of ts) {
      const standings = await readSinglesStandings(driver, t);
      const seed = (rank) => standings[rank - 1].name;
      ko.set(t.tournament.id, { stage: FIRST_STAGE[t.spec.ko], pairs: SEEDING[t.spec.ko].map(([x, y]) => [seed(x), seed(y)]) });
    }
    let round = rounds;
    while (ts.some((t) => ko.get(t.tournament.id).pairs.length > 0)) {
      round += 1;
      const playing = ts.filter((t) => ko.get(t.tournament.id).pairs.length > 0);
      const stages = playing.map((t) => `${t.tournament.name}: ${ko.get(t.tournament.id).stage}`).join(', ');
      await test.step(`KO ${stages}`, async () => {
        for (const t of playing) {
          const state = ko.get(t.tournament.id);
          await selectTournament(page, t);
          if (state.stage === FIRST_STAGE[t.spec.ko]) await driver.startKo(t.spec.ko);
          else await driver.advanceKo(state.stage);
        }
        const played = await playMixed(driver, rng,
          playing.map((t) => ({ t, matches: ko.get(t.tournament.id).pairs.length })));

        for (const t of playing) {
          const state = ko.get(t.tournament.id);
          const results = played.get(t.tournament.id);
          expect(results.map((m) => pairKey(m.a, m.b)).sort(), `${t.tournament.name}: ${state.stage}`)
            .toEqual(state.pairs.map(([a, b]) => pairKey(a, b)).sort());
          const winnerOf = ([a, b]) => results.find((m) => pairKey(m.a, m.b) === pairKey(a, b)).winner;
          const winners = state.pairs.map(winnerOf);

          await selectTournament(page, t);
          await driver.completeRound(round - (rounds - t.spec.swissRounds));
          await driver.screenshotBracket(`einzel-parallel-${prefix}-${t.spec.label.toLowerCase()}-${state.stage.toLowerCase()}`, state.stage);
          // KO matches don't count for the Swiss table.
          await expectStandings(driver, t, state.stage);

          if (state.stage === 'Finale') {
            testInfo.annotations.push({ type: `Sieger ${t.tournament.name}`, description: winners[0] });
            ko.set(t.tournament.id, { stage: null, pairs: [] });
          } else {
            const next = [];
            for (let i = 0; i < winners.length; i += 2) next.push([winners[i], winners[i + 1]]);
            if (NEXT_STAGE[state.stage] === 'Finale') {
              // The semifinal losers play for place 3 in the Finale round
              next.push(state.pairs.map(([a, b], i) => (winners[i] === a ? b : a)));
            }
            ko.set(t.tournament.id, { stage: NEXT_STAGE[state.stage], pairs: next });
          }
        }
      });
    }
    driver.expectNoProblems();
  });
}

// Sorted by wins, then Buchholz, then Feinwertung, then set difference (ties allowed).
function sortedBefore(prev, row) {
  const key = (r) => [r.points, r.buchholz, r.fineBuchholz, r.setDiff];
  const [p, c] = [key(prev), key(row)];
  const i = p.findIndex((v, k) => v !== c[k]);
  return i === -1 || p[i] > c[i];
}

function ledgerHas(t, name) {
  return t.ledger.rows.has(name);
}
