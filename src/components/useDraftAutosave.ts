'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { autosaveDraft } from '@/src/app/actions/postActions';

const WAIT_MS = 1500;
const RETRY_MS = 15_000;

export type AutosaveStatus =
  | { state: 'idle' }
  | { state: 'saving' }
  | { state: 'saved'; at: Date }
  | { state: 'error'; message: string };

interface Latest { active: boolean; savable: boolean; snapshot: string; input: unknown }

/**
 * Saves a draft a moment after the last change, one request at a time.
 * `active` must be false for anything already scheduled: saving it would change what goes out.
 */
export function useDraftAutosave({ active, savable, snapshot, input, postId, onLeave }: Latest & { postId: string | null; onLeave: () => void }) {
  const [status, setStatus] = useState<AutosaveStatus>({ state: 'idle' });
  const [savedSnapshot, setSavedSnapshot] = useState(snapshot);
  const [draftId, setDraftId] = useState(postId);
  const [attempt, setAttempt] = useState(0);
  const latest = useRef<Latest>({ active, savable, snapshot, input });
  const saved = useRef(snapshot);
  const id = useRef(postId);
  const running = useRef<Promise<unknown> | null>(null);
  const held = useRef(false);
  const leave = useRef(onLeave);
  useEffect(() => { latest.current = { active, savable, snapshot, input }; leave.current = onLeave; });

  /** True when everything typed so far is stored. */
  const flush = useCallback(async (): Promise<boolean> => {
    while (running.current) await running.current;
    const now = latest.current;
    if (now.snapshot === saved.current) return true;
    if (!now.active || !now.savable || held.current) return false;
    setStatus({ state: 'saving' });
    const request = autosaveDraft(id.current, now.input).catch(() => ({ success: false as const, error: 'Sem conexão. O rascunho será salvo assim que possível.', retry: true, closed: false }));
    running.current = request;
    const result = await request;
    running.current = null;
    if (!result.success) {
      if (result.closed) held.current = true;
      setStatus({ state: 'error', message: result.error });
      if (result.retry) window.setTimeout(() => setAttempt((count) => count + 1), RETRY_MS);
      return false;
    }
    id.current = result.id;
    saved.current = now.snapshot;
    setDraftId(result.id);
    setSavedSnapshot(now.snapshot);
    setStatus({ state: 'saved', at: new Date() });
    return true;
  }, []);

  useEffect(() => {
    if (!active || !savable || snapshot === savedSnapshot) return;
    const timer = window.setTimeout(() => void flush(), WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [active, savable, snapshot, savedSnapshot, attempt, flush]);

  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') void flush(); };
    const onUnload = (event: BeforeUnloadEvent) => { if (latest.current.active && latest.current.savable && latest.current.snapshot !== saved.current && !held.current) event.preventDefault(); };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('beforeunload', onUnload);
      // Leaving by the back button unmounts the editor without asking.
      if (latest.current.active && !held.current && latest.current.snapshot !== saved.current) void flush().then(() => leave.current());
    };
  }, [flush]);

  /** Stops saving and waits for a request under way, so it cannot land after what comes next. */
  const hold = useCallback(async () => {
    held.current = true;
    while (running.current) await running.current;
    return id.current;
  }, []);
  const resume = useCallback(() => { held.current = false; setAttempt((count) => count + 1); }, []);

  return { status, draftId, dirty: snapshot !== savedSnapshot, flush, hold, resume };
}
