import { useEffect, useRef, useState } from 'react';
import * as Y from 'yjs';

export function useCollaborationState(document: Y.Doc) {
  const [isOnline, setIsOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine);
  const [saveFailed, setSaveFailed] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const savedSnapshot = useRef<Y.Snapshot | null>(null);

  useEffect(() => {
    const update = () => setIsOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  useEffect(() => {
    savedSnapshot.current = null;
    setIsSaving(false);
    const changed = () => {
      const ack = savedSnapshot.current;
      setIsSaving(!ack || !Y.equalSnapshots(Y.snapshot(document), ack));
    };
    document.on('update', changed);
    return () => document.off('update', changed);
  }, [document]);

  return { isOnline, isSaving, setIsSaving, saveFailed, setSaveFailed, savedSnapshot };
}
