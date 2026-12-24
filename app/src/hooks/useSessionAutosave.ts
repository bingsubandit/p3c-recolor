import { useEffect, useMemo } from 'react';
import { createAutosaver } from '../lib/state/autosave';
import { saveSession, type SessionState } from '../lib/state/session';

/**
 * Store the session shortly after it last changed, and at once when the page is hidden or closed. Nothing is
 * stored before `hydrated`: until the stored session has been applied, the state is not the user's.
 */
export function useSessionAutosave(
  hydrated: boolean,
  session: SessionState,
): void {
  const saver = useMemo(() => createAutosaver<SessionState>(saveSession), []);
  useEffect(() => {
    if (hydrated) saver.schedule(session);
  }, [saver, hydrated, session]);
  useEffect(() => {
    const flush = () => void saver.flush();
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', flush);
    };
  }, [saver]);
}
