import { describe, it, expect } from 'vitest';
import {
  certificateTexts, fitText, germanDate, loadOffset, parseCertificateCsv, placeText, saveOffset,
} from './certificates';

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return {
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
    data,
  };
}

describe('certificates', () => {
  it('writes the date the German long way', () => {
    expect(germanDate(new Date(2027, 0, 9))).toBe('9. Januar 2027');
  });

  it('names the place, from place 5 optionally as Teilnahme', () => {
    expect(placeText(1)).toBe('1. Platz');
    expect(placeText(7)).toBe('7. Platz');
    expect(placeText(4, true)).toBe('4. Platz');
    expect(placeText(5, true)).toBe('Teilnahme');
  });

  it('adds the Altersklasse to the tournament name of a split tournament', () => {
    const options = { tournamentName: 'mini-Meisterschaften', date: '9. Januar 2027', participationFromFive: false };
    expect(certificateTexts({ name: 'Lena Muster', place: 2, group: 'AK I weiblich' }, options)).toEqual({
      turnier: 'mini-Meisterschaften · AK I weiblich', name: 'Lena Muster', platz: '2. Platz', datum: '9. Januar 2027',
    });
    expect(certificateTexts({ name: 'Max', place: 1, group: null }, options).turnier).toBe('mini-Meisterschaften');
  });

  it('reads the fallback CSV with any separator and an optional header', () => {
    expect(parseCertificateCsv('Name;Platzierung\nLena Muster;1. Platz;Ortsentscheid;9. Januar 2027\n\n"Max";2. Platz')).toEqual([
      { name: 'Lena Muster', platz: '1. Platz', turnier: 'Ortsentscheid', datum: '9. Januar 2027' },
      { name: 'Max', platz: '2. Platz', turnier: '', datum: '' },
    ]);
    expect(parseCertificateCsv('Mia\t3. Platz\r\nTim,4. Platz')).toEqual([
      { name: 'Mia', platz: '3. Platz', turnier: '', datum: '' },
      { name: 'Tim', platz: '4. Platz', turnier: '', datum: '' },
    ]);
  });

  it('shrinks a text in 0.5 pt steps until it fits, down to 8 pt', () => {
    // A fake box 100 wide whose text is 3 units per pt
    const el = { style: {}, clientWidth: 100 };
    Object.defineProperty(el, 'scrollWidth', { get: () => parseFloat(el.style.fontSize) * 3 });
    expect(fitText(el, 40)).toBe(33.5); // 100.5 wide: within the 1px tolerance
    expect(el.style.fontSize).toBe('33.5pt');

    el.clientWidth = 1;
    expect(fitText(el, 40)).toBe(8);

    el.clientWidth = 1000;
    expect(fitText(el, 22)).toBe(22);
  });

  it('keeps the printer offset per device', () => {
    const storage = memoryStorage();
    expect(loadOffset(storage)).toEqual({ dx: 0, dy: 0 });
    saveOffset({ dx: -1.5, dy: 2 }, storage);
    expect(loadOffset(storage)).toEqual({ dx: -1.5, dy: 2 });
    expect(loadOffset(memoryStorage({ 'tt-urkunde-versatz': 'kaputt' }))).toEqual({ dx: 0, dy: 0 });
    expect(() => saveOffset({ dx: 1, dy: 1 }, { setItem: () => { throw new Error('voll'); } })).not.toThrow();
  });
});
