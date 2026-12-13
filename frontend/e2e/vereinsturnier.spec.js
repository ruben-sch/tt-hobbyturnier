import { test, expect } from '@playwright/test';
import { createRng, resolveSeed } from './support/random.js';
import { ADMIN_PIN, TournamentDriver, createTournament } from './support/tournament.js';

// Vereinsturnier (mini-Meisterschaften, Jan 2027): one Einzelturnier for all minis, players
// imported from the registration form's Google Sheet (CSV download), a late registration by
// hand, a withdrawal after round 2, 5 Swiss rounds with a bye each round, Top 4 KO with
// Spiel um Platz 3, then the Endplatzierung and the export of the top 4 per Altersklasse/Geschlecht.

const SEED = resolveSeed();
const AGE_CLASSES = 'AK I: 2014-2015\nAK II: 2016-2017\nAK III: 2018-';
const SHEET = [
  'Zeitstempel,Vorname,Nachname,Geburtsdatum,Geschlecht,E-Mail der Eltern',
  '01.12.2026 18:01:12,Lena,Maier,24.03.2016,weiblich,eltern@example.org',
  '01.12.2026 18:05:40,Tim,Roth,02.11.2015,männlich,',
  '02.12.2026 07:12:03,Ole,Berg,05.05.2018,männlich,',
  '02.12.2026 09:30:00,Mia,Kurz,07.07.2017,weiblich,',
  '03.12.2026 12:00:00,Paul,Fink,11.01.2014,männlich,',
  '03.12.2026 12:10:00,Ida,Sommer,30.09.2015,weiblich,',
  '04.12.2026 16:45:00,Ben,Adler,19.04.2016,männlich,',
  '05.12.2026 20:20:00,Emma,Lang,02.02.2018,weiblich,',
  '06.12.2026 08:00:00,Noah,Vogel,15.06.2017,männlich,',
  '06.12.2026 10:00:00,Lea,Busch,12.12.2014,weiblich,',
  // Registered twice in the form: imported once
  '06.12.2026 10:05:00,Lea,Busch,12.12.2014,weiblich,',
].join('\n');
const LATE = { name: 'Finn Wolf', birth: '2016-08-20', gender: 'm' };
const WITHDRAWN = 'Ole Berg';
const SWISS_ROUNDS = 5;
const pairKey = (a, b) => [a, b].sort().join(' – ');

test('Vereinsturnier Minis: Sheet-Import, Nachmeldung, Abmeldung, Top 4 mit Spiel um Platz 3, Export je Klasse',
  async ({ page, request }, testInfo) => {
    testInfo.annotations.push({ type: 'seed', description: `E2E_SEED=${SEED}` });
    const tournament = await createTournament(request, {
      name: `mini-Meisterschaften #${SEED}`, is_singles: true, best_of_sets: 5,
      swiss_rounds_count: SWISS_ROUNDS, age_classes: AGE_CLASSES,
    });
    const rng = createRng(SEED + 2027);
    const driver = new TournamentDriver(page, rng, testInfo);
    await driver.open();
    await driver.unlockAdmin();
    const players = () => page.getByRole('button', { name: /^Spieler \(\d+\)$/ });

    await test.step('Import aus dem Anmelde-Sheet, Dublette übersprungen', async () => {
      await players().click();
      await page.locator('input[type="file"]').setInputFiles({
        name: 'Anmeldung mini-Meisterschaften.csv', mimeType: 'text/csv', buffer: Buffer.from(SHEET),
      });
      await expect(players()).toHaveText('Spieler (10)');
      // The import reports its result in an alert
      expect(driver.problems).toEqual(['alert: 10 Spieler erfolgreich importiert, 1 bereits vorhanden']);
      driver.problems.length = 0;
      const lena = page.getByRole('row', { name: /Lena Maier/ });
      await expect(lena).toContainText('24.03.2016');
      await expect(lena).toContainText('weiblich');
    });

    await test.step('Nachmeldung vor Ort mit Geburtsdatum und Geschlecht', async () => {
      await page.getByPlaceholder('Vor- und Nachname').fill(LATE.name);
      await page.getByLabel('Geburtsdatum (optional)').fill(LATE.birth);
      await page.getByLabel('Geschlecht (optional)').selectOption(LATE.gender);
      await page.getByRole('button', { name: 'Spieler hinzufügen' }).click();
      await expect(players()).toHaveText('Spieler (11)');
      await expect(page.getByRole('row', { name: new RegExp(LATE.name) })).toContainText('20.08.2016');
      driver.expectNoProblems();
    });

    const played = new Set();
    const byes = new Set();
    let active = 11;
    for (let round = 1; round <= SWISS_ROUNDS; round += 1) {
      await test.step(`Runde ${round} (Schweizer System), ${active} Spieler`, async () => {
        await driver.drawSwissRound(round);
        const results = await playSingles(driver, rng, Math.floor(active / 2));
        for (const { a, b } of results) {
          expect(played.has(pairKey(a, b)), `wiederholte Paarung ${a} – ${b}`).toBe(false);
          played.add(pairKey(a, b));
        }
        const rounds = await (await request.get(`/api/tournaments/${tournament.id}/rounds`)).json();
        const bye = rounds[round - 1].team_matches.filter((m) => m.is_bye).map((m) => m.team_a.name);
        expect(bye, `Freilos in Runde ${round}`).toHaveLength(active % 2);
        for (const name of bye) {
          expect(byes.has(name), `${name} hat zweimal ein Freilos`).toBe(false);
          byes.add(name);
        }
        await driver.completeRound(round);
      });

      if (round === 2) {
        await test.step(`Abmeldung von ${WITHDRAWN} nach Runde 2`, async () => {
          await driver.goto('Turnierleitung');
          await players().click();
          await page.getByRole('button', { name: `${WITHDRAWN} entfernen` }).click();
          await expect(players()).toHaveText('Spieler (10)');
          active = 10;
          driver.expectNoProblems();
        });
      }
    }

    await test.step('Tabelle: Siege, Buchholz, Feinwertung, Satzdifferenz', async () => {
      await driver.goto('Tabelle');
      await expect(page.getByRole('columnheader', { name: 'Feinwertung' })).toBeVisible();
      const res = await request.get(`/api/tournaments/${tournament.id}/standings`);
      const rows = await res.json();
      expect(rows.map((r) => r.team_name)).not.toContain(WITHDRAWN);
      const key = (r) => [r.game_points, r.buchholz, r.fine_buchholz, r.set_diff];
      rows.slice(1).forEach((row, i) => {
        const [p, c] = [key(rows[i]), key(row)];
        const k = p.findIndex((v, j) => v !== c[j]);
        expect(k === -1 || p[k] > c[k], `Sortierung Platz ${i + 1} vor ${i + 2}`).toBe(true);
      });
    });

    const seeds = (await (await request.get(`/api/tournaments/${tournament.id}/standings`)).json())
      .map((r) => r.team_name);
    let semis;
    await test.step('Halbfinale 1–4 und 2–3', async () => {
      await driver.startKo(4);
      semis = await playSingles(driver, rng, 2);
      expect(semis.map((m) => pairKey(m.a, m.b)).sort())
        .toEqual([pairKey(seeds[0], seeds[3]), pairKey(seeds[1], seeds[2])].sort());
      await driver.completeRound(SWISS_ROUNDS + 1);
    });

    let finalRound;
    await test.step('Finale und Spiel um Platz 3', async () => {
      await driver.advanceKo('Finale');
      const winners = semis.map((m) => m.winner);
      const losers = semis.map((m) => (m.winner === m.a ? m.b : m.a));
      finalRound = await playSingles(driver, rng, 2);
      expect(finalRound.map((m) => pairKey(m.a, m.b)).sort())
        .toEqual([pairKey(...winners), pairKey(...losers)].sort());
      await driver.completeRound(SWISS_ROUNDS + 2);

      await driver.goto('KO-Baum');
      await expect(page.getByText('Spiel um Platz 3', { exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: /Folgerunde starten/ })).toHaveCount(0);
      await driver.screenshot('vereinsturnier-ko-baum');
    });

    await test.step('Endplatzierung und Export Top 4 je Klasse', async () => {
      const winners = semis.map((m) => m.winner);
      const final = finalRound.find((m) => pairKey(m.a, m.b) === pairKey(...winners));
      const third = finalRound.find((m) => m !== final);
      const expectedTop4 = [
        final.winner, final.winner === final.a ? final.b : final.a,
        third.winner, third.winner === third.a ? third.b : third.a,
      ];

      await driver.goto('Tabelle');
      const section = page.getByRole('region', { name: 'Endplatzierung' });
      await expect(section.getByRole('listitem')).toHaveText(expectedTop4.map((name, i) => `${i + 1}.${name}`));
      await driver.screenshot('vereinsturnier-endplatzierung');

      const placement = await (await request.get(`/api/tournaments/${tournament.id}/placement`)).json();
      expect(placement.map((p) => p.team_name).slice(0, 4)).toEqual(expectedTop4);
      expect(placement).toHaveLength(10);

      const download = page.waitForEvent('popup');
      await page.getByRole('button', { name: 'Top 4 je Klasse' }).click();
      await (await download).close();

      const csv = (await (await request.get(`/api/tournaments/${tournament.id}/export/class-placement-csv`, {
        headers: { 'X-Admin-Pin': ADMIN_PIN },
      })).text()).replace(/^\uFEFF/, '').trim().split(/\r?\n/);
      expect(csv[0]).toBe('Klasse;Platz in Klasse;Name;Geburtsdatum;Geschlecht;Gesamtplatz');
      const rows = csv.slice(1).map((line) => line.split(';'));
      // Every class keeps the order of the Endplatzierung and holds at most 4 players
      const byClass = Map.groupBy(rows, (r) => r[0]);
      for (const [name, list] of byClass) {
        expect(list.length, name).toBeLessThanOrEqual(4);
        expect(list.map((r) => Number(r[1])), name).toEqual(list.map((_, i) => i + 1));
        const overall = list.map((r) => Number(r[5]));
        expect(overall, name).toEqual([...overall].sort((x, y) => x - y));
      }
      expect([...byClass.keys()]).toEqual([
        'AK I männlich', 'AK I weiblich', 'AK II männlich', 'AK II weiblich', 'AK III weiblich',
      ]);
      expect(rows.find((r) => r[2] === LATE.name).slice(3, 5)).toEqual(['20.08.2016', 'm']);
      driver.expectNoProblems();
    });

    await test.step('Urkunden: Platz 1–4 je Klasse, ein A4-Blatt pro Urkunde', async () => {
      const csv = (await (await request.get(`/api/tournaments/${tournament.id}/export/class-placement-csv`)).text())
        .replace(/^\uFEFF/, '').trim().split(/\r?\n/).slice(1).map((line) => line.split(';'));

      await driver.goto('Tabelle');
      await page.getByRole('button', { name: 'Urkunden drucken' }).click();
      const sheets = page.getByTestId('certificate-sheet');
      await expect(sheets).toHaveCount(csv.length);
      const [klasse, place, name] = csv[0];
      await expect(sheets.first().locator('.urk-field')).toHaveText([
        `${tournament.name} · ${klasse}`, name, `${place}. Platz`, /^\d{1,2}\. \S+ \d{4}$/,
      ]);
      // 210 x 297 mm at 96 dpi
      const box = await sheets.first().boundingBox();
      expect(Math.round(box.width)).toBe(794);
      expect(Math.round(box.height)).toBe(1123);
      await driver.screenshot('vereinsturnier-urkunden');

      await page.getByRole('checkbox', { name: /Alle Teilnehmer/ }).check();
      await expect(sheets).toHaveCount(10);
      await expect(page.getByRole('button', { name: '10 Urkunden drucken' })).toBeEnabled();
      driver.expectNoProblems();
    });
  });

// Plays every open match of the running round in "Ergebniseingabe" with random set counts
// (3 Gewinnsätze). Returns [{ a, b, winner }].
async function playSingles(driver, rng, count) {
  const page = driver.page;
  await driver.goto('Ergebniseingabe');
  const open = page.locator('[data-testid="match-tile"][data-active="true"]');
  const results = [];
  for (let remaining = count; remaining > 0; remaining -= 1) {
    await expect(open).toHaveCount(remaining);
    await open.first().click();
    await expect(page.getByText('Gesamtstand')).toBeVisible();
    const headings = page.getByRole('heading', { level: 3 });
    const a = (await headings.nth(0).textContent()).trim();
    const b = (await headings.nth(1).textContent()).trim();
    const lost = rng.int(0, 2);
    const sets = rng.chance(0.5) ? [3, lost] : [lost, 3];
    await page.getByRole('button', { name: `${sets[0]}:${sets[1]}`, exact: true }).click();
    await expect(page.getByText('Beendet', { exact: true })).toBeVisible();
    results.push({ a, b, winner: sets[0] > sets[1] ? a : b });
    await page.getByRole('button', { name: 'Begegnungsauswahl' }).click();
  }
  await expect(open).toHaveCount(0);
  driver.expectNoProblems();
  return results;
}
