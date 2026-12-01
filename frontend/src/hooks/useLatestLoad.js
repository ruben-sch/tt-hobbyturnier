import { useCallback, useRef } from 'react';

// Guards a loader against out-of-order responses: when the tournament is switched
// while a fetch for the previous one is still running, the late answer must not
// overwrite the new tournament's data. Call begin() at the start of a load and
// apply the result only while the returned isLatest() is still true.
export function useLatestLoad() {
  const latest = useRef(0);
  return useCallback(() => {
    latest.current += 1;
    const id = latest.current;
    return () => id === latest.current;
  }, []);
}
