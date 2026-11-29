import React, { useState } from 'react';
import { verifyAdminPin, setAdminPin } from '../services/api';
import { Lock } from 'lucide-react';

export default function AdminPinPrompt({
  title = 'Turnierleitung',
  description = 'Dieser Bereich ist durch die Admin-PIN geschützt.',
}) {
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');
  const [checking, setChecking] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const pin = pinInput.trim();
    if (!pin) return;
    setPinError('');
    setChecking(true);
    try {
      if (await verifyAdminPin(pin)) {
        setAdminPin(pin);
      } else {
        setPinError('Falsche Admin-PIN.');
      }
    } catch (err) {
      setPinError(err.message || 'Fehler bei der PIN-Prüfung');
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="page max-w-md">
      <div className="card p-6 sm:p-8">
        <Lock className="w-6 h-6 text-muted" aria-hidden="true" />
        <h2 className="mt-4 font-display text-3xl font-bold tracking-tight text-ink">
          {title}
        </h2>
        <p className="mt-1 text-base text-muted">
          {description}
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-2">
          <label htmlFor="admin-pin" className="label block">
            Admin-PIN eingeben
          </label>
          <div className="flex gap-2">
            <input
              id="admin-pin"
              type="password"
              autoComplete="current-password"
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              className="field flex-1 min-w-0 tracking-widest"
            />
            <button type="submit" disabled={checking} className="btn btn-primary">
              Entsperren
            </button>
          </div>
          {pinError && (
            <p role="alert" className="text-danger text-sm">{pinError}</p>
          )}
        </form>
      </div>
    </div>
  );
}
