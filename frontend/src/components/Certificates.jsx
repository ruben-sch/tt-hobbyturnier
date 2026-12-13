import React, { useState, useEffect, useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { ArrowLeft, Plus, Printer, Trash2, Upload } from 'lucide-react';
import { fetchCertificates } from '../services/api';
import { useLiveEvent, MATCH_EVENTS, TEAM_EVENTS } from '../hooks/useLiveEvents';
import { useLatestLoad } from '../hooks/useLatestLoad';
import {
  MAX_PT, certificateTexts, fitText, germanDate, loadOffset, parseCertificateCsv, saveOffset,
} from '../lib/certificates';
import logo from '../assets/urkunde/logo-sfg.png';
import './Certificates.css';

const FIELDS = [
  ['turnier', 'Turnier'],
  ['name', 'Name'],
  ['platz', 'Platz'],
  ['datum', 'Datum'],
];
const FOOTER = 'Sportfreunde Gechingen · Abteilung Tischtennis';

// The sheets print without page margins; the rest of the app keeps its 10 mm (index.css).
const PAGE_STYLE = '@media print { @page { size: A4 portrait; margin: 0; } }';

function usePrintPageStyle() {
  useEffect(() => {
    const style = document.createElement('style');
    style.textContent = PAGE_STYLE;
    document.head.appendChild(style);
    return () => style.remove();
  }, []);
}

// The preprinted design (Vordruck), from the reference urkunde.html. Only shown faintly on
// screen and in the Probedruck: the real sheets come from the print shop.
function Vordruck({ clipId }) {
  return (
    <div className="urk-layer urk-pre" aria-hidden="true">
      <div className="urk-abs urk-hair" />
      <svg className="urk-abs urk-deco" viewBox="0 0 210 297">
        <defs><clipPath id={clipId}><rect x="10" y="10" width="190" height="277" /></clipPath></defs>
        <g clipPath={`url(#${clipId})`}>
          <polygon points="150,10 166,10 200,44 200,60" fill="#1fa84f" />
          <polygon points="170,10 176,10 200,34 200,40" fill="#1b1b1b" />
          <polygon points="180,10 183,10 200,27 200,30" fill="#e2322f" />
          <polygon points="10,257 10,269 28,287 40,287" fill="#1fa84f" />
          <polygon points="10,272 10,276 21,287 25,287" fill="#1b1b1b" />
          <polygon points="10,279 10,281 16,287 18,287" fill="#e2322f" />
          <g transform="translate(168 212)" fill="none" stroke="#ececec">
            <circle r="44" strokeWidth="1.6" />
            <path d="M-30 -14 A33 33 0 0 1 -12 -30" strokeWidth="1.2" strokeLinecap="round" />
          </g>
        </g>
        <path d="M146 98 C 152 50, 166 42, 178.5 70.5" fill="none" stroke="#1fa84f" strokeWidth=".6" strokeDasharray="1.6 1.8" strokeLinecap="round" />
        <circle cx="146" cy="98" r=".9" fill="#1fa84f" />
        <g transform="translate(180.5 75)">
          <circle r="4.2" fill="#fff" stroke="#1b1b1b" strokeWidth=".6" />
          <path d="M-2.2 -2.1 a3 3 0 0 1 2.4 -1" fill="none" stroke="#1b1b1b" strokeWidth=".4" strokeLinecap="round" />
        </g>
      </svg>
      <img className="urk-abs urk-logo" src={logo} alt="" />
      <div className="urk-abs urk-over">TISCHTENNIS</div>
      <div className="urk-abs urk-title">URKUNDE</div>
      <div className="urk-abs urk-accent" style={{ top: '104mm', height: '96mm' }} />
      <div className="urk-abs urk-label" style={{ top: '104mm' }}>Turnier</div>
      <div className="urk-abs urk-rule" style={{ left: '28mm', width: '154mm', top: '123mm' }} />
      <div className="urk-abs urk-label" style={{ top: '132mm' }}>Glückwunsch an</div>
      <div className="urk-abs urk-rule" style={{ left: '28mm', width: '154mm', top: '158mm' }} />
      <div className="urk-abs urk-label" style={{ top: '166mm' }}>Platzierung</div>
      <div className="urk-abs urk-rule" style={{ left: '28mm', width: '154mm', top: '199mm' }} />
      <div className="urk-abs urk-rule" style={{ left: '28mm', width: '62mm', top: '252mm' }} />
      <div className="urk-abs urk-caption" style={{ left: '28mm', top: '254mm' }}>Datum</div>
      <div className="urk-abs urk-rule" style={{ left: '110mm', width: '72mm', top: '252mm' }} />
      <div className="urk-abs urk-caption" style={{ left: '110mm', top: '254mm' }}>Turnierleitung</div>
      <div className="urk-abs urk-footer">{FOOTER}</div>
    </div>
  );
}

function Sheet({ texts, offset, index }) {
  return (
    <div className="urk-sheet" data-testid="certificate-sheet">
      <Vordruck clipId={`urk-frame-${index}`} />
      <div className="urk-layer urk-fill" style={{ transform: `translate(${offset.dx}mm, ${offset.dy}mm)` }}>
        {FIELDS.map(([key]) => (
          <div key={key} className={`urk-abs urk-field urk-f-${key}`} data-max-pt={MAX_PT[key]}>
            {texts[key]}
          </div>
        ))}
      </div>
    </div>
  );
}

// Urkunden for one tournament: places 1-4 (per Altersklasse/Geschlecht if the tournament has
// classes) or everyone, every text editable before printing, printed onto preprinted sheets.
export default function Certificates({ tournament, onBack }) {
  const [data, setData] = useState(null);
  const [tournamentName, setTournamentName] = useState(tournament?.name || '');
  const [date, setDate] = useState(() => germanDate(new Date()));
  const [everyone, setEveryone] = useState(false);
  const [participationFromFive, setParticipationFromFive] = useState(false);
  const [edits, setEdits] = useState({});       // key -> { field: text }
  const [unchecked, setUnchecked] = useState({}); // key -> true when deselected
  const [csvRows, setCsvRows] = useState(null);
  const [manualKeys, setManualKeys] = useState([]); // individual certificates typed in by hand
  const nextManual = useRef(1);
  const [probe, setProbe] = useState(false);
  const [ghost, setGhost] = useState(true);
  const [placeColor, setPlaceColor] = useState('#1b1b1b');
  const [offset, setOffset] = useState(() => loadOffset());
  const pagesRef = useRef(null);

  usePrintPageStyle();

  const beginLoad = useLatestLoad();
  const load = useCallback(async () => {
    const isLatest = beginLoad();
    try {
      const result = await fetchCertificates(tournament.id);
      if (isLatest()) setData(result);
    } catch (e) {
      console.error(e);
    }
  }, [tournament, beginLoad]);

  useEffect(() => {
    if (tournament?.id) load();
  }, [tournament, load]);

  // Another tournament picked: start over with its name and list.
  useEffect(() => {
    setTournamentName(tournament?.name || '');
    setEdits({});
    setUnchecked({});
    setCsvRows(null);
    setManualKeys([]);
  }, [tournament?.id, tournament?.name]);

  useLiveEvent([...MATCH_EVENTS, ...TEAM_EVENTS], load);

  const rows = useMemo(() => {
    const defaults = { tournamentName, date, participationFromFive };
    const base = csvRows
      ? csvRows.map((r, i) => ({
        key: `csv-${i}`,
        texts: { turnier: r.turnier || tournamentName, name: r.name, platz: r.platz, datum: r.datum || date },
      }))
      : (data?.certificates || [])
        .filter((c) => everyone || c.preselected)
        .map((c) => ({ key: c.key, texts: certificateTexts(c, defaults) }));
    const manual = manualKeys.map((key) => ({
      key, manual: true, texts: { turnier: tournamentName, name: '', platz: '', datum: date },
    }));
    return [...base, ...manual].map((r) => ({
      ...r,
      texts: { ...r.texts, ...edits[r.key] },
      selected: !unchecked[r.key],
    }));
  }, [csvRows, manualKeys, data, everyone, tournamentName, date, participationFromFive, edits, unchecked]);

  const printed = rows.filter((r) => r.selected);

  const editText = (key, field, value) =>
    setEdits((prev) => ({ ...prev, [key]: { ...prev[key], [field]: value } }));

  const addManual = () => {
    setManualKeys((prev) => [...prev, `manual-${nextManual.current}`]);
    nextManual.current += 1;
  };

  const removeManual = (key) => setManualKeys((prev) => prev.filter((k) => k !== key));

  const changeOffset = (axis, value) => {
    const next = { ...offset, [axis]: Number(value) || 0 };
    setOffset(next);
    saveOffset(next);
  };

  const importCsv = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    file.text().then((text) => {
      setCsvRows(parseCertificateCsv(text));
      setEdits({});
      setUnchecked({});
    });
    event.target.value = '';
  };

  // Shrink overlong texts once the bundled fonts are there (their widths count, not the fallback's).
  const fitKey = JSON.stringify(printed.map((r) => r.texts));
  useLayoutEffect(() => {
    const fitAll = () => pagesRef.current?.querySelectorAll('.urk-field').forEach((el) => {
      fitText(el, Number(el.dataset.maxPt));
    });
    fitAll();
    let cancelled = false;
    document.fonts?.ready.then(() => { if (!cancelled) fitAll(); });
    return () => { cancelled = true; };
  }, [fitKey]);

  if (!tournament) {
    return <div className="page"><p className="page-lead">Kein Turnier ausgewählt.</p></div>;
  }

  return (
    <div className="page print:p-0 print:max-w-none">
      <div className="print:hidden space-y-6 mb-8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h2 className="page-title">Urkunden</h2>
            <p className="page-lead">
              Druckt nur die Texte auf die vorgedruckten Urkunden, eine Urkunde pro Seite.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {onBack && (
              <button onClick={onBack} className="btn btn-secondary">
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                <span>Zur Tabelle</span>
              </button>
            )}
            <button onClick={() => window.print()} disabled={printed.length === 0} className="btn btn-primary">
              <Printer className="w-4 h-4" aria-hidden="true" />
              <span>{printed.length === 1 ? '1 Urkunde drucken' : `${printed.length} Urkunden drucken`}</span>
            </button>
          </div>
        </div>

        <p className="text-sm text-muted">
          Im Druckdialog: <b className="text-ink">Papierformat A4</b>, <b className="text-ink">Skalierung 100 % / „Tatsächliche Größe“</b>,{' '}
          <b className="text-ink">Ränder: Keine</b>, Kopf- und Fußzeilen aus. Vordrucke richtig herum einlegen und vorher ein Blatt testen.
        </p>

        {data && !data.final && !csvRows && (
          <p role="status" className="card p-3 text-sm text-draw border-draw/30">
            Die Endplatzierung steht noch nicht fest: Finale und Spiel um Platz 3 sind noch nicht gespielt.
          </p>
        )}

        <section className="card p-4 sm:p-5 grid gap-4 md:grid-cols-2" aria-label="Daten">
          <label className="block">
            <span className="label block">Turniername</span>
            <input className="field mt-1" value={tournamentName} onChange={(e) => setTournamentName(e.target.value)} />
          </label>
          <label className="block">
            <span className="label block">Datum</span>
            <input className="field mt-1" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          {!csvRows && (
            <div className="flex flex-col gap-2 text-[0.9375rem]">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={everyone} onChange={(e) => setEveryone(e.target.checked)} />
                Alle Teilnehmer (nicht nur Platz 1–4{data?.split ? ' je Altersklasse/Geschlecht' : ''})
              </label>
              {everyone && (
                <label className="flex items-center gap-2 ml-6">
                  <input type="checkbox" checked={participationFromFive} onChange={(e) => setParticipationFromFive(e.target.checked)} />
                  Ab Platz 5 „Teilnahme“ statt Platzierung
                </label>
              )}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3 text-[0.9375rem]">
            {csvRows ? (
              <button onClick={() => setCsvRows(null)} className="btn btn-secondary btn-sm">Zurück zur Endplatzierung</button>
            ) : (
              <label className="btn btn-secondary btn-sm cursor-pointer">
                <Upload className="w-4 h-4" aria-hidden="true" />
                <span>CSV laden</span>
                <input type="file" accept=".csv,.txt,.tsv" className="sr-only" aria-label="CSV laden" onChange={importCsv} />
              </label>
            )}
            <span className="text-sm text-muted">
              {csvRows ? `${csvRows.length} Urkunden aus der CSV-Datei.` : 'Ersatzweise: CSV mit Name;Platzierung[;Turnier;Datum].'}
            </span>
          </div>
        </section>

        <section className="card p-4 sm:p-5 grid gap-4 md:grid-cols-2" aria-label="Druck">
          <div className="flex flex-col gap-2 text-[0.9375rem]">
            <div className="seg self-start" role="group" aria-label="Druckart">
              <button type="button" className="seg-item" aria-pressed={!probe} onClick={() => setProbe(false)}>Eindruck</button>
              <button type="button" className="seg-item" aria-pressed={probe} onClick={() => setProbe(true)}>Probedruck</button>
            </div>
            <p className="text-sm text-muted">
              {probe
                ? 'Druckt Vordruck und Texte auf Normalpapier, zum Prüfen.'
                : 'Druckt nur die Texte, auf die Vordrucke.'}
            </p>
            {!probe && (
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={ghost} onChange={(e) => setGhost(e.target.checked)} />
                Vordruck in der Vorschau blass einblenden
              </label>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap gap-4">
              <label className="block">
                <span className="label block">Versatz nach rechts (mm)</span>
                <input type="number" step="0.5" className="field mt-1 w-28" value={offset.dx} onChange={(e) => changeOffset('dx', e.target.value)} />
              </label>
              <label className="block">
                <span className="label block">Versatz nach unten (mm)</span>
                <input type="number" step="0.5" className="field mt-1 w-28" value={offset.dy} onChange={(e) => changeOffset('dy', e.target.value)} />
              </label>
              <label className="block">
                <span className="label block">Farbe Platzierung</span>
                <input type="color" className="field mt-1 w-20 p-1" value={placeColor} onChange={(e) => setPlaceColor(e.target.value)} />
              </label>
            </div>
            <p className="text-sm text-muted">
              Eindruck auf Normalpapier drucken, auf einen Vordruck legen und gegen das Licht halten. Weicht der Text ab,
              hier korrigieren (negativ = links/oben). Wird auf diesem Gerät gespeichert.
            </p>
          </div>
        </section>

        <section className="card overflow-hidden" aria-label="Urkunden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[0.9375rem]">
              <thead className="text-label text-muted border-b border-line">
                <tr>
                  <th className="px-3 py-3 w-10 font-medium"><span className="sr-only">Drucken</span></th>
                  {FIELDS.map(([key, label]) => <th key={key} className="px-2 py-3 font-medium">{label}</th>)}
                  <th className="px-2 py-3 w-12"><span className="sr-only">Entfernen</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((r) => (
                  <tr key={r.key} className={r.selected ? '' : 'opacity-50'}>
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        aria-label={`Urkunde für ${r.texts.name} drucken`}
                        checked={r.selected}
                        onChange={(e) => setUnchecked((prev) => ({ ...prev, [r.key]: !e.target.checked }))}
                      />
                    </td>
                    {FIELDS.map(([key, label]) => (
                      <td key={key} className="px-2 py-2">
                        <input
                          className="field h-9 text-sm min-w-[8rem]"
                          aria-label={`${label}: ${r.texts.name}`}
                          value={r.texts[key]}
                          onChange={(e) => editText(r.key, key, e.target.value)}
                        />
                      </td>
                    ))}
                    <td className="px-2 py-2">
                      {r.manual && (
                        <button
                          type="button"
                          onClick={() => removeManual(r.key)}
                          className="btn btn-ghost btn-sm px-2"
                          aria-label={`Urkunde ${r.texts.name || 'ohne Namen'} entfernen`}
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr><td colSpan={6} className="px-4 py-6 text-center text-muted">Keine Urkunden.</td></tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="border-t border-line p-3">
            <button type="button" onClick={addManual} className="btn btn-secondary btn-sm">
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Urkunde hinzufügen</span>
            </button>
            <span className="ml-3 text-sm text-muted">Freie Urkunde, z. B. für einen Sonderpreis: alle Texte selbst eintragen.</span>
          </div>
        </section>
      </div>

      <div className="overflow-x-auto print:overflow-visible">
        <div
          ref={pagesRef}
          className={`urk-pages ${probe ? 'mode-probe' : 'mode-eindruck'}${ghost && !probe ? ' ghost' : ''}`}
          style={{ '--urk-place-color': placeColor }}
        >
          {printed.map((r, i) => <Sheet key={r.key} texts={r.texts} offset={offset} index={i} />)}
        </div>
      </div>
    </div>
  );
}
