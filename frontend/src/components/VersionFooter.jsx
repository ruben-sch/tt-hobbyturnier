import React, { useEffect, useState } from 'react';
import { fetchVersion } from '../services/api';

const COMMIT_URL = 'https://github.com/ruben-sch/tt-hobbyturnier/commit/';

function formatBuildTime(iso) {
  return new Date(iso).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
}

// Which build is running, quietly at the bottom of every view except the monitor.
export default function VersionFooter() {
  const [info, setInfo] = useState(null);

  useEffect(() => {
    fetchVersion().then(setInfo).catch(() => setInfo(null));
  }, []);

  if (!info) return null;
  return (
    <footer className="px-4 py-3 text-center text-xs text-muted print:hidden" data-testid="app-version">
      Version {info.version}
      {info.sha && (
        <>
          {' · '}
          <a href={`${COMMIT_URL}${info.sha}`} target="_blank" rel="noreferrer" className="underline">
            {info.sha}
          </a>
        </>
      )}
      {info.built_at && <> · gebaut {formatBuildTime(info.built_at)}</>}
    </footer>
  );
}
