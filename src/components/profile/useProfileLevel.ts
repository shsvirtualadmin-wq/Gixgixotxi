import { useEffect, useState } from 'react';
import type { ProfileLevelSummary } from '@/lib/profileLevels';
import { fetchProfileLevel, profileLevelUpdated } from '@/services/profileLevelService';

export function useProfileLevel(uid: string, own: boolean, enabled: boolean, reload: number) {
  const [state, setState] = useState<{ uid: string; own: boolean; info: ProfileLevelSummary } | null>(null);
  useEffect(() => {
    if (!enabled || !uid) return;
    let controller: AbortController | undefined;
    const refresh = () => {
      controller?.abort();
      const request = new AbortController();
      controller = request;
      fetchProfileLevel(uid, own, request.signal).then((info) => {
        if (!request.signal.aborted) setState({uid, own, info});
      }).catch(() => {});
    };
    refresh();
    if (own) {
      window.addEventListener(profileLevelUpdated, refresh);
      window.addEventListener('focus', refresh);
    }
    return () => {
      controller?.abort();
      window.removeEventListener(profileLevelUpdated, refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [uid, own, enabled, reload]);
  return enabled && state?.uid === uid && state.own === own ? state.info : null;
}

