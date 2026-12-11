import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import type { PlanTier } from '@/lib/planTier';

export const PLAN_TRIAL_CHANGED_EVENT = 'boardly:plan-trial-changed';
export interface LivePlanTrial { tier: Exclude<PlanTier,'free'>; startedAt: number; expiresAt: number; active: boolean }
type Entry = { trial: LivePlanTrial | null; offset: number; loaded: boolean; request?: Promise<void>; listeners: Set<() => void>; expiry?: number };
const rows = new Map<string, Entry>();

function entryFor(uid: string) {
  let entry = rows.get(uid);
  if (!entry) {
    entry = { trial: null, offset: 0, loaded: false, listeners: new Set() };
    rows.set(uid, entry);
  }
  return entry;
}

function publish(entry: Entry) { entry.listeners.forEach(change => change()); }
async function load(entry: Entry): Promise<void> {
  if (entry.request) return entry.request;
  entry.request = api.get<{trial: LivePlanTrial | null; serverNowMs: number }>('/api/plan-trial?entitlement=1', { requireAuth: true, silentErrorToast: true })
    .then(value => {
      entry.loaded = true;
      entry.trial = value.trial;
      entry.offset = value.serverNowMs - Date.now();
      if (entry.expiry) window.clearTimeout(entry.expiry);
      const remaining = (entry.trial?.expiresAt ?? 0) - value.serverNowMs;
      if (entry.trial?.active && remaining > 0) entry.expiry = window.setTimeout(() => publish(entry), remaining + 100);
      publish(entry);
    })
    .catch(() => {})
    .finally(() => { entry.request = undefined; });
  return entry.request;
}

export function useLivePlanTrial(uid?: string | null) {
  const [, redraw] = useState(0);
  useEffect(() => {
    if (!uid) return;
    const entry = entryFor(uid);
    const update = () => redraw(n => n + 1);
    entry.listeners.add(update);
    if (!entry.loaded) void load(entry);
    return () => { entry.listeners.delete(update); };
  }, [uid]);
  const entry = uid ? rows.get(uid) : undefined;
  const trial = entry?.trial;
  const active = !!trial?.active && trial.expiresAt > Date.now() + (entry?.offset ?? 0);
  return active ? trial : null;
}

if (typeof window !== 'undefined') {
  window.addEventListener(PLAN_TRIAL_CHANGED_EVENT, () => {
    for (const entry of rows.values()) {
      if (!entry.listeners.size) continue;
      // Avoid keeping a stale read taken just before activation.
      if (entry.request) void entry.request.then(() => load(entry));
      else void load(entry);
    }
  });
  window.addEventListener('focus', () => {
    for (const entry of rows.values()) if (entry.listeners.size) void load(entry);
  });
}
