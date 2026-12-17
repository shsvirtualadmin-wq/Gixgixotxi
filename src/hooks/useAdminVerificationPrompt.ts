import { useCallback, useEffect, useRef, useState } from 'react';
import type { AdminVerificationClient, RequestAdminVerification } from '@/lib/verifiedAdminMutation';

export function useAdminVerificationPrompt(scope?: string) {
  const [pending, setPending] = useState<{ client: AdminVerificationClient; scope?: string } | null>(null);
  const resolveRef = useRef<((verified: boolean) => void) | null>(null);
  const finishVerification = useCallback((verified: boolean) => {
    const resolve = resolveRef.current;
    resolveRef.current = null;
    setPending(null);
    resolve?.(verified);
  }, []);
  const openVerification: RequestAdminVerification = useCallback((client) => new Promise<boolean>((resolve) => {
    resolveRef.current?.(false);
    resolveRef.current = resolve;
    setPending({ client, scope });
  }), [scope]);
  useEffect(() => () => {
    const resolve = resolveRef.current;
    resolveRef.current = null;
    resolve?.(false);
  }, [scope]);
  return { verificationClient: pending?.scope === scope ? pending?.client ?? null : null, openVerification, finishVerification };
}
