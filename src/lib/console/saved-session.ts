/** The console of this browser tab, continued after a reload. */
export interface SavedSession {
  jobId: string;
  /** The last output that was shown. */
  lastSeq: number;
}

const KEY = 'jobworkerp-console';

export function loadSession(): SavedSession | undefined {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
    return typeof saved?.jobId === 'string' && Number.isSafeInteger(saved.lastSeq)
      ? { jobId: saved.jobId, lastSeq: saved.lastSeq }
      : undefined;
  } catch {
    return undefined;
  }
}

export function saveSession(session: SavedSession) {
  sessionStorage.setItem(KEY, JSON.stringify(session));
}

export function clearSession() {
  sessionStorage.removeItem(KEY);
}
