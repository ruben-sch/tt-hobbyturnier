// Urkunden: the four texts printed onto preprinted sheets (see Certificates.jsx).
// Pure helpers, no React.

// Largest font size per field in pt; fitText shrinks a text that is too wide.
export const MAX_PT = { turnier: 22, name: 40, platz: 60, datum: 15 };
const MIN_PT = 8;
const STEP_PT = 0.5;

// "9. Januar 2027"
export function germanDate(date) {
  return date.toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });
}

// "1. Platz"; from place 5 on "Teilnahme" if the Turnierleitung prefers that.
export function placeText(place, participationFromFive = false) {
  return participationFromFive && place > 4 ? 'Teilnahme' : `${place}. Platz`;
}

// The certificate texts for one row from the backend (GET .../certificates).
export function certificateTexts(row, { tournamentName, date, participationFromFive }) {
  return {
    turnier: row.group ? `${tournamentName} · ${row.group}` : tournamentName,
    name: row.name,
    platz: placeText(row.place, participationFromFive),
    datum: date,
  };
}

// Fallback import: one line per certificate, "Name;Platzierung[;Turnier;Datum]", separated by
// tab, semicolon or comma; a first line starting with "Name" is a header.
export function parseCertificateCsv(text) {
  const rows = [];
  text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).forEach((line, i) => {
    const sep = line.includes('\t') ? '\t' : line.includes(';') ? ';' : ',';
    const cells = line.split(sep).map((c) => c.trim().replace(/^"(.*)"$/, '$1'));
    if (i === 0 && /^name$/i.test(cells[0])) return;
    rows.push({ name: cells[0] || '', platz: cells[1] || '', turnier: cells[2] || '', datum: cells[3] || '' });
  });
  return rows;
}

// Shrinks the text of el in 0.5 pt steps until it fits its box (down to 8 pt).
// Measure only after document.fonts.ready, or the fallback font's widths count.
export function fitText(el, maxPt) {
  let size = maxPt;
  el.style.fontSize = `${size}pt`;
  while (el.scrollWidth > el.clientWidth + 1 && size > MIN_PT) {
    size -= STEP_PT;
    el.style.fontSize = `${size}pt`;
  }
  return size;
}

// Printer offset in mm, per device (localStorage): moves only the texts.
const OFFSET_KEY = 'tt-urkunde-versatz';

export function loadOffset(storage = globalThis.localStorage) {
  try {
    const { dx, dy } = JSON.parse(storage.getItem(OFFSET_KEY) || '{}');
    return { dx: Number(dx) || 0, dy: Number(dy) || 0 };
  } catch {
    return { dx: 0, dy: 0 };
  }
}

export function saveOffset(offset, storage = globalThis.localStorage) {
  try {
    storage.setItem(OFFSET_KEY, JSON.stringify(offset));
  } catch {
    // storage unavailable: the offset lasts until reload
  }
}
