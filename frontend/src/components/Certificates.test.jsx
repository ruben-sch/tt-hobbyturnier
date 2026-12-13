import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Certificates from './Certificates';
import * as api from '../services/api';

vi.mock('../services/api', () => ({
  fetchCertificates: vi.fn(),
}));

const tournament = { id: 3, name: 'mini-Meisterschaften', is_singles: true };

const cert = (key, name, place, group = null) => ({
  key, team_id: Number(key), name, group, place, overall_place: place, preselected: place <= 4,
});

const data = {
  final: true,
  split: true,
  certificates: [
    cert('1', 'Lena Muster', 1, 'AK I weiblich'),
    cert('2', 'Mia Probe', 2, 'AK I weiblich'),
    cert('3', 'Tim Roth', 1, 'AK I männlich'),
    cert('4', 'Ole Berg', 5, 'AK I männlich'),
  ],
};

const sheets = () => screen.queryAllByTestId('certificate-sheet');
const sheetTexts = (sheet) => [...sheet.querySelectorAll('.urk-field')].map((f) => f.textContent);

describe('Certificates', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    localStorage.clear();
    api.fetchCertificates.mockResolvedValue(data);
  });

  it('prints places 1-4 per class with the four texts', async () => {
    render(<Certificates tournament={tournament} />);
    await waitFor(() => expect(sheets()).toHaveLength(3));
    expect(api.fetchCertificates).toHaveBeenCalledWith(3);
    const [first] = sheets();
    expect(sheetTexts(first).slice(0, 3)).toEqual(['mini-Meisterschaften · AK I weiblich', 'Lena Muster', '1. Platz']);
    expect(sheetTexts(first)[3]).toMatch(/^\d{1,2}\. \S+ \d{4}$/);
    expect(screen.getByRole('button', { name: '3 Urkunden drucken' })).toBeEnabled();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('edits texts, deselects certificates and adds everyone else', async () => {
    const user = userEvent.setup();
    render(<Certificates tournament={tournament} />);
    await waitFor(() => expect(sheets()).toHaveLength(3));

    const name = screen.getByRole('textbox', { name: 'Name: Lena Muster' });
    await user.clear(name);
    await user.type(name, 'Lena M.');
    expect(sheetTexts(sheets()[0])[1]).toBe('Lena M.');

    await user.clear(screen.getByRole('textbox', { name: 'Datum' }));
    await user.type(screen.getByRole('textbox', { name: 'Datum' }), '9. Januar 2027');
    expect(sheetTexts(sheets()[1])[3]).toBe('9. Januar 2027');

    await user.click(screen.getByRole('checkbox', { name: 'Urkunde für Mia Probe drucken' }));
    expect(sheets()).toHaveLength(2);
    expect(screen.getByRole('button', { name: '2 Urkunden drucken' })).toBeInTheDocument();

    await user.click(screen.getByRole('checkbox', { name: /Alle Teilnehmer/ }));
    expect(sheets()).toHaveLength(3);
    expect(sheetTexts(sheets()[2])[2]).toBe('5. Platz');
    await user.click(screen.getByRole('checkbox', { name: /Teilnahme/ }));
    expect(sheetTexts(sheets()[2])[2]).toBe('Teilnahme');
  });

  it('warns while the placement is open and prints nothing without certificates', async () => {
    api.fetchCertificates.mockResolvedValue({ final: false, split: false, certificates: [] });
    render(<Certificates tournament={{ id: 4, name: 'Hobbyturnier' }} />);
    expect(await screen.findByRole('status')).toHaveTextContent('Endplatzierung steht noch nicht fest');
    expect(screen.getByText('Keine Urkunden.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '0 Urkunden drucken' })).toBeDisabled();
  });

  it('keeps the printer offset on this device and moves only the texts', async () => {
    localStorage.setItem('tt-urkunde-versatz', JSON.stringify({ dx: 1, dy: 0 }));
    render(<Certificates tournament={tournament} />);
    await waitFor(() => expect(sheets()).toHaveLength(3));
    expect(screen.getByRole('spinbutton', { name: 'Versatz nach rechts (mm)' })).toHaveValue(1);

    fireEvent.change(screen.getByRole('spinbutton', { name: 'Versatz nach unten (mm)' }), { target: { value: '-0.5' } });
    expect(JSON.parse(localStorage.getItem('tt-urkunde-versatz'))).toEqual({ dx: 1, dy: -0.5 });
    const fill = sheets()[0].querySelector('.urk-fill');
    expect(fill.style.transform).toBe('translate(1mm, -0.5mm)');
    expect(sheets()[0].querySelector('.urk-pre').style.transform).toBe('');
  });

  it('switches between Eindruck with a faint Vordruck and the Probedruck', async () => {
    const user = userEvent.setup();
    render(<Certificates tournament={tournament} />);
    await waitFor(() => expect(sheets()).toHaveLength(3));
    const pages = sheets()[0].parentElement;
    expect(pages).toHaveClass('mode-eindruck', 'ghost');

    await user.click(screen.getByRole('checkbox', { name: /blass einblenden/ }));
    expect(pages).not.toHaveClass('ghost');

    await user.click(screen.getByRole('button', { name: 'Probedruck' }));
    expect(pages).toHaveClass('mode-probe');
    expect(pages).not.toHaveClass('mode-eindruck');
  });

  it('prints with the browser dialog and the page margins off', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    const { unmount } = render(<Certificates tournament={tournament} />);
    await waitFor(() => expect(sheets()).toHaveLength(3));
    expect([...document.head.querySelectorAll('style')].some((s) => s.textContent.includes('margin: 0'))).toBe(true);

    await userEvent.click(screen.getByRole('button', { name: '3 Urkunden drucken' }));
    expect(print).toHaveBeenCalled();
    unmount();
    expect([...document.head.querySelectorAll('style')].some((s) => s.textContent.includes('margin: 0'))).toBe(false);
    print.mockRestore();
  });

  it('prints from a CSV file instead of the placement', async () => {
    const user = userEvent.setup();
    render(<Certificates tournament={tournament} />);
    await waitFor(() => expect(sheets()).toHaveLength(3));

    const file = new File(['Name;Platzierung\nAnna;1. Platz\nBen;Teilnahme;Sommerfest;1. Juli 2027'], 'liste.csv');
    await user.upload(screen.getByLabelText('CSV laden'), file);
    await waitFor(() => expect(sheets()).toHaveLength(2));
    expect(sheetTexts(sheets()[0]).slice(0, 3)).toEqual(['mini-Meisterschaften', 'Anna', '1. Platz']);
    expect(sheetTexts(sheets()[1])).toEqual(['Sommerfest', 'Ben', 'Teilnahme', '1. Juli 2027']);
    expect(screen.getByText('2 Urkunden aus der CSV-Datei.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Zurück zur Endplatzierung' }));
    expect(sheets()).toHaveLength(3);
  });

  it('adds individual certificates by hand, also before the placement is decided', async () => {
    const user = userEvent.setup();
    api.fetchCertificates.mockResolvedValue({ final: false, split: false, certificates: [] });
    render(<Certificates tournament={{ id: 4, name: 'Hobbyturnier' }} />);
    await screen.findByRole('status');

    await user.click(screen.getByRole('button', { name: 'Urkunde hinzufügen' }));
    await user.click(screen.getByRole('button', { name: 'Urkunde hinzufügen' }));
    expect(sheets()).toHaveLength(2);
    expect(sheetTexts(sheets()[0])[0]).toBe('Hobbyturnier');

    await user.type(screen.getAllByRole('textbox', { name: 'Name:' })[0], 'Jana Fair');
    await user.type(screen.getByRole('textbox', { name: 'Platz: Jana Fair' }), 'Fairnesspreis');
    expect(sheetTexts(sheets()[0]).slice(1, 3)).toEqual(['Jana Fair', 'Fairnesspreis']);

    await user.click(screen.getByRole('button', { name: 'Urkunde ohne Namen entfernen' }));
    expect(sheets()).toHaveLength(1);
    expect(screen.getByRole('button', { name: '1 Urkunde drucken' })).toBeEnabled();
  });

  it('changes the place color and goes back', async () => {
    const onBack = vi.fn();
    render(<Certificates tournament={tournament} onBack={onBack} />);
    await waitFor(() => expect(sheets()).toHaveLength(3));
    fireEvent.change(screen.getByLabelText('Farbe Platzierung'), { target: { value: '#1fa84f' } });
    expect(sheets()[0].parentElement.style.getPropertyValue('--urk-place-color')).toBe('#1fa84f');
    await userEvent.click(screen.getByRole('button', { name: 'Zur Tabelle' }));
    expect(onBack).toHaveBeenCalled();
  });

  it('survives a failing request and shows nothing without a tournament', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    api.fetchCertificates.mockRejectedValue(new Error('weg'));
    const { unmount } = render(<Certificates tournament={tournament} />);
    await waitFor(() => expect(console.error).toHaveBeenCalled());
    expect(sheets()).toHaveLength(0);
    unmount();

    render(<Certificates tournament={null} />);
    expect(screen.getByText('Kein Turnier ausgewählt.')).toBeInTheDocument();
    expect(within(document.body).queryByRole('table')).not.toBeInTheDocument();
  });
});
