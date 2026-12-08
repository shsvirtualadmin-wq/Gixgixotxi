import { useEffect, useState } from 'react';
import { doc, setDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { buildFirestoreRestDocsUrl } from '@/services/firestoreRestCount';
import {
  CURRENT_PRICING_VERSION,
  DEFAULT_PLANS_CONFIG,
  normalizePlansConfig,
  type PlansConfigDoc,
} from '@/lib/planTier';

// Shared singleton cache with 5-minute TTL (one-time REST fetch instead of opening a WebChannel stream on public pages)
const PLANS_CONFIG_TTL_MS = 5 * 60 * 1000;
const PLANS_REST_TIMEOUT_MS = 5000;
let cachedPlansConfig: PlansConfigDoc = DEFAULT_PLANS_CONFIG;
let hasLoadedOnce = false;
let lastFetchedAt = 0;
let inFlightFetch: Promise<PlansConfigDoc> | null = null;
const listeners = new Set<(cfg: PlansConfigDoc) => void>();

function decodeFirestoreRestValue(val: Record<string, any> | null | undefined): any {
  if (!val || typeof val !== 'object') return undefined;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('stringValue' in val) return String(val.stringValue);
  if ('timestampValue' in val) return String(val.timestampValue);
  if ('arrayValue' in val) {
    const items = Array.isArray(val.arrayValue?.values) ? val.arrayValue.values : [];
    return items.map((item: any) => decodeFirestoreRestValue(item));
  }
  if ('mapValue' in val) {
    const fields = val.mapValue?.fields || {};
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFirestoreRestValue(v as Record<string, any>);
    }
    return out;
  }
  return undefined;
}

async function fetchPlansConfigViaRest(): Promise<PlansConfigDoc | null> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), PLANS_REST_TIMEOUT_MS) : null;
  try {
    const url = `${buildFirestoreRestDocsUrl()}/config/plans`;
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller?.signal,
    });
    if (!res.ok) {
      return null;
    }
    const json = (await res.json()) as { fields?: Record<string, any> };
    if (!json || !json.fields || typeof json.fields !== 'object') {
      return null;
    }
    const raw: Record<string, any> = {};
    for (const [k, v] of Object.entries(json.fields)) {
      raw[k] = decodeFirestoreRestValue(v as Record<string, any>);
    }
    return normalizePlansConfig(raw);
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function notifyAll(cfg: PlansConfigDoc) {
  cachedPlansConfig = cfg;
  hasLoadedOnce = true;
  lastFetchedAt = Date.now();
  for (const cb of listeners) {
    try {
      cb(cfg);
    } catch {
      // ignore subscriber errors
    }
  }
}

function ensureFetched() {
  if (hasLoadedOnce && Date.now() - lastFetchedAt < PLANS_CONFIG_TTL_MS) {
    return;
  }
  if (inFlightFetch) return;
  inFlightFetch = fetchPlansConfigViaRest()
    .then((normalized) => {
      const next = normalized ?? DEFAULT_PLANS_CONFIG;
      notifyAll(next);
      return next;
    })
    .catch(() => {
      notifyAll(cachedPlansConfig);
      return cachedPlansConfig;
    })
    .finally(() => {
      inFlightFetch = null;
    });
}

/**
 * Returns `config/plans` from Firestore via a shared cached fetch with instant built-in defaults.
 */
export function usePlansConfig(): {
  config: PlansConfigDoc;
  loading: boolean;
} {
  const [config, setConfig] = useState<PlansConfigDoc>(cachedPlansConfig);
  const [loading, setLoading] = useState<boolean>(!hasLoadedOnce);

  useEffect(() => {
    const onUpdate = (next: PlansConfigDoc) => {
      setConfig(next);
      setLoading(false);
    };
    listeners.add(onUpdate);
    ensureFetched();
    if (hasLoadedOnce) {
      setConfig(cachedPlansConfig);
      setLoading(false);
    }
    return () => {
      listeners.delete(onUpdate);
    };
  }, []);

  return { config, loading };
}

/**
 * One-shot fetch of `config/plans` (for services & admin actions).
 */
export async function fetchPlansConfigOnce(): Promise<PlansConfigDoc> {
  const normalized = await fetchPlansConfigViaRest();
  if (normalized) {
    notifyAll(normalized);
    return normalized;
  }
  return cachedPlansConfig;
}

/**
 * Persists `config/plans` in Firestore (admin only — enforced by firestore.rules).
 */
export async function savePlansConfig(
  next: Omit<PlansConfigDoc, 'updatedAt' | 'updatedBy'>,
  adminEmail: string
): Promise<PlansConfigDoc> {
  const normalized = normalizePlansConfig({
    ...next,
    pricingVersion: CURRENT_PRICING_VERSION,
    updatedAt: new Date().toISOString(),
    updatedBy: adminEmail || 'admin',
  });
  await setDoc(doc(db, 'config', 'plans'), normalized, { merge: true });
  notifyAll(normalized);
  return normalized;
}

export function getCachedPlansConfig(): PlansConfigDoc {
  return cachedPlansConfig;
}
