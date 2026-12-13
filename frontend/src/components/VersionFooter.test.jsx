import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import VersionFooter from './VersionFooter';
import * as api from '../services/api';

vi.mock('../services/api', () => ({
  fetchVersion: vi.fn(),
}));

describe('VersionFooter', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('shows version, commit link and build time', async () => {
    api.fetchVersion.mockResolvedValue({ version: '1.8.0', sha: '2efa58b', built_at: '2026-12-13T08:13:00Z' });
    render(<VersionFooter />);
    expect(await screen.findByText(/Version 1\.8\.0/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '2efa58b' })).toHaveAttribute(
      'href',
      'https://github.com/ruben-sch/tt-hobbyturnier/commit/2efa58b',
    );
    expect(screen.getByTestId('app-version')).toHaveTextContent(/gebaut 13\.12\.26/);
  });

  it('shows a dev build without commit and build time', async () => {
    api.fetchVersion.mockResolvedValue({ version: 'dev', sha: null, built_at: null });
    render(<VersionFooter />);
    expect(await screen.findByTestId('app-version')).toHaveTextContent(/^Version dev$/);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('stays hidden when the version cannot be loaded', async () => {
    api.fetchVersion.mockRejectedValue(new Error('offline'));
    const { container } = render(<VersionFooter />);
    await vi.waitFor(() => expect(api.fetchVersion).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
