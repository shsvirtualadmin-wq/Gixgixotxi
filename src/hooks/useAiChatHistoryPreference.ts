import { useCallback, useSyncExternalStore } from 'react';
import { getSaveChatHistoryPref } from '@/services/aiMentorsService';

function subscribe(listener: () => void): () => void {
  window.addEventListener('boardly:ai-prefs-changed', listener);
  window.addEventListener('storage', listener);
  return () => {
    window.removeEventListener('boardly:ai-prefs-changed', listener);
    window.removeEventListener('storage', listener);
  };
}

const getServerSnapshot = () => true;

export function useAiChatHistoryPreference(uid: string | null): boolean {
  const getSnapshot = useCallback(() => getSaveChatHistoryPref(uid), [uid]);
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
